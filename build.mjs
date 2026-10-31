// 把 src/clock-core.js 内联进三个产物：
//   peak-clock.html      —— 双击就能用的独立网页
//   docs/index.html      —— 同一份页面，供 GitHub Pages 从 /docs 直接发布
//   dsh-plugin/client.js —— DSH 侧栏插件
// 规则只有一份，改完 src/clock-core.js 跑一次 `node build.mjs` 即可。
//
// 用法：node build.mjs [--check]
//   --check 只校验产物是否与源码一致，不写文件（CI/自检用）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const checkOnly = process.argv.includes('--check')

const read = (p) => readFileSync(join(here, p), 'utf8')
const core = read('src/clock-core.js').trim()
const PLACEHOLDER = '/*__CLOCK_CORE__*/'

function inject(template, file) {
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`${file} 里找不到占位符 ${PLACEHOLDER}`)
  }
  // 用函数形式替换，避免内容里的 $& / $1 被 String.replace 当成替换模式
  return template.replace(PLACEHOLDER, () => core)
}

const targets = [
  { template: 'src/page.template.html', out: 'peak-clock.html' },
  { template: 'src/page.template.html', out: 'docs/index.html' },
  { template: 'src/client.template.js', out: 'dsh-plugin/client.js' },
]

let changed = 0
for (const { template, out } of targets) {
  const content = inject(read(template), template)
  const exists = existsSync(join(here, out))
  const current = exists ? readFileSync(join(here, out), 'utf8') : null
  if (current === content) {
    console.log(`= ${out} 未变化`)
    continue
  }
  changed++
  if (checkOnly) {
    console.log(`! ${out} 与源码不一致（需要重新构建）`)
    continue
  }
  mkdirSync(dirname(join(here, out)), { recursive: true })
  writeFileSync(join(here, out), content, 'utf8')
  console.log(`✓ 已生成 ${out}（${Buffer.byteLength(content, 'utf8')} 字节）`)
}

if (checkOnly && changed > 0) process.exitCode = 1
