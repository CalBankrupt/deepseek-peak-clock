#requires -Version 7.0
<#
.SYNOPSIS
  安装 / 卸载本仓库的 DSH 插件。

.DESCRIPTION
  仓库现在是一个「主插件 + 一个扩展」：

    peak-clock      —— 侧栏峰谷状态位 + 设置页整页（源自 dsh-plugin\）
    session-cleanup —— 设置页「会话清理」表格（源自 extensions\session-cleanup\）

  每个插件都复制到 profile 的两处，并登记到 package.json：

    1. <profile>\local-bundles\<dir>\
    2. <profile>\node_modules\@local\<dir>\（hoisted linker 要能解析到）
    3. <profile>\package.json 的 dependencies 与 dsh.profile.bundles

  改 package.json 前会备份为 package.json.bak-plugins-<时间戳>。
  装完必须完全退出并重启 DSH，界面才会出现新入口。

.PARAMETER ProfileDir
  DSH profile 目录。省略时用 $env:DSH_PROFILE_DIR，再退回默认路径。

.PARAMETER Plugin
  all（默认，装全部）/ peak-clock / session-cleanup。

.PARAMETER Uninstall
  卸载：从 package.json 摘掉登记项，删除两处目录。

.EXAMPLE
  .\install-plugin.ps1

.EXAMPLE
  .\install-plugin.ps1 -Plugin session-cleanup

.EXAMPLE
  .\install-plugin.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [string]$ProfileDir = $(
    if ($env:DSH_PROFILE_DIR) { $env:DSH_PROFILE_DIR }
    else { Join-Path $env:USERPROFILE '.dsh\profiles\desktop' }
  ),
  [ValidateSet('all', 'peak-clock', 'session-cleanup')]
  [string]$Plugin = 'all',
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$Plugins = @(
  [pscustomobject]@{
    Id     = 'peak-clock'
    Name   = '@local/dsh-peak-clock'
    Dir    = 'dsh-peak-clock'
    Source = Join-Path $PSScriptRoot 'dsh-plugin'
    Hint   = '侧栏底部会出现「● 谷 HH:MM」，设置页会多一项「DeepSeek 峰谷时钟」。'
  },
  [pscustomobject]@{
    Id     = 'session-cleanup'
    Name   = '@local/dsh-session-cleanup'
    Dir    = 'dsh-session-cleanup'
    Source = Join-Path $PSScriptRoot 'extensions\session-cleanup'
    Hint   = '设置页会多一项「会话清理」：表格列出本机会话，可筛选、恢复归档、彻底删除。'
  }
)

$selected = if ($Plugin -eq 'all') { $Plugins } else { @($Plugins | Where-Object { $_.Id -eq $Plugin }) }

$PkgPath = Join-Path $ProfileDir 'package.json'

function Write-Step($text) { Write-Host "  • $text" -ForegroundColor DarkGray }
function Write-Ok($text) { Write-Host "  ✓ $text" -ForegroundColor Green }

# ── 前置检查 ────────────────────────────────────────────────
if (-not (Test-Path -LiteralPath $ProfileDir)) {
  throw "找不到 profile 目录：$ProfileDir（用 -ProfileDir 指定）"
}
if (-not (Test-Path -LiteralPath $PkgPath)) {
  throw "找不到 $PkgPath —— 这看起来不是 DSH profile 目录"
}

Write-Host ''
Write-Host "DSH profile: $ProfileDir" -ForegroundColor Cyan

# ── 读 package.json ────────────────────────────────────────
$pkg = Get-Content -LiteralPath $PkgPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
if (-not $pkg.Contains('dependencies')) { $pkg['dependencies'] = @{} }
if (-not $pkg.Contains('dsh')) { $pkg['dsh'] = @{} }
if (-not $pkg['dsh'].Contains('profile')) { $pkg['dsh']['profile'] = @{} }
if (-not $pkg['dsh']['profile'].Contains('bundles')) { $pkg['dsh']['profile']['bundles'] = @() }

$script:dirty = $false

function Save-PackageJson {
  $stamp = Get-Date -Format 'yyyyMMddHHmmss'
  $backup = "$PkgPath.bak-plugins-$stamp"
  Copy-Item -LiteralPath $PkgPath -Destination $backup -Force
  Write-Step "已备份 package.json → $(Split-Path -Leaf $backup)"
  $pkg | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $PkgPath -Encoding UTF8 -NoNewline:$false
}

function Uninstall-One($p) {
  Write-Host "卸载 $($p.Id)" -ForegroundColor Cyan

  if ($pkg['dependencies'].Contains($p.Name)) {
    $pkg['dependencies'].Remove($p.Name)
    $script:dirty = $true
    Write-Step "从 dependencies 移除 $($p.Name)"
  }
  if (@($pkg['dsh']['profile']['bundles']) -contains $p.Name) {
    $pkg['dsh']['profile']['bundles'] = @($pkg['dsh']['profile']['bundles'] | Where-Object { $_ -ne $p.Name })
    $script:dirty = $true
    Write-Step "从 dsh.profile.bundles 移除 $($p.Name)"
  }

  foreach ($dir in @(
      (Join-Path $ProfileDir "local-bundles\$($p.Dir)"),
      (Join-Path $ProfileDir "node_modules\@local\$($p.Dir)")
    )) {
    if (Test-Path -LiteralPath $dir) {
      Remove-Item -LiteralPath $dir -Recurse -Force
      Write-Ok "已删除 $dir"
    }
  }
}

function Install-One($p) {
  Write-Host "安装 $($p.Id)" -ForegroundColor Cyan

  if (-not (Test-Path -LiteralPath $p.Source)) {
    throw "找不到插件源码目录：$($p.Source)"
  }
  $client = Join-Path $p.Source 'client.js'
  if (-not (Test-Path -LiteralPath $client)) {
    throw "缺少 $client —— 峰谷时钟先跑一次 node build.mjs 生成产物"
  }

  # 1) 复制到两处
  foreach ($dir in @(
      (Join-Path $ProfileDir "local-bundles\$($p.Dir)"),
      (Join-Path $ProfileDir "node_modules\@local\$($p.Dir)")
    )) {
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Copy-Item -Path (Join-Path $p.Source '*') -Destination $dir -Recurse -Force
    Write-Ok "已复制到 $dir"
  }

  # 2) 登记
  $depValue = "file:./local-bundles/$($p.Dir)"
  if ($pkg['dependencies'][$p.Name] -ne $depValue) {
    $pkg['dependencies'][$p.Name] = $depValue
    $script:dirty = $true
    Write-Step "dependencies += $($p.Name)"
  }
  if (@($pkg['dsh']['profile']['bundles']) -notcontains $p.Name) {
    $pkg['dsh']['profile']['bundles'] = @($pkg['dsh']['profile']['bundles']) + $p.Name
    $script:dirty = $true
    Write-Step "dsh.profile.bundles += $($p.Name)"
  }
}

# ── 卸载 ────────────────────────────────────────────────────
if ($Uninstall) {
  foreach ($p in $selected) { Uninstall-One $p }
  if ($script:dirty) { Save-PackageJson } else { Write-Step 'package.json 里本来就没有登记项' }

  Write-Host ''
  Write-Host '卸载完成。重启 DSH 后对应入口消失。' -ForegroundColor Green
  exit 0
}

# ── 安装 ────────────────────────────────────────────────────
foreach ($p in $selected) { Install-One $p }

if ($script:dirty) { Save-PackageJson } else { Write-Step 'package.json 已是最新，无需修改' }

# 交付前自检
foreach ($p in $selected) {
  $installed = Join-Path $ProfileDir "local-bundles\$($p.Dir)\client.js"
  if (-not (Test-Path -LiteralPath $installed)) { throw "复制后找不到 $installed，安装失败" }
  $size = (Get-Item -LiteralPath $installed).Length
  Write-Ok "$($p.Id) client.js 就位（$size 字节）"
}

Write-Host ''
Write-Host '装好了 —— 但界面还没加载。' -ForegroundColor Yellow
Write-Host '请完全退出并重启 DSH：' -ForegroundColor Yellow
foreach ($p in $selected) { Write-Host "  · $($p.Hint)" -ForegroundColor Yellow }
Write-Host '（峰谷时钟不想动 DSH 的话，同目录的 peak-clock.html 双击就能用。）' -ForegroundColor DarkGray
Write-Host ''
