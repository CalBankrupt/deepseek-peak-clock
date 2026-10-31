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
