// 核心规则自测：node src/clock-core.test.cjs
// 断言全部用「北京时间墙上时间 → epoch」构造，避免受运行环境时区影响。
const assert = require('node:assert/strict');
const C = require('./clock-core.js');

const bj = (y, m, d, hh, mm, ss) => C.epochOfBeijing(y, m, d, hh, mm, ss || 0);

function snap(epoch) {
  const st = C.statusAt(epoch);
  return {
    peak: st.peak,
    kind: st.day.kind,
    next: st.next === null ? null : C.beijingParts(st.next),
    remaining: st.remaining,
    duration: C.formatDuration(st.remaining),
  };
}

const cases = [
  // 工作日午休：空闲，等待 14:00
  {
    name: '2026-10-20 13:15 周二（午休）',
    at: bj(2026, 10, 20, 13, 15),
    expect: { peak: false, kind: 'workday', next: '2026-10-20 14:00', duration: '00:45:00' },
  },
  // 工作日下午高峰
  {
    name: '2026-10-20 14:30 周二（高峰）',
    at: bj(2026, 10, 20, 14, 30),
    expect: { peak: true, next: '2026-10-20 18:00', duration: '03:30:00' },
  },
  // 夜间：下一次是次日 09:00
  {
    name: '2026-10-20 19:00 周二（夜间）',
    at: bj(2026, 10, 20, 19, 0),
    expect: { peak: false, next: '2026-10-21 09:00', duration: '14:00:00' },
  },
  // 周五晚上 → 下周一 09:00，跨 63 小时
  {
    name: '2026-10-23 18:00 周五（周末前）',
    at: bj(2026, 10, 23, 18, 0),
    expect: { peak: false, next: '2026-10-26 09:00', duration: '63:00:00' },
  },
  // 周六上午：全天空闲，不能因为 10 点就判高峰
  {
    name: '2026-10-24 10:00 周六',
    at: bj(2026, 10, 24, 10, 0),
    expect: { peak: false, kind: 'weekend', next: '2026-10-26 09:00', duration: '47:00:00' },
  },
  // 调休补班的周六（若存在）仍按周末 → 空闲。这里用 2026-10-10（周六）验证规则本身。
  {
    name: '2026-10-10 10:00 周六（补班也按周末）',
    at: bj(2026, 10, 10, 10, 0),
    expect: { peak: false, kind: 'weekend', next: '2026-10-12 09:00' },
  },
  // 国庆假期中的工作日：全天空闲，下一次 10-08 09:00
  {
    name: '2026-10-01 10:00 周四（国庆）',
    at: bj(2026, 10, 1, 10, 0),
    expect: { peak: false, kind: 'holiday', next: '2026-10-08 09:00', duration: '167:00:00' },
  },
  // 高峰最后一秒
  {
    name: '2026-10-20 17:59:59 周二',
    at: bj(2026, 10, 20, 17, 59, 59),
    expect: { peak: true, next: '2026-10-20 18:00', duration: '00:00:01' },
  },
  // 高峰第一秒
  {
    name: '2026-10-20 09:00:00 周二',
    at: bj(2026, 10, 20, 9, 0, 0),
    expect: { peak: true, next: '2026-10-20 12:00', duration: '03:00:00' },
  },
  // 2027 数据尚未公布：只能按工作日估算，于是把 1/1（周五）当成工作日。
  // 这是刻意的降级行为 —— 界面上会同时提示「缺少 2027 年节假日数据」。
  {
    name: '2026-12-31 23:00 周四（2027 数据缺失，降级估算）',
    at: bj(2026, 12, 31, 23, 0),
    expect: { peak: false, next: '2027-01-01 09:00' },
  },
];

let failed = 0;
for (const c of cases) {
  const got = snap(c.at);
  assert.equal(got.peak, c.expect.peak, `${c.name}: peak`);
  if (c.expect.kind) assert.equal(got.kind, c.expect.kind, `${c.name}: kind`);
  const nextStr = got.next ? `${got.next.year}-${String(got.next.month).padStart(2, '0')}-${String(got.next.day).padStart(2, '0')} ${got.next.hhmm}` : null;
  assert.equal(nextStr, c.expect.next, `${c.name}: next`);
  if (c.expect.duration) assert.equal(got.duration, c.expect.duration, `${c.name}: duration`);
  console.log(`✓ ${c.name} → ${got.peak ? '高峰' : '空闲'}，下次 ${nextStr}，剩余 ${got.duration}`);
}

// 边界：2026-10-20 13:15 的真实剩余应为 44:59~45:00 之间（构造时刻精确到秒）
const st = C.statusAt(bj(2026, 10, 20, 13, 15));
assert.equal(st.remaining, 45 * 60 * 1000);

// 格式化
assert.equal(C.formatCompact(45 * 60 * 1000), '45:00');
assert.equal(C.formatCompact(3 * 3600 * 1000 + 12 * 60 * 1000), '3时12分');
assert.equal(C.formatCompact(63 * 3600 * 1000), '2天15时');

// 日历完整性提示
const newYear = C.statusAt(bj(2026, 12, 31, 23, 0));
assert.deepEqual(newYear.missingYears, [2027]);
assert.equal(newYear.calendarComplete, false);

const normal = C.statusAt(bj(2026, 10, 20, 13, 15));
assert.equal(normal.calendarComplete, true);

// 补上 2027 元旦数据后，跨年判断应跳过 1/1（周五）与 1/2、1/3 周末，落到 1/4 周一。
const with2027 = C.makeCalendar({
  '2026': C.HOLIDAYS['2026'],
  '2027': { '2027-01-01': '元旦', '2027-01-02': '元旦', '2027-01-03': '元旦' },
});
const st2027 = C.statusAt(bj(2026, 12, 31, 23, 0), with2027);
assert.equal(C.beijingParts(st2027.next).ymd, '2027-01-04');
assert.equal(st2027.calendarComplete, true);
console.log('✓ 补齐 2027 元旦数据后 → 下次 2027-01-04 09:00');

console.log('\n全部通过。');
