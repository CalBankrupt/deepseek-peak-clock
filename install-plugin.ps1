#requires -Version 7.0
<#
.SYNOPSIS
  安装 / 卸载 DSH 的「DeepSeek 峰谷时钟」插件。

.DESCRIPTION
  插件装进 DSH profile（默认 %USERPROFILE%\.dsh\profiles\desktop）：
    1. 复制 dsh-plugin\ 到 <profile>\local-bundles\dsh-peak-clock\
    2. 复制到 <profile>\node_modules\@local\dsh-peak-clock\（hoisted linker 要能解析到）
    3. 在 <profile>\package.json 的 dependencies 与 dsh.profile.bundles 里登记

  改 package.json 前会备份为 package.json.bak-peak-clock-<时间戳>。
  装完必须重启 DSH，界面里才会出现状态位。

.PARAMETER ProfileDir
  DSH profile 目录。省略时用 $env:DSH_PROFILE_DIR，再退回默认路径。

.PARAMETER Uninstall
  卸载：从 package.json 摘掉登记项，删除两处目录。

.EXAMPLE
  .\install-plugin.ps1

.EXAMPLE
  .\install-plugin.ps1 -Uninstall
#>
[CmdletBinding()]
param(
  [string]$ProfileDir = $(
    if ($env:DSH_PROFILE_DIR) { $env:DSH_PROFILE_DIR }
    else { Join-Path $env:USERPROFILE '.dsh\profiles\desktop' }
  ),
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$PluginName = '@local/dsh-peak-clock'
$SourceDir = Join-Path $PSScriptRoot 'dsh-plugin'
$PkgPath = Join-Path $ProfileDir 'package.json'
$BundleDir = Join-Path $ProfileDir 'local-bundles\dsh-peak-clock'
$LinkedDir = Join-Path $ProfileDir 'node_modules\@local\dsh-peak-clock'

function Write-Step($text) { Write-Host "  • $text" -ForegroundColor DarkGray }
function Write-Ok($text) { Write-Host "  ✓ $text" -ForegroundColor Green }
function Write-Warn($text) { Write-Host "  ! $text" -ForegroundColor Yellow }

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

function Save-PackageJson {
  $stamp = Get-Date -Format 'yyyyMMddHHmmss'
  $backup = "$PkgPath.bak-peak-clock-$stamp"
  Copy-Item -LiteralPath $PkgPath -Destination $backup -Force
  Write-Step "已备份 package.json → $(Split-Path -Leaf $backup)"
  $pkg | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $PkgPath -Encoding UTF8 -NoNewline:$false
}

function Remove-Plugin {
  Write-Host '卸载 DeepSeek 峰谷时钟' -ForegroundColor Cyan
  $changed = $false

  if ($pkg['dependencies'].Contains($PluginName)) {
    $pkg['dependencies'].Remove($PluginName)
    $changed = $true
    Write-Step "从 dependencies 移除 $PluginName"
  }
  if (@($pkg['dsh']['profile']['bundles']) -contains $PluginName) {
    $pkg['dsh']['profile']['bundles'] = @($pkg['dsh']['profile']['bundles'] | Where-Object { $_ -ne $PluginName })
    $changed = $true
    Write-Step "从 dsh.profile.bundles 移除 $PluginName"
  }
  if ($changed) { Save-PackageJson } else { Write-Step 'package.json 里本来就没有登记项' }

  foreach ($dir in @($BundleDir, $LinkedDir)) {
    if (Test-Path -LiteralPath $dir) {
      Remove-Item -LiteralPath $dir -Recurse -Force
      Write-Ok "已删除 $dir"
    }
  }

  Write-Host ''
  Write-Host '卸载完成。重启 DSH 后状态位消失。' -ForegroundColor Green
}

# ── 安装 ────────────────────────────────────────────────────
if ($Uninstall) { Remove-Plugin; exit 0 }

if (-not (Test-Path -LiteralPath $SourceDir)) {
  throw "找不到插件源码目录：$SourceDir"
}
$client = Join-Path $SourceDir 'client.js'
if (-not (Test-Path -LiteralPath $client)) {
  throw "缺少 $client —— 先跑一次 node build.mjs 生成产物"
}

Write-Host '安装 DeepSeek 峰谷时钟' -ForegroundColor Cyan

# 1) 复制到两处
foreach ($dir in @($BundleDir, $LinkedDir)) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item -Path (Join-Path $SourceDir '*') -Destination $dir -Recurse -Force
  Write-Ok "已复制到 $dir"
}

# 2) 登记
$depValue = 'file:./local-bundles/dsh-peak-clock'
$dirty = $false
if ($pkg['dependencies'][$PluginName] -ne $depValue) {
  $pkg['dependencies'][$PluginName] = $depValue
  $dirty = $true
  Write-Step "dependencies += $PluginName"
}
if (@($pkg['dsh']['profile']['bundles']) -notcontains $PluginName) {
  $pkg['dsh']['profile']['bundles'] = @($pkg['dsh']['profile']['bundles']) + $PluginName
  $dirty = $true
  Write-Step "dsh.profile.bundles += $PluginName"
}
if ($dirty) { Save-PackageJson } else { Write-Step 'package.json 已是最新，无需修改' }

# 3) 交付前自检
$installed = Join-Path $BundleDir 'client.js'
if (-not (Test-Path -LiteralPath $installed)) { throw '复制后找不到 client.js，安装失败' }
$size = (Get-Item -LiteralPath $installed).Length
Write-Ok "client.js 就位（$size 字节）"

Write-Host ''
Write-Host '装好了 —— 但界面还没加载。' -ForegroundColor Yellow
Write-Host '请重启 DSH：侧栏底部会出现「● 谷 HH:MM」，设置页会多一项「DeepSeek 峰谷时钟」。' -ForegroundColor Yellow
Write-Host '（不想动 DSH 的话，同目录的 peak-clock.html 双击就能用。）' -ForegroundColor DarkGray
Write-Host ''
