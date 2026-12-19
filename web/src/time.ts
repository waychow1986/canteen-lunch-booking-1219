// 日期时间显示：浏览器自带的 Intl.DateTimeFormat（组织决策）。日期字符串是北京时间的日历日。
const mdFmt = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const wdFmt = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'UTC' });
const hmFmt = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' });
const ymdFmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Shanghai' });

function utcDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function parts(day: string): { m: number; d: number } {
  const [, m, d] = day.split('-').map(Number);
  return { m, d };
}

/** 12/28 */
export function md(day: string): string {
  return mdFmt.format(utcDate(day));
}

/** 周一 */
export function weekday(day: string): string {
  return wdFmt.format(utcDate(day));
}

/** 12 月 28 日 */
export function monthDay(day: string): string {
  const { m, d } = parts(day);
  return `${m} 月 ${d} 日`;
}

/** 12月28日 周一（无障碍名称用） */
export function compactDay(day: string): string {
  const { m, d } = parts(day);
  return `${m}月${d}日 ${weekday(day)}`;
}

/** 12/28–1/1 */
export function range(start: string, end: string): string {
  return `${md(start)}–${md(end)}`;
}

/** 时刻（带偏移的 ISO）→ 16:40 */
export function hm(iso: string): string {
  return hmFmt.format(new Date(iso));
}

/** 时刻 → 2026-11-20 */
export function ymd(iso: string): string {
  return ymdFmt.format(new Date(iso)).replace(/\//g, '-');
}

/** 2026-12 → 2026 年 12 月 */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${y} 年 ${m} 月`;
}

export function addDays(day: string, n: number): string {
  const d = utcDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 剩余时间：18 分钟 / 2 小时 5 分钟 */
export function remaining(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const r = mins % 60;
  return r ? `${h} 小时 ${r} 分钟` : `${h} 小时`;
}
