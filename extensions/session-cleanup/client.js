// dsh-session-cleanup 的 Client 半。
//
// 在设置页左侧新增一整页「会话清理」：表格列出本机全部会话，按归档状态筛选，
// 勾选后可以彻底删除（正文目录 + 投影缓存 + 工作区引用），也可以把归档会话
// 恢复出来。删除走 Host 半开的回环 HTTP 服务（默认 http://127.0.0.1:37990）。
//
// client 插件是 window.__ModuleLoader__.load 形式、不能跨文件 require，
// 所以 React 只能从 require('react') 拿，不能用 JSX —— 全用 React.createElement。
window.__ModuleLoader__.load({
  id: '@local/dsh-session-cleanup',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Host 半的监听地址；改端口时两边要一起改（或设 DSH_SESSION_CLEANUP_PORT）。 */
    const ENDPOINT = 'http://127.0.0.1:37990'

    const MUTED = 'var(--dsw-alias-label-secondary, rgba(127,127,127,.95))'
    const BORDER = 'var(--dsw-alias-border-l2, rgba(127,127,127,.28))'
    const TEXT = 'var(--dsw-alias-label-primary, inherit)'
    const DANGER = 'var(--dsw-alias-state-error-primary, #ff453a)'
    const ACCENT = 'var(--dsw-alias-state-business-primary, #4c8dff)'

    // ───────────────────────── 样式 ─────────────────────────

    const CSS = `
.sc-root { font-size: 13px; line-height: 1.55; color: ${TEXT}; max-width: 900px; }
.sc-header { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 4px; }
.sc-title { font-size: 16px; margin: 0; font-weight: 600; }
.sc-subtitle { color: ${MUTED}; margin: 0 0 16px; }
.sc-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.sc-seg { display: inline-flex; border: 1px solid ${BORDER}; border-radius: 8px; overflow: hidden; }
.sc-seg > button { border: 0; background: transparent; color: ${MUTED}; font: inherit; padding: 5px 12px; cursor: pointer; }
.sc-seg > button[data-on="1"] { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14)); color: ${TEXT}; font-weight: 600; }
.sc-search { flex: 1; min-width: 160px; background: transparent; border: 1px solid ${BORDER}; border-radius: 8px; color: ${TEXT}; font: inherit; padding: 5px 10px; }
.sc-search:focus { outline: 2px solid ${ACCENT}; outline-offset: -1px; }
.sc-btn { border: 1px solid ${BORDER}; background: transparent; color: ${TEXT}; font: inherit; padding: 5px 12px; border-radius: 8px; cursor: pointer; }
.sc-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14)); }
.sc-btn:disabled { opacity: .45; cursor: default; }
.sc-btn-danger { border-color: ${DANGER}; color: ${DANGER}; }
.sc-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, ${DANGER} 12%, transparent); }
.sc-table-wrap { border: 1px solid ${BORDER}; border-radius: 10px; overflow: auto; max-height: 58vh; }
.sc-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.sc-table th, .sc-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid ${BORDER}; vertical-align: middle; }
.sc-table th { color: ${MUTED}; font-weight: 500; font-size: 12px; position: sticky; top: 0; background: var(--dsw-specific-sidebar-fill, inherit); }
.sc-table tbody tr:last-child td { border-bottom: 0; }
.sc-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08)); }
.sc-table tbody tr[data-selected="1"] { background: color-mix(in srgb, ${ACCENT} 12%, transparent); }
.sc-cell-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
/* 标题必须是可收缩的 flex 项：没有 min-width:0 时它会被压到只剩一个字。 */
.sc-cell-title > span:first-child { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-cell-sub { margin-top: 2px; font-size: 11.5px; color: ${MUTED}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-table tbody tr[data-disabled="1"] { cursor: default; }
.sc-table tbody tr[data-disabled="1"] .sc-cell-title > span:first-child { color: ${MUTED}; }
.sc-table tbody tr:not([data-disabled="1"]) { cursor: pointer; }
.sc-badge { flex: none; font-size: 11px; line-height: 1; padding: 2px 5px; border-radius: 4px; border: 1px solid ${BORDER}; color: ${MUTED}; }
.sc-badge-archived { border-color: ${ACCENT}; color: ${ACCENT}; }
.sc-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; color: ${MUTED}; }
.sc-right { text-align: right; }
.sc-nowrap { white-space: nowrap; }
.sc-empty { padding: 32px 16px; text-align: center; color: ${MUTED}; }
.sc-notice { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; border: 1px solid ${BORDER}; color: ${MUTED}; }
.sc-notice-error { border-color: ${DANGER}; color: ${DANGER}; }
.sc-confirm { margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; border: 1px solid ${DANGER}; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sc-confirm-text { color: ${TEXT}; }
.sc-foot { color: ${MUTED}; font-size: 12px; margin-top: 12px; }
`

    /** 注入一次样式；插件重载时先清掉旧的。 */
    function installStyle() {
      if (typeof document === 'undefined') return
      const existing = document.querySelector('style[data-dsh-session-cleanup]')
      if (existing) existing.remove()
      const tag = document.createElement('style')
      tag.dataset.dshSessionCleanup = '1'
      tag.textContent = CSS
      document.head.appendChild(tag)
    }

    // ───────────────────────── 小工具 ─────────────────────────

    /**
     * 当前打开着的会话 id —— 它不能被删除，否则正在用的对话会当场崩掉。
     * 值来自客户端持久化的 `dsh.sessions.current`，格式随版本可能变化，
     * 解析不出来时返回 null，不阻塞其他会话的删除。
     *
     * @returns {string | null} 当前会话 id 或 null。
     */
    function readCurrentSessionId() {
      try {
        const raw = window.localStorage.getItem('dsh.sessions.current')
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (typeof parsed === 'string') return parsed
        if (parsed && typeof parsed === 'object') {
          const candidate = parsed.sessionId ?? parsed.id ?? parsed.value
          if (typeof candidate === 'string') return candidate
        }
      } catch {
        /* 解析失败就当作没有当前会话。 */
      }
      return null
    }

    /**
     * 字节数转人类可读。
     *
     * @param {number} bytes - 字节数。
     * @returns {string} 如 "1.4 MB"。
     */
    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '—'
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
      return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    /**
     * 时间戳转相对时间。
     *
     * @param {number | null} epochMs - 毫秒时间戳。
     * @returns {string} 如 "3 天前"。
     */
    function formatWhen(epochMs) {
      if (!Number.isFinite(epochMs) || epochMs <= 0) return '—'
      const delta = Date.now() - epochMs
      const minute = 60_000
      const hour = 60 * minute
      const day = 24 * hour
      if (delta < minute) return '刚刚'
      if (delta < hour) return `${Math.floor(delta / minute)} 分钟前`
      if (delta < day) return `${Math.floor(delta / hour)} 小时前`
      if (delta < 30 * day) return `${Math.floor(delta / day)} 天前`
      return new Date(epochMs).toLocaleDateString('zh-CN')
    }

    /**
     * 目录只显示末尾两级，避免长路径撑破表格。
     *
     * @param {string} cwd - 工作目录。
     * @returns {string} 缩短后的目录。
     */
    function shortPath(cwd) {
      if (!cwd) return '—'
      const parts = cwd.split(/[\\/]/).filter(Boolean)
      return parts.slice(-2).join('\\')
    }

    // ───────────────────────── 页面 ─────────────────────────

    function SessionCleanupPage() {
      const [data, setData] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [filter, setFilter] = React.useState('all')
      const [query, setQuery] = React.useState('')
      const [selected, setSelected] = React.useState(() => new Set())
      const [confirming, setConfirming] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const currentId = React.useRef(readCurrentSessionId())

      const load = React.useCallback(async () => {
        setLoading(true)
        try {
          const response = await fetch(`${ENDPOINT}/list`, { cache: 'no-store' })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload?.ok) {
            throw new Error(payload?.error || `HTTP ${response.status}`)
          }
          setData(payload)
          setError(null)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setLoading(false)
        }
      }, [])

      React.useEffect(() => {
        load()
      }, [load])

      const sessions = data?.sessions ?? []
      const current = currentId.current

      const visible = React.useMemo(() => {
        const needle = query.trim().toLowerCase()
        return sessions.filter((session) => {
          if (filter === 'archived' && !session.archived) return false
          if (filter === 'active' && session.archived) return false
          if (!needle) return true
          return (
            session.title.toLowerCase().includes(needle) ||
            session.cwd.toLowerCase().includes(needle) ||
            session.id.toLowerCase().includes(needle)
          )
        })
      }, [sessions, filter, query])

      const selectable = visible.filter(
        (session) => session.id !== current && (session.materialized || session.ghost),
      )
      const selectedCount = selected.size
      const archivedCount = sessions.filter((session) => session.archived).length
      const ghostCount = sessions.filter((session) => session.ghost).length

      const toggleOne = (id) => {
        setSelected((previous) => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      const toggleAll = () => {
        setSelected((previous) => {
          const allChosen = selectable.length > 0 && selectable.every((session) => previous.has(session.id))
          if (allChosen) return new Set()
          return new Set(selectable.map((session) => session.id))
        })
      }

      const requestDelete = (ids) => {
        if (ids.length === 0) return
        setConfirming({ ids })
      }

      const runDelete = async () => {
        if (confirming === null) return
        setBusy(true)
        try {
          const response = await fetch(`${ENDPOINT}/delete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: confirming.ids }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload?.ok) {
            throw new Error(payload?.error || `HTTP ${response.status}`)
          }
          const deleted = payload.deleted?.length ?? 0
          const failed = payload.failed ?? []
          setNotice({
            tone: failed.length === 0 ? 'ok' : 'warn',
            text:
              failed.length === 0
                ? `已彻底删除 ${deleted} 个会话。`
                : `已删除 ${deleted} 个；${failed.length} 个失败：${failed
                    .map((item) => `${item.id.slice(0, 18)}…（${item.error}）`)
                    .join('；')}`,
          })
          setSelected(new Set())
          setConfirming(null)
          await load()
        } catch (cause) {
          setNotice({
            tone: 'error',
            text: `删除失败：${cause instanceof Error ? cause.message : String(cause)}`,
          })
        } finally {
          setBusy(false)
        }
      }

      const runRestore = async (ids) => {
        if (ids.length === 0) return
        setBusy(true)
        try {
          const response = await fetch(`${ENDPOINT}/restore`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload?.ok) {
            throw new Error(payload?.error || `HTTP ${response.status}`)
          }
          setNotice({ tone: 'ok', text: `已恢复 ${payload.restored?.length ?? 0} 个会话到原位置。` })
          setSelected(new Set())
          await load()
        } catch (cause) {
          setNotice({
            tone: 'error',
            text: `恢复失败：${cause instanceof Error ? cause.message : String(cause)}`,
          })
        } finally {
          setBusy(false)
        }
      }

      const selectedArchived = sessions.filter((session) => selected.has(session.id) && session.archived)

      // ── 渲染 ──

      const header = h(
        'div',
        { className: 'sc-header' },
        h('h2', { className: 'sc-title' }, '会话清理'),
        h(
          'button',
          { type: 'button', className: 'sc-btn', onClick: load, disabled: loading || busy },
          loading ? '刷新中…' : '刷新',
        ),
      )

      const subtitle = h(
        'p',
        { className: 'sc-subtitle' },
        `本机共 ${sessions.length} 个会话，其中 ${archivedCount} 个已归档${
          ghostCount > 0 ? `（含 ${ghostCount} 条正文已丢失的失效记录）` : ''
        }，占用 ${formatBytes(
          data?.stats?.bytes ?? 0,
        )}。归档只隐藏会话、不删数据；这里可以把会话连同正文、缓存与工作区引用一起删掉。`,
      )

      const toolbar = h(
        'div',
        { className: 'sc-toolbar' },
        h(
          'div',
          { className: 'sc-seg', role: 'group', 'aria-label': '筛选' },
          [
            ['all', `全部 ${sessions.length}`],
            ['archived', `已归档 ${archivedCount}`],
            ['active', `未归档 ${sessions.length - archivedCount}`],
          ].map(([value, label]) =>
            h(
              'button',
              {
                key: value,
                type: 'button',
                'data-on': filter === value ? '1' : '0',
                onClick: () => setFilter(value),
              },
              label,
            ),
          ),
        ),
        h('input', {
          className: 'sc-search',
          type: 'search',
          placeholder: '按标题、目录或会话 id 过滤…',
          value: query,
          onChange: (event) => setQuery(event.target.value),
          'aria-label': '过滤会话',
        }),
        h(
          'button',
          {
            type: 'button',
            className: 'sc-btn sc-btn-danger',
            disabled: busy || selectedCount === 0,
            onClick: () => requestDelete([...selected]),
          },
          `删除选中${selectedCount > 0 ? `（${selectedCount}）` : ''}`,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'sc-btn',
            disabled: busy || selectedArchived.length === 0,
            onClick: () => runRestore(selectedArchived.map((session) => session.id)),
          },
          '恢复选中归档',
        ),
        archivedCount > 0
          ? h(
              'button',
              {
                type: 'button',
                className: 'sc-btn sc-btn-danger',
                disabled: busy,
                onClick: () =>
                  requestDelete(
                    sessions
                      .filter(
                        (session) =>
                          session.archived &&
                          session.id !== current &&
                          (session.materialized || session.ghost),
                      )
                      .map((session) => session.id),
                  ),
              },
              `删除全部已归档（${archivedCount}）`,
            )
          : null,
      )

      const confirmingGhosts =
        confirming === null
          ? 0
          : confirming.ids.filter((id) => sessions.some((session) => session.id === id && session.ghost)).length
      const allGhosts = confirming !== null && confirmingGhosts === confirming.ids.length

      const confirmBar =
        confirming === null
          ? null
          : h(
              'div',
              { className: 'sc-confirm' },
              h(
                'div',
                { className: 'sc-confirm-text' },
                allGhosts
                  ? `将清理 ${confirming.ids.length} 条失效的归档记录：正文已不在磁盘上，只从归档集合里移除标记。`
                  : `将彻底删除 ${confirming.ids.length} 个会话：正文日志、投影缓存和工作区引用都会被移除，`,
                allGhosts ? null : h('strong', null, '不可恢复'),
                allGhosts ? null : '。',
                confirmingGhosts > 0 && !allGhosts
                  ? `（其中 ${confirmingGhosts} 条是失效记录，只清标记）`
                  : null,
              ),
              h(
                'div',
                { style: { display: 'flex', gap: 8 } },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'sc-btn',
                    disabled: busy,
                    onClick: () => setConfirming(null),
                  },
                  '取消',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'sc-btn sc-btn-danger',
                    disabled: busy,
                    onClick: runDelete,
                  },
                  busy ? '删除中…' : '确认删除',
                ),
              ),
            )

      const allSelectableChosen =
        selectable.length > 0 && selectable.every((session) => selected.has(session.id))

      const rows =
        visible.length === 0
          ? h(
              'tr',
              null,
              h(
                'td',
                { className: 'sc-empty', colSpan: 5 },
                loading ? '正在读取会话…' : '没有符合条件的会话。',
              ),
            )
          : visible.map((session) => {
              const isCurrent = session.id === current
              const isSelected = selected.has(session.id)
              // 失效条目（正文已不在磁盘、只剩归档标记）必须允许勾选，否则永远清不掉。
              const disabled = isCurrent || (!session.materialized && !session.ghost)
              const title = session.ghost
                ? '（已失效的归档记录）'
                : session.title || `${session.id.slice(0, 18)}…`
              const meta = session.ghost
                ? session.id
                : [shortPath(session.cwd), session.workspaceTitle || '未分组'].filter(Boolean).join(' · ')
              return h(
                'tr',
                {
                  key: session.id,
                  'data-selected': isSelected ? '1' : '0',
                  'data-disabled': disabled ? '1' : '0',
                  onClick: (event) => {
                    if (disabled) return
                    // 勾选框和按钮自己处理点击，避免整行点击再翻一次。
                    if (event.target.closest('input, button, a')) return
                    toggleOne(session.id)
                  },
                },
                h(
                  'td',
                  { style: { width: 34 } },
                  h('input', {
                    type: 'checkbox',
                    checked: isSelected,
                    disabled: disabled,
                    onChange: () => toggleOne(session.id),
                    'aria-label': `选择 ${title}`,
                  }),
                ),
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { className: 'sc-cell-title' },
                    h('span', { title: session.title || session.id }, title),
                    session.ghost
                      ? h('span', { className: 'sc-badge sc-badge-archived' }, '已失效')
                      : session.archived
                        ? h('span', { className: 'sc-badge sc-badge-archived' }, '已归档')
                        : null,
                    session.pinned ? h('span', { className: 'sc-badge' }, '置顶') : null,
                    isCurrent ? h('span', { className: 'sc-badge' }, '当前会话') : null,
                  ),
                  h('div', { className: 'sc-cell-sub', title: session.cwd || session.id }, meta),
                ),
                h(
                  'td',
                  { className: 'sc-mono sc-nowrap sc-right' },
                  session.ghost ? '—' : formatBytes(session.sizeBytes),
                ),
                h(
                  'td',
                  { className: 'sc-mono sc-nowrap sc-right' },
                  formatWhen(session.updatedAt ?? session.createdAt),
                ),
                h(
                  'td',
                  { className: 'sc-nowrap sc-right' },
                  session.ghost
                    ? h('span', { className: 'sc-mono' }, '清理')
                    : session.archived
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'sc-btn',
                            disabled: busy,
                            onClick: (event) => {
                              event.stopPropagation()
                              runRestore([session.id])
                            },
                            style: { padding: '2px 8px' },
                          },
                          '恢复',
                        )
                      : h(
                          'span',
                          { className: 'sc-mono', title: session.id },
                          `${session.id.slice(0, 10)}…`,
                        ),
                ),
              )
            })

      const table = h(
        'div',
        { className: 'sc-table-wrap' },
        h(
          'table',
          { className: 'sc-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h(
                'th',
                { style: { width: 34 } },
                h('input', {
                  type: 'checkbox',
                  checked: allSelectableChosen,
                  disabled: selectable.length === 0,
                  onChange: toggleAll,
                  'aria-label': '全选',
                }),
              ),
              h('th', null, '会话'),
              h('th', { className: 'sc-right', style: { width: 72 } }, '大小'),
              h('th', { className: 'sc-right', style: { width: 92 } }, '最近活动'),
              h('th', { className: 'sc-right', style: { width: 72 } }, '操作'),
            ),
          ),
          h('tbody', null, rows),
        ),
      )

      const notices = []
      if (error !== null) {
        notices.push(
          h(
            'p',
            { key: 'error', className: 'sc-notice sc-notice-error' },
            `无法连接会话清理服务（${ENDPOINT}）：${error}。请确认 DSH 已重启、端口未被占用。`,
          ),
        )
      }
      if (notice !== null) {
        notices.push(
          h(
            'p',
            {
              key: 'notice',
              className: notice.tone === 'error' ? 'sc-notice sc-notice-error' : 'sc-notice',
            },
            notice.text,
          ),
        )
      }

      const foot = h(
        'p',
        { className: 'sc-foot' },
        `服务地址 ${ENDPOINT}（仅本机回环）。会话默认存放于 `,
        h('span', { className: 'sc-mono' }, data?.stats?.cacheDir ?? '…'),
        ' 的上一级 sessions 目录；删除后无法恢复，建议先确认没有要留档的对话。',
      )

      return h('div', { className: 'sc-root' }, header, subtitle, confirmBar, toolbar, table, ...notices, foot)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        installStyle()
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'session-cleanup',
              order: 32,
              label: () => '会话清理',
            },
            SessionCleanupPage,
          ),
        )
      },
    }
  },
})
