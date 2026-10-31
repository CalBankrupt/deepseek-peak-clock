// dsh-peak-clock 的 Client 半。
//
// 两处界面：
//   ① 侧栏底部（左下角账号那一带）的紧凑状态位：一个彩色圆点 + 「峰/谷」+ 倒计时。
//      点开是一个小卡片，显示完整倒计时与价格。
//   ② 设置页左侧新增一项，右侧是完整页面（大倒计时 + 价格表 + 规则说明）。
//
// 全部本地计算：没有网络请求、没有 Host 侧逻辑，也不需要 MCP。
// 规则与节假日表在 __CLOCK_CORE__ 里（与独立网页版共用同一份源码，构建时内联）。
//
// client 插件是 window.__ModuleLoader__.load 形式、**不能跨文件 require**，
// 所以这里只能是「内联一份核心规则」—— 改规则请改 src/clock-core.js 后重新构建。
window.__ModuleLoader__.load({
  id: '@local/dsh-peak-clock',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /*__CLOCK_CORE__*/
    const C = window.DSClockCore

    const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
    const PEAK_COLOR = '#ff453a'
    const OFF_COLOR = '#2fd35c'
    const LINE = 'rgba(127,127,127,.28)'
    const MUTED = 'rgba(127,127,127,.95)'

    function isDark() {
      try {
        return !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches
      } catch { return true }
    }

    /** 每秒一跳的当前时间；标签页从后台切回来时立刻补一次。 */
    function useNow(intervalMs) {
      const [now, setNow] = React.useState(Date.now())
      React.useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), intervalMs)
        const onVisible = () => { if (!document.hidden) setNow(Date.now()) }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          window.clearInterval(id)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [intervalMs])
      return now
    }

    function pad2(n) { return (n < 10 ? '0' : '') + n }
    function md(date) { return pad2(date.month) + '-' + pad2(date.day) }

    function whenText(st) {
      const bj = C.beijingParts(st.next)
      const base = '北京时间 ' + md(bj) + ' ' + WEEKDAY[bj.weekday] + ' ' + bj.hhmm
      const sameZone = new Date().getTimezoneOffset() === -480
      if (sameZone) return base
      const local = new Date(st.next).toLocaleString('zh-CN', {
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
      })
      return base + '（本地 ' + local + '）'
    }

    /** 价格表：谷/峰两列，当前时段高亮。 */
    function PriceTable({ st, dense }) {
      const isPeak = st.peak
      const rows = [
        ['cacheHit', '输入 · 缓存命中'],
        ['cacheMiss', '输入 · 缓存未命中'],
        ['output', '输出'],
      ]
      const fontSize = dense ? 11.5 : 13
      const cell = { padding: dense ? '5px 3px' : '7px 4px', borderBottom: '1px solid ' + LINE, textAlign: 'right', fontWeight: 400, fontVariantNumeric: 'tabular-nums' }
      const head = { ...cell, fontSize: 11, color: MUTED, borderBottom: '1px solid ' + LINE }
      const on = { fontWeight: 700, color: isPeak ? PEAK_COLOR : OFF_COLOR }
      const dim = { color: MUTED }

      return h('table', { style: { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize } },
        h('caption', { style: { padding: '0 0 6px', textAlign: 'left', fontSize: 11, color: MUTED } },
          C.PRICING.unit),
        h('colgroup', null,
          h('col', { style: { width: '52%' } }),
          h('col', { style: { width: '24%' } }),
          h('col', { style: { width: '24%' } })),
        h('thead', null, h('tr', null,
          h('th', { style: { ...head, textAlign: 'left' } }),
          h('th', { style: isPeak ? head : { ...head, color: OFF_COLOR } }, '谷'),
          h('th', { style: isPeak ? { ...head, color: PEAK_COLOR } : head }, '峰'))),
        C.PRICING.models.map((model) =>
          h('tbody', { key: model.id },
            h('tr', null,
              h('th', {
                colspan: 3,
                style: {
                  padding: dense ? '9px 3px 2px' : '12px 4px 2px',
                  borderBottom: 'none',
                  textAlign: 'left',
                  fontSize: 11,
                  fontWeight: 600,
                },
              },
                model.name,
                h('span', { style: { display: 'block', marginTop: 1, fontSize: 10, fontWeight: 400, color: MUTED } },
                  model.version))),
            rows.map(([key, label]) =>
              h('tr', { key },
                h('th', { style: { ...cell, textAlign: 'left', fontWeight: 400 } }, label),
                h('td', { style: { ...cell, ...(isPeak ? dim : on) } }, model[key].off),
                h('td', { style: { ...cell, ...(isPeak ? on : dim) } }, model[key].peak))))))
    }

    /** 状态行：彩色圆点 + 峰/谷 + 一句原因。 */
    function StatusLine({ st, size }) {
      const color = st.peak ? PEAK_COLOR : OFF_COLOR
      return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center' } },
        h('span', {
          style: {
            width: size || 9,
            height: size || 9,
            borderRadius: '50%',
            background: color,
            boxShadow: '0 0 8px ' + color,
            flex: 'none',
          },
        }),
        h('span', { style: { fontSize: 15, fontWeight: 600, color } },
          st.peak ? '峰时段' : '谷时段'),
        h('span', { style: { fontSize: 11, color: MUTED, whiteSpace: 'nowrap' } },
          C.reasonText(st) || ''))
    }

    /** 大倒计时块。 */
    function Countdown({ st, big }) {
      const color = st.peak ? PEAK_COLOR : OFF_COLOR
      return h('div', { style: { textAlign: 'center' } },
        h('div', { style: { fontSize: 11, color: MUTED, marginBottom: 2 } },
          st.peak ? '距离谷时段开始' : '距离峰时段开始'),
        h('div', {
          style: {
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: big ? 34 : 26,
            fontWeight: 700,
            letterSpacing: '.02em',
            fontVariantNumeric: 'tabular-nums',
            color,
            lineHeight: 1.15,
          },
        }, C.formatDuration(st.remaining)),
        h('div', { style: { fontSize: 11, color: MUTED, marginTop: 4 } }, whenText(st)))
    }

    // ───────────────────── ① 侧栏状态位 ─────────────────────

    const CARD_WIDTH = 296

    /**
     * 悬停提示。时间在 mouseenter 的瞬间定格 —— 父组件每秒 re-render 时，
     * 这里拿到的 st 来自冻结的 hover.at，DOM 文本不变化，所以不会闪。
     *
     * 早先这里用的是按钮的原生 title：倒计时每秒变化 → 浏览器每秒把 tooltip
     * 关掉重开 → 看上去就是频闪。原生 tooltip 没法「冻结」，只能自己画。
     *
     * pointerEvents: 'none' 也很关键：浮层不挡鼠标，否则鼠标一动就会在
     * enter / leave 之间反复横跳。
     */
    function HoverTip({ st, left, bottom, dark }) {
      const color = st.peak ? PEAK_COLOR : OFF_COLOR
      return h('div', {
        'aria-hidden': true,
        style: {
          position: 'fixed',
          left,
          bottom,
          width: 198,
          zIndex: 79,
          pointerEvents: 'none',
          padding: '9px 11px 8px',
          borderRadius: 10,
          border: '1px solid ' + LINE,
          background: dark ? '#171a20' : '#ffffff',
          color: dark ? '#eef1f5' : '#14171c',
          boxShadow: '0 8px 26px rgba(0,0,0,.34)',
          fontFamily: 'inherit',
        },
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          h('span', {
            style: {
              width: 7, height: 7, borderRadius: '50%', flex: 'none',
              background: color, boxShadow: '0 0 6px ' + color,
            },
          }),
          h('span', { style: { fontSize: 12, fontWeight: 600, color } }, st.peak ? '峰时段' : '谷时段')),
        h('div', {
          style: {
            marginTop: 3,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            fontSize: 19,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            color,
            lineHeight: 1.2,
          },
        }, C.formatDuration(st.remaining)),
        h('div', { style: { marginTop: 2, fontSize: 10.5, color: MUTED } }, whenText(st)),
        h('div', { style: { marginTop: 5, fontSize: 10, color: MUTED, opacity: .75 } },
          '悬停定格 · 点击看价格'))
    }

    function ClockPill() {
      const now = useNow(1000)
      const st = C.statusAt(now)
      const [open, setOpen] = React.useState(false)
      const [pos, setPos] = React.useState(null)
      const [hover, setHover] = React.useState(null)
      const btnRef = React.useRef(null)
      const cardRef = React.useRef(null)
      const color = st.peak ? PEAK_COLOR : OFF_COLOR
      const dark = isDark()

      /** 弹层锚点：贴着按钮左上角往上长。 */
      function anchor() {
        const btn = btnRef.current
        if (!btn) return null
        const r = btn.getBoundingClientRect()
        return {
          left: Math.max(8, Math.min(r.left, window.innerWidth - CARD_WIDTH - 8)),
          bottom: Math.max(8, window.innerHeight - r.top + 8),
        }
      }

      function toggle() {
        setHover(null)
        if (!open) setPos(anchor())
        setOpen((v) => !v)
      }

      // 悬停只在进入的瞬间取一次快照，之后不再走秒。
      function onEnter() {
        if (open) return
        const a = anchor()
        if (a) setHover({ at: Date.now(), left: a.left, bottom: a.bottom })
      }

      function onLeave() { setHover(null) }

      React.useEffect(() => {
        if (!open) return
        const onDown = (e) => {
          if (cardRef.current && cardRef.current.contains(e.target)) return
          if (btnRef.current && btnRef.current.contains(e.target)) return
          setOpen(false)
        }
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      const label = (st.peak ? '峰' : '谷') + ' ' + C.formatCompact(st.remaining)
      const hoverSt = hover ? C.statusAt(hover.at) : null

      return h('span', {
        style: { display: 'inline-flex', position: 'relative' },
        onMouseEnter: onEnter,
        onMouseLeave: onLeave,
      },
        h('button', {
          ref: btnRef,
          type: 'button',
          onClick: toggle,
          'aria-label': 'DeepSeek 峰谷时钟：' + label,
          'aria-expanded': open,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '3px 7px 3px 6px',
            background: 'transparent',
            border: 'none',
            borderRadius: 6,
            color: 'inherit',
            cursor: 'pointer',
            font: 'inherit',
            lineHeight: 1,
          },
        },
          h('span', {
            style: {
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: color,
              boxShadow: '0 0 6px ' + color,
              flex: 'none',
            },
          }),
          h('span', { style: { fontSize: 11, opacity: .85, whiteSpace: 'nowrap' } }, st.peak ? '峰' : '谷'),
          h('span', {
            style: { fontSize: 11, opacity: .55, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
          }, C.formatCompact(st.remaining))),

        hoverSt ? h(HoverTip, {
          st: hoverSt,
          left: hover.left,
          bottom: hover.bottom,
          dark,
        }) : null,

        open && pos ? h('div', {
          ref: cardRef,
          role: 'dialog',
          'aria-label': 'DeepSeek 峰谷时钟',
          style: {
            position: 'fixed',
            left: pos.left,
            bottom: pos.bottom,
            width: CARD_WIDTH,
            zIndex: 80,
            padding: '14px 14px 12px',
            borderRadius: 12,
            border: '1px solid ' + LINE,
            background: dark ? '#171a20' : '#ffffff',
            color: dark ? '#eef1f5' : '#14171c',
            boxShadow: '0 12px 36px rgba(0,0,0,.38)',
            fontFamily: 'inherit',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 } },
            h('span', { style: { fontSize: 12, fontWeight: 600, color: MUTED } }, 'DeepSeek 峰谷时钟'),
            h('button', {
              type: 'button',
              onClick: () => setOpen(false),
              title: '关闭',
              style: {
                border: 'none', background: 'transparent', color: MUTED, cursor: 'pointer',
                fontSize: 14, lineHeight: 1, padding: '2px 4px',
              },
            }, '×')),
          h(StatusLine, { st, size: 8 }),
          h('div', { style: { height: 10 } }),
          h(Countdown, { st }),
          h('div', { style: { height: 12, borderTop: '1px solid ' + LINE, marginTop: 12 } }),
          h(PriceTable, { st, dense: true }),
          h('div', { style: { marginTop: 8, fontSize: 10, color: MUTED, display: 'flex', justifyContent: 'space-between', gap: 8 } },
            h('span', null, '更新于 ' + C.PRICING.updated),
            h('a', {
              href: C.PRICING.source,
              target: '_blank',
              rel: 'noopener',
              style: { color: 'inherit' },
            }, '官方价格页 ↗')))
        : null)
    }

    // ───────────────────── ② 设置页 ─────────────────────

    function SettingsSection() {
      const now = useNow(1000)
      const st = C.statusAt(now)
      const color = st.peak ? PEAK_COLOR : OFF_COLOR

      return h('div', { style: { fontSize: 13, lineHeight: 1.65, maxWidth: 620 } },
        h('h2', { style: { fontSize: 16, margin: '0 0 4px' } }, 'DeepSeek 峰谷时钟'),
        h('p', { style: { margin: '0 0 16px', color: MUTED } },
          '按官方规则实时判断当前是峰还是谷，并倒计时到下一次切换。'),

        h('div', {
          style: {
            border: '1px solid ' + LINE,
            borderRadius: 12,
            padding: '18px 16px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            alignItems: 'center',
            background: darkMixin(),
          },
        },
          h('div', {
            style: {
              width: 46, height: 46, borderRadius: '50%', background: color,
              boxShadow: '0 0 0 6px ' + color + '26, 0 0 24px ' + color + '80',
            },
          }),
          h(StatusLine, { st, size: 8 }),
          h(Countdown, { st, big: true })),

        h('h3', { style: { fontSize: 13, margin: '20px 0 8px' } }, '价格'),
        h('div', { style: { border: '1px solid ' + LINE, borderRadius: 10, padding: '4px 12px 10px' } },
          h(PriceTable, { st })),

        h('h3', { style: { fontSize: 13, margin: '20px 0 8px' } }, '规则'),
        h('ul', { style: { margin: 0, paddingLeft: 18, color: MUTED } },
          h('li', null, '峰时段：北京时间周一至周五（不含法定节假日）9:00–12:00、14:00–18:00。'),
          h('li', null, '其余时段（含周末与法定节假日全天）为谷时段，价格为峰时段的一半。'),
          h('li', null, '调休补班的周末仍按周末计，全天按谷价。')),

        st.missingYears.length
          ? h('p', { style: { margin: '14px 0 0', color: '#d9a300' } },
            '⚠ 缺少 ' + st.missingYears.join('、') + ' 年节假日数据，已按「工作日」估算 —— '
            + '该年的法定假日会被误判为峰时段。可编辑 src/clock-core.js 里的 HOLIDAYS 后重新构建。')
          : null,

        h('p', { style: { margin: '16px 0 0', fontSize: 11, color: MUTED } },
          '数据：DeepSeek 官方价格页，更新于 ' + C.PRICING.updated + '。节假日表来自国务院办公厅安排。'))
    }

    function darkMixin() {
      return isDark() ? 'rgba(127,127,127,.06)' : 'rgba(127,127,127,.04)'
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // ① 侧栏底部：与「检查更新」并排的状态位
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'peak-clock',
          order: 6,
        }, ClockPill))

        // ② 设置页左侧新增一项
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'peak-clock',
          order: 31,
          label: () => 'DeepSeek 峰谷时钟',
        }, SettingsSection))
      },
    }
  },
})
