/**
 * dsh-session-cleanup 的 Host 半。
 *
 * DSH 的会话持久化层没有删除接口（README 原话：「不删除会话文件 —— 日志在 root
 * 下累积，直到外部移除；seam 无删除接口」），UI 里也只有归档、没有删除。
 * 本插件补上「删除」这一半：在 DSH 进程内枚举会话，把会话正文目录、投影缓存
 * 和工作区引用一起清掉，并通过一个仅回环的 HTTP 服务交给设置页使用。
 *
 * 三个接口：
 *   GET  /list     返回全部会话（标题、目录、大小、更新时间、归档/置顶、所属工作区）
 *   POST /delete   { ids: string[] } 彻底删除
 *   POST /restore  { ids: string[] } 取消归档
 *
 * 为什么自己起 HTTP：Client 半在桌面端跑在 dsh-app:// 协议下，相对路径 fetch
 * 到不了 DSH 的 web 服务；而 DSH 也没有可用的 remote 方法。独立回环端口是
 * profile 里已验证的做法（见 dsh-novel-update）。
 *
 * 只 import node: 内置模块 —— profile 目录下没有 node_modules。
 */
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { readFile, rm, stat } from 'node:fs/promises'

export const name = 'session-cleanup'
// 注意：不要注入 `sessions` —— 那是内存中的 live 会话表（SessionStore），
// 只包含当前打开着的会话。完整的历史会话在持久化后端里，服务名是
// `sessionPersistence`；`sessionQuery.listSessions()` 虽然也能列，但它的
// 返回记录不带文件位置（location），删除时用不了。
export const inject = ['sessionPersistence', 'workspaceRegistry']

/** 默认监听端口；被占用时可用 DSH_SESSION_CLEANUP_PORT 覆盖。 */
const DEFAULT_PORT = 37990

/** 请求体上限：只收 id 列表，1 MB 足够。 */
const MAX_BODY_BYTES = 1024 * 1024

/**
 * 判断请求来源是否可信。
 *
 * 删除是破坏性操作，必须挡住浏览器里的跨站请求。只放行三类来源：
 *   - DSH 桌面端自己的协议（dsh-app://...）
 *   - 本机回环地址上的任意端口（Web GUI 的端口会变）
 *   - 没有 Origin / Origin: null（部分 Electron 渲染进程与 curl 会这样发）
 * 外部站点不在本机，仍然会被拒。
 *
 * @param {string | undefined} origin - 请求的 Origin 头。
 * @returns {boolean} 是否允许。
 */
function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return true
  if (origin.startsWith('dsh-app://')) return true
  try {
    const host = new URL(origin).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

/**
 * 构造响应头；只有可信来源才回写 Access-Control-Allow-Origin。
 *
 * @param {string | undefined} origin - 请求的 Origin 头。
 * @returns {Record<string, string>} 响应头。
 */
function corsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  }
  if (origin && isAllowedOrigin(origin)) headers['Access-Control-Allow-Origin'] = origin
  return headers
}

/**
 * 写一个 JSON 响应。
 *
 * @param {import('node:http').ServerResponse} res - 响应对象。
 * @param {number} status - HTTP 状态码。
 * @param {unknown} body - 要序列化的内容。
 * @param {string | undefined} origin - 请求的 Origin 头。
 */
function sendJson(res, status, body, origin) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    ...corsHeaders(origin),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  })
  res.end(payload)
}

/**
 * 读取并解析请求体。超限或非法 JSON 都会抛错，由调用方转成 400。
 *
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @returns {Promise<unknown>} 解析后的 JSON。
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(new Error(`请求体不是合法 JSON：${error instanceof Error ? error.message : String(error)}`))
      }
    })
    req.on('error', reject)
  })
}

/**
 * 把 header 里的 createdAt 归一成毫秒时间戳（可能是数字，也可能是 ISO 字符串）。
 *
 * @param {unknown} value - 原始值。
 * @returns {number | null} 毫秒时间戳，无法识别时为 null。
 */
function toEpochMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return null
}

/**
 * 安装插件的 HTTP 服务。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - 插件上下文。
 */
export function apply(ctx) {
  const port = Number(process.env.DSH_SESSION_CLEANUP_PORT || DEFAULT_PORT)
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const cacheDir = join(home, 'storages', 'session_projcache', 'sessions')

  /** 最近一次列表快照的缓存：设置页反复刷新时不必每次都全量 stat。 */
  let cached = null
  let cachedAt = 0
  const CACHE_TTL_MS = 1500

  /**
   * 读一个会话的标题。标题只存在于投影缓存里（会话日志里是事件流，代价高），
   * 读不到就退回空串，由前端显示会话 id 前缀。
   *
   * @param {string} id - 会话 id。
   * @returns {Promise<string>} 标题。
   */
  async function readTitle(id) {
    try {
      const raw = await readFile(join(cacheDir, `${id}.json`), 'utf8')
      const parsed = JSON.parse(raw)
      const value = parsed?.record?.rows?.title?.val
      return typeof value === 'string' ? value : ''
    } catch {
      return ''
    }
  }

  /**
   * 读一个会话日志文件的修改时间，作为「最后活动」的近似值。
   *
   * @param {string} path - 日志文件路径。
   * @returns {Promise<number | null>} 毫秒时间戳。
   */
  async function readMtime(path) {
    try {
      const info = await stat(path)
      return info.mtimeMs
    } catch {
      return null
    }
  }

  /**
   * 汇总当前进程能看到的全部会话，并附上归档/置顶/所属工作区。
   *
   * @returns {Promise<{ sessions: object[], stats: object }>} 列表与统计。
   */
  async function buildList() {
    if (cached !== null && Date.now() - cachedAt < CACHE_TTL_MS) return cached

    const registry = ctx.workspaceRegistry
    const archived = new Set(registry.archivedSessionIds.map(String))
    const pinned = new Set(registry.pinnedSessionIds.map(String))

    /** sessionId → { id, title } */
    const workspaceOf = new Map()
    for (const workspace of registry.list()) {
      for (const sessionId of workspace.sessionIds) {
        workspaceOf.set(String(sessionId), { id: String(workspace.id), title: workspace.title })
      }
    }

    const snapshots = await ctx.sessionPersistence.list()
    const sessions = await Promise.all(
      snapshots.map(async (snapshot) => {
        const id = String(snapshot.header.id)
        const logPath = snapshot.location?.path ?? null
        const [title, mtime] = await Promise.all([
          readTitle(id),
          logPath === null ? Promise.resolve(null) : readMtime(logPath),
        ])
        const workspace = workspaceOf.get(id)
        return {
          id,
          title,
          cwd: typeof snapshot.header.cwd === 'string' ? snapshot.header.cwd : '',
          sizeBytes: Number(snapshot.sizeBytes ?? 0),
          createdAt: toEpochMs(snapshot.header.createdAt),
          updatedAt: mtime,
          archived: archived.has(id),
          pinned: pinned.has(id),
          workspaceId: workspace?.id ?? null,
          workspaceTitle: workspace?.title ?? null,
          /** 没有 location 说明会话还没落盘，删不掉，前端要禁用。 */
          materialized: logPath !== null,
        }
      }),
    )

    sessions.sort((left, right) => {
      const a = right.updatedAt ?? right.createdAt ?? 0
      const b = left.updatedAt ?? left.createdAt ?? 0
      return a - b
    })

    // 归档集合里可能有「正文已经不在磁盘上」的 id：通常是先删了文件、注册表没写干净，
    // 或者手动删过 sessions 目录。这类条目在侧栏里不可见，在持久化列表里也不存在，
    // 但会一直留在 workspace.json，必须有办法清掉，否则永远悬空。
    const known = new Set(sessions.map((session) => session.id))
    const ghosts = [...archived]
      .filter((id) => !known.has(id))
      .map((id) => ({
        id,
        title: '',
        cwd: '',
        sizeBytes: 0,
        createdAt: null,
        updatedAt: null,
        archived: true,
        pinned: false,
        workspaceId: null,
        workspaceTitle: null,
        materialized: false,
        ghost: true,
      }))

    const all = [...sessions, ...ghosts]

    cached = {
      sessions: all,
      stats: {
        total: all.length,
        archived: all.filter((session) => session.archived).length,
        ghost: ghosts.length,
        pinned: all.filter((session) => session.pinned).length,
        bytes: sessions.reduce((sum, session) => sum + session.sizeBytes, 0),
        cacheDir,
        home,
      },
    }
    cachedAt = Date.now()
    return cached
  }

  /**
   * 删除一个会话的磁盘痕迹和注册表引用。
   *
   * 顺序刻意是「先删文件、后改注册表」：文件删不掉（被占用、权限）时直接报错，
   * 注册表保持原样，不会出现「列表里没了、磁盘上还在」的中间态。
   *
   * @param {string} id - 会话 id。
   * @returns {Promise<void>} 完成后 resolve。
   */
  async function removeSession(id) {
    const registry = ctx.workspaceRegistry
    const snapshots = await ctx.sessionPersistence.list()
    const snapshot = snapshots.find((candidate) => String(candidate.header.id) === id)
    const archived = registry.archivedSessionIds.map(String).includes(id)
    const pinned = registry.pinnedSessionIds.map(String).includes(id)

    if (snapshot === undefined) {
      // 正文已经不在了：只清理残留的归档/置顶标记，否则它会变成永远删不掉的幽灵条目。
      if (!archived && !pinned) throw new Error('会话不存在或已经删除')
      if (archived) await registry.unarchiveSession(id)
      if (pinned) await registry.unpinSession(id)
      cached = null
      return
    }

    const logPath = snapshot.location?.path ?? null
    if (logPath === null) throw new Error('会话尚未落盘，没有可删除的文件')

    // 先清注册表、再删文件：反过来的话，文件删到一半失败会留下悬空的归档标记。
    if (archived) await registry.unarchiveSession(id)
    if (pinned) await registry.unpinSession(id)
    for (const workspace of registry.list()) {
      if (workspace.sessionIds.some((sessionId) => String(sessionId) === id)) {
        await workspace.detachSession(id)
      }
    }

    // 会话目录里除了 session.v4.jsonl.zstd 没有别的东西，整目录删掉。
    await rm(dirname(logPath), { recursive: true, force: true })
    await rm(join(cacheDir, `${id}.json`), { force: true })

    cached = null
  }

  /**
   * 取消归档（不删数据）。归档集合是注册表全局的，取消后会话回到原位置。
   *
   * @param {string} id - 会话 id。
   * @returns {Promise<void>} 完成后 resolve。
   */
  async function restoreSession(id) {
    await ctx.workspaceRegistry.unarchiveSession(id)
    cached = null
  }

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin

    if (!isAllowedOrigin(origin)) {
      return sendJson(res, 403, { ok: false, error: '来源不被允许' }, origin)
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(origin))
      return res.end()
    }

    let url
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1')
    } catch {
      return sendJson(res, 400, { ok: false, error: '请求地址非法' }, origin)
    }

    try {
      if (req.method === 'GET' && url.pathname === '/list') {
        const payload = await buildList()
        return sendJson(res, 200, { ok: true, ...payload }, origin)
      }

      if (req.method === 'POST' && url.pathname === '/delete') {
        const body = await readJsonBody(req)
        const ids = Array.isArray(body?.ids) ? body.ids.map(String) : []
        if (ids.length === 0) return sendJson(res, 400, { ok: false, error: '没有指定要删除的会话' }, origin)

        const deleted = []
        const failed = []
        for (const id of ids) {
          try {
            await removeSession(id)
            deleted.push(id)
          } catch (error) {
            failed.push({ id, error: error instanceof Error ? error.message : String(error) })
          }
        }
        return sendJson(res, 200, { ok: true, deleted, failed }, origin)
      }

      if (req.method === 'POST' && url.pathname === '/restore') {
        const body = await readJsonBody(req)
        const ids = Array.isArray(body?.ids) ? body.ids.map(String) : []
        if (ids.length === 0) return sendJson(res, 400, { ok: false, error: '没有指定要恢复的会话' }, origin)

        const restored = []
        const failed = []
        for (const id of ids) {
          try {
            await restoreSession(id)
            restored.push(id)
          } catch (error) {
            failed.push({ id, error: error instanceof Error ? error.message : String(error) })
          }
        }
        return sendJson(res, 200, { ok: true, restored, failed }, origin)
      }

      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, { ok: true, port, home }, origin)
      }

      // 诊断用：直接暴露注册表原始状态，排查「归档标记与磁盘不一致」。
      if (req.method === 'GET' && url.pathname === '/debug') {
        const registry = ctx.workspaceRegistry
        const persisted = await ctx.sessionPersistence.list()
        return sendJson(
          res,
          200,
          {
            ok: true,
            archived: registry.archivedSessionIds.map(String),
            pinned: registry.pinnedSessionIds.map(String),
            workspaces: registry.list().map((workspace) => ({
              id: String(workspace.id),
              title: workspace.title,
              sessions: workspace.sessionIds.length,
            })),
            persisted: persisted.length,
            persistedIds: persisted.map((snapshot) => String(snapshot.header.id)),
          },
          origin,
        )
      }

      return sendJson(res, 404, { ok: false, error: '未知接口' }, origin)
    } catch (error) {
      ctx.logger?.warn?.(error)
      return sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }, origin)
    }
  })

  server.on('error', (error) => {
    ctx.logger?.warn?.(`session-cleanup: HTTP 服务启动失败（端口 ${port}）：${error.message}`)
  })

  ctx.effect(() => {
    server.listen(port, '127.0.0.1')
    return () => {
      server.close()
    }
  }, 'session-cleanup: loopback HTTP server')
}
