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

    /*!
 * DeepSeek 峰谷时钟 · 核心规则（零依赖，浏览器与 Node 都能用）
 *
 * 规则来源：DeepSeek 官方价格页
 *   https://api-docs.deepseek.com/zh-cn/quick_start/pricing
 *
 * 官方原文：「空闲时段价格为高峰时段价格的一半。北京时间周一至周五（不含中国
 * 法定节假日）9:00 - 12:00、14:00 - 18:00 为高峰时段；其余时段，包括周末及
 * 中国法定节假日全天均为空闲时段。」
 *
 * 三处容易写错的地方：
 *   1. 高峰只在工作日 —— 周末与法定节假日全天都是空闲价，不能只看钟点。
 *   2. 调休补班的周六周日虽然「要上班」，但仍是周末 → 全天按空闲价。
 *   3. 北京时间恒为 UTC+8（1991 年后无夏令时），可以直接做算术，不受运行环境时区影响。
 *
 * 节假日数据在 HOLIDAYS 里，来源：国务院办公厅节假日安排通知
 * （经 https://github.com/NateScarlet/holiday-cn 整理，只收「放假日」）。
 * 新一年的安排通常在上一年的 11 月前后公布；缺数据的年份会让判断退化为
 * 「仅按工作日」估算，界面上会给出提示。
 */
;(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DSClockCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SECOND = 1000;
  var MINUTE = 60 * SECOND;
  var HOUR = 60 * MINUTE;
  var DAY = 24 * HOUR;

  var BEIJING_OFFSET = 8 * HOUR;

  /** 高峰区间 [开始小时, 结束小时)，北京时间。 */
  var PEAK_WINDOWS = [[9, 12], [14, 18]];

  /** 中国法定节假日（只收放假日；周末优先于本表）。 */
  var HOLIDAYS = {
    '2025': {
      '2025-01-01': '元旦',
      '2025-01-28': '春节', '2025-01-29': '春节', '2025-01-30': '春节',
      '2025-01-31': '春节', '2025-02-01': '春节', '2025-02-02': '春节',
      '2025-02-03': '春节', '2025-02-04': '春节',
      '2025-04-04': '清明节', '2025-04-05': '清明节', '2025-04-06': '清明节',
      '2025-05-01': '劳动节', '2025-05-02': '劳动节', '2025-05-03': '劳动节',
      '2025-05-04': '劳动节', '2025-05-05': '劳动节',
      '2025-05-31': '端午节', '2025-06-01': '端午节', '2025-06-02': '端午节',
      '2025-10-01': '国庆节、中秋节', '2025-10-02': '国庆节、中秋节',
      '2025-10-03': '国庆节、中秋节', '2025-10-04': '国庆节、中秋节',
      '2025-10-05': '国庆节、中秋节', '2025-10-06': '国庆节、中秋节',
      '2025-10-07': '国庆节、中秋节', '2025-10-08': '国庆节、中秋节'
    },
    '2026': {
      '2026-01-01': '元旦', '2026-01-02': '元旦', '2026-01-03': '元旦',
      '2026-02-15': '春节', '2026-02-16': '春节', '2026-02-17': '春节',
      '2026-02-18': '春节', '2026-02-19': '春节', '2026-02-20': '春节',
      '2026-02-21': '春节', '2026-02-22': '春节', '2026-02-23': '春节',
      '2026-04-04': '清明节', '2026-04-05': '清明节', '2026-04-06': '清明节',
      '2026-05-01': '劳动节', '2026-05-02': '劳动节', '2026-05-03': '劳动节',
      '2026-05-04': '劳动节', '2026-05-05': '劳动节',
      '2026-06-19': '端午节', '2026-06-20': '端午节', '2026-06-21': '端午节',
      '2026-09-25': '中秋节', '2026-09-26': '中秋节', '2026-09-27': '中秋节',
      '2026-10-01': '国庆节', '2026-10-02': '国庆节', '2026-10-03': '国庆节',
      '2026-10-04': '国庆节', '2026-10-05': '国庆节', '2026-10-06': '国庆节',
      '2026-10-07': '国庆节'
    },
    // 2027 年安排尚未公布：留空占位，界面会提示「按工作日估算」。
    '2027': {}
  };

  /** 价格（元 / 百万 tokens），抓取自官方价格页 2026-10-20。 */
  var PRICING = {
    updated: '2026-10-20',
    source: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing',
    unit: '元 / 百万 tokens',
    models: [
      {
        id: 'flash',
        name: 'deepseek-flash',
        version: 'DeepSeek-V4.1-Flash-1017',
        cacheHit: { off: '0.02', peak: '0.04' },
        cacheMiss: { off: '1', peak: '2' },
        output: { off: '4', peak: '8' }
      },
      {
        id: 'pro',
        name: 'deepseek-v4-pro',
        version: 'DeepSeek-V4-Pro-0813',
        cacheHit: { off: '0.15', peak: '0.30' },
        cacheMiss: { off: '4.5', peak: '9.0' },
        output: { off: '13.5', peak: '27.0' }
      }
    ]
  };

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function makeCalendar(data) {
    var names = Object.create(null);
    var years = [];
    var src = data || {};
    Object.keys(src).forEach(function (year) {
      var map = src[year] || {};
      var dates = Object.keys(map);
      if (dates.length) years.push(Number(year));
      dates.forEach(function (date) { names[date] = map[date]; });
    });
    return {
      years: years,
      hasYear: function (year) { return years.indexOf(Number(year)) !== -1; },
      isHoliday: function (ymd) { return Object.prototype.hasOwnProperty.call(names, ymd); },
      holidayName: function (ymd) { return names[ymd] || null; }
    };
  }

  var CALENDAR = makeCalendar(HOLIDAYS);

  function dateOfDayIndex(index) {
    var d = new Date(index * DAY);
    var year = d.getUTCFullYear();
    var month = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return {
      index: index,
      year: year,
      month: month,
      day: day,
      weekday: d.getUTCDay(),
      ymd: year + '-' + pad2(month) + '-' + pad2(day)
    };
  }

  function dayIndexOf(epoch) {
    return Math.floor((epoch + BEIJING_OFFSET) / DAY);
  }

  function startOfDayIndex(index) {
    return index * DAY - BEIJING_OFFSET;
  }

  function epochOfBeijing(year, month, day, hour, minute, second) {
    return Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0) - BEIJING_OFFSET;
  }

  function beijingParts(epoch) {
    var index = dayIndexOf(epoch);
    var date = dateOfDayIndex(index);
    var sinceMidnight = epoch - startOfDayIndex(index);
    date.sinceMidnight = sinceMidnight;
    date.hour = Math.floor(sinceMidnight / HOUR);
    date.minute = Math.floor(sinceMidnight / MINUTE) % 60;
    date.second = Math.floor(sinceMidnight / SECOND) % 60;
    date.hhmm = pad2(date.hour) + ':' + pad2(date.minute);
    date.hhmmss = date.hhmm + ':' + pad2(date.second);
    return date;
  }

  /** workday / weekend / holiday —— 周末优先，调休补班也算周末。 */
  function dayInfoOf(index, calendar) {
    var date = dateOfDayIndex(index);
    var cal = calendar || CALENDAR;
    if (date.weekday === 0 || date.weekday === 6) {
      date.kind = 'weekend';
    } else if (cal.isHoliday(date.ymd)) {
      date.kind = 'holiday';
      date.holiday = cal.holidayName(date.ymd);
    } else {
      date.kind = 'workday';
    }
    return date;
  }

  function phaseAt(epoch, calendar) {
    var index = dayIndexOf(epoch);
    var date = dayInfoOf(index, calendar);
    date.sinceMidnight = epoch - startOfDayIndex(index);
    date.hour = Math.floor(date.sinceMidnight / HOUR);
    var win = null;
    if (date.kind === 'workday') {
      for (var i = 0; i < PEAK_WINDOWS.length; i++) {
        var w = PEAK_WINDOWS[i];
        if (date.sinceMidnight >= w[0] * HOUR && date.sinceMidnight < w[1] * HOUR) {
          win = w;
          break;
        }
      }
    }
    return { peak: !!win, window: win, day: date, hour: date.hour };
  }

  /** 严格晚于 epoch 的下一个高峰开始时刻。 */
  function nextPeakStart(epoch, calendar) {
    var first = dayIndexOf(epoch);
    for (var i = 0; i <= 400; i++) {
      var index = first + i;
      if (dayInfoOf(index, calendar).kind !== 'workday') continue;
      var base = startOfDayIndex(index);
      for (var j = 0; j < PEAK_WINDOWS.length; j++) {
        var start = base + PEAK_WINDOWS[j][0] * HOUR;
        if (start > epoch) return start;
      }
    }
    return null;
  }

  /** 下一次价格切换的时刻。 */
  function nextTransition(epoch, calendar) {
    var phase = phaseAt(epoch, calendar);
    if (phase.peak) {
      return startOfDayIndex(phase.day.index) + phase.window[1] * HOUR;
    }
    return nextPeakStart(epoch, calendar);
  }

  function statusAt(epoch, calendar) {
    var cal = calendar || CALENDAR;
    var phase = phaseAt(epoch, cal);
    var next = nextTransition(epoch, cal);
    var nextDay = next === null ? null : dateOfDayIndex(dayIndexOf(next));
    var missing = [];
    if (!cal.hasYear(phase.day.year)) missing.push(phase.day.year);
    if (nextDay && !cal.hasYear(nextDay.year) && missing.indexOf(nextDay.year) === -1) {
      missing.push(nextDay.year);
    }
    return {
      now: epoch,
      peak: phase.peak,
      window: phase.window,
      hour: phase.hour,
      day: phase.day,
      beijing: beijingParts(epoch),
      next: next,
      nextIsPeak: !phase.peak,
      nextDay: nextDay,
      remaining: next === null ? 0 : Math.max(0, next - epoch),
      calendarComplete: missing.length === 0,
      missingYears: missing
    };
  }

  /** 00:44:12 —— 超过 24 小时继续累加小时（周五 18:00 → 周一 09:00 是 63:00:00）。 */
  function formatDuration(ms) {
    var total = Math.max(0, Math.round(ms / SECOND));
    return pad2(Math.floor(total / 3600)) + ':' +
      pad2(Math.floor(total / 60) % 60) + ':' + pad2(total % 60);
  }

  /** 侧栏用的短文本：1天3时 / 3时12分 / 12:45 */
  function formatCompact(ms) {
    var total = Math.max(0, Math.floor(ms / SECOND));
    var days = Math.floor(total / 86400);
    if (days > 0) return days + '天' + Math.floor((total % 86400) / 3600) + '时';
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    if (hours > 0) return hours + '时' + pad2(minutes) + '分';
    return pad2(minutes) + ':' + pad2(total % 60);
  }

  /** 中文原因说明（峰时段返回空串）。 */
  function reasonText(st) {
    if (st.day.kind === 'weekend') return '周末 · 全天按谷价';
    if (st.day.kind === 'holiday') {
      return '法定节假日 · 全天按谷价' + (st.day.holiday ? '（' + st.day.holiday + '）' : '');
    }
    if (st.peak) return '';
    if (st.hour < PEAK_WINDOWS[0][0]) return '等待 09:00 进入峰时段';
    if (st.hour >= PEAK_WINDOWS[0][1] && st.hour < PEAK_WINDOWS[1][0]) return '午间空档 12:00 – 14:00';
    return '夜间时段 18:00 – 次日 09:00';
  }

  return {
    SECOND: SECOND,
    MINUTE: MINUTE,
    HOUR: HOUR,
    DAY: DAY,
    BEIJING_OFFSET: BEIJING_OFFSET,
    PEAK_WINDOWS: PEAK_WINDOWS,
    HOLIDAYS: HOLIDAYS,
    PRICING: PRICING,
    makeCalendar: makeCalendar,
    dateOfDayIndex: dateOfDayIndex,
    dayIndexOf: dayIndexOf,
    startOfDayIndex: startOfDayIndex,
    epochOfBeijing: epochOfBeijing,
    beijingParts: beijingParts,
    dayInfoOf: dayInfoOf,
    phaseAt: phaseAt,
    nextPeakStart: nextPeakStart,
    nextTransition: nextTransition,
    statusAt: statusAt,
    formatDuration: formatDuration,
    formatCompact: formatCompact,
    reasonText: reasonText
  };
});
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
