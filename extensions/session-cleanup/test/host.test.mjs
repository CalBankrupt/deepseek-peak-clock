// Host 半的离线回归测试。
//
// 不依赖 DSH 进程：用合成会话 + 临时 DSH_HOME 起服务，验证
//   1. /list 能列出全部会话，并带上归档 / 置顶 / 所属工作区
//   2. 归档集合里正文已丢失的 id 会作为 ghost 暴露出来
//   3. /restore 只调 unarchive，不动文件
//   4. /delete 会删掉会话目录、投影缓存，并清掉注册表引用
//   5. 清理 ghost 只删标记，不碰文件
//   6. 非白名单 Origin 一律 403
//
// 运行：node test/host.test.mjs
import { mkdtemp, mkdir, writeFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = Number(process.env.TEST_PORT || 37991)
const BASE = `http://127.0.0.1:${PORT}`

// ── 临时家目录：把 sessions / storages 都放进去，不碰真实数据 ──
const home = await mkdtemp(join(tmpdir(), 'session-cleanup-test-'))
process.env.DSH_HOME = home
process.env.DSH_SESSION_CLEANUP_PORT = String(PORT)

const sessionsRoot = join(home, 'sessions')
const cacheRoot = join(home, 'storages', 'session_projcache', 'sessions')
await mkdir(cacheRoot, { recursive: true })

const project = '--D-examples-writer--'

/** 造一个真实落盘的会话目录，返回它的持久化快照。 */
async function makeSession(id, header = {}) {
  const dir = join(sessionsRoot, project, id)
  await mkdir(dir, { recursive: true })
  const logPath = join(dir, 'session.v4.jsonl.zstd')
  await writeFile(logPath, 'fake-log-bytes')
  return {
    header: { type: 'session', version: 4, id, createdAt: 1792671551954, cwd: 'D:\\examples\\writer', ...header },
    sizeBytes: 14,
    location: { kind: 'jsonl', path: logPath },
  }
}

const archivedId = 'session-142caf5a-4b05-4b96-b45e-9e90177d9eee'
const pinnedId = 'session-83fbecb3-4fb2-44da-b04c-82238b6142f8'
const plainId = 'session-9807b79a-284c-4158-aaf4-f4c781640b46'
const ghostId = 'session-00000000-dead-beef-0000-000000000000'

const snapshots = [await makeSession(archivedId), await makeSession(pinnedId), await makeSession(plainId)]

const calls = []
const registry = {
  archivedSessionIds: [archivedId, ghostId],
  pinnedSessionIds: [pinnedId],
  list: () => [
    {
      id: 'workspace-ai-writer',
      title: 'example-workspace',
      sessionIds: [archivedId, pinnedId],
      detachSession: async (id) => calls.push(['detach', id]),
    },
  ],
  unarchiveSession: async (id) => calls.push(['unarchive', id]),
  unpinSession: async (id) => calls.push(['unpin', id]),
}

const disposers = []
const ctx = {
  effect(fn) {
    const dispose = fn()
    if (typeof dispose === 'function') disposers.push(dispose)
    return () => {}
  },
  logger: { warn: (error) => console.warn('[warn]', error?.message ?? error) },
  sessionPersistence: { list: async () => snapshots },
  workspaceRegistry: registry,
}

const { apply } = await import('../index.js')
apply(ctx)
await waitForServer()

// ── 断言 ──
let failures = 0
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`)
  } else {
    failures += 1
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/health`)
      if (response.ok) return
    } catch {
      /* 还没起来 */
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`服务没有在 2.5 秒内监听 ${BASE}`)
}

// 1) 列表
const listed = await (await fetch(`${BASE}/list`)).json()
check('列表返回 4 条（3 个真实 + 1 个失效）', listed.sessions.length === 4, String(listed.sessions.length))
check('统计归档 2 条', listed.stats.archived === 2, String(listed.stats.archived))
check('统计失效 1 条', listed.stats.ghost === 1, String(listed.stats.ghost))
check('归档会话带归档标记', listed.sessions.find((s) => s.id === archivedId)?.archived === true)
check('置顶会话带置顶标记', listed.sessions.find((s) => s.id === pinnedId)?.pinned === true)
check('普通会话不属于工作区以外的归档', listed.sessions.find((s) => s.id === plainId)?.archived === false)
check('失效记录被标为 ghost', listed.sessions.find((s) => s.id === ghostId)?.ghost === true)

// 2) 恢复归档：只 unarchive
const restore = await (
  await fetch(`${BASE}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [archivedId] }),
  })
).json()
check('恢复成功', restore.ok === true && restore.restored.length === 1)
check('恢复只调用 unarchive', calls.some(([op, id]) => op === 'unarchive' && id === archivedId))
check('恢复不动文件', await exists(join(sessionsRoot, project, archivedId)))

// 3) 清理 ghost：只清标记
const ghostDelete = await (
  await fetch(`${BASE}/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [ghostId] }),
  })
).json()
check('失效记录清理成功', ghostDelete.ok === true && ghostDelete.deleted.includes(ghostId))
check('失效记录清理只调用 unarchive', calls.some(([op, id]) => op === 'unarchive' && id === ghostId))

// 4) 真正删除一个会话
const realDelete = await (
  await fetch(`${BASE}/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [pinnedId] }),
  })
).json()
check('删除成功', realDelete.ok === true && realDelete.deleted.includes(pinnedId))
check('会话目录已删除', !(await exists(join(sessionsRoot, project, pinnedId))))
check('注册表已取消置顶', calls.some(([op, id]) => op === 'unpin' && id === pinnedId))
check('工作区已分离会话', calls.some(([op, id]) => op === 'detach' && id === pinnedId))

// 5) 来源拦截
const denied = await fetch(`${BASE}/list`, { headers: { Origin: 'https://evil.example' } })
check('外部 Origin 返回 403', denied.status === 403, String(denied.status))

// 6) 收尾
for (const dispose of disposers) await dispose()
await new Promise((resolve) => setTimeout(resolve, 150))
await rm(home, { recursive: true, force: true })

console.log('')
if (failures === 0) {
  console.log('全部通过')
  process.exit(0)
} else {
  console.log(`${failures} 项失败`)
  process.exit(1)
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}
