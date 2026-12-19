// 北京时间（固定 UTC+8，中国不实行夏令时）的日期计算，T-07。
const OFFSET_MS = 8 * 3600 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function beijingToday(now: Date): string {
  return new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function deadlineOf(day: string): Date {
  return new Date(`${day}T01:30:00.000Z`);
}

export function isDeadlinePassed(day: string, now: Date): boolean {
  return now.getTime() >= deadlineOf(day).getTime();
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 1 = 周一 … 7 = 周日 */
export function weekdayOf(day: string): number {
  const w = new Date(`${day}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}

export function weekStartOf(day: string): string {
  return addDays(day, 1 - weekdayOf(day));
}

export function weekDays(start: string): string[] {
  return [0, 1, 2, 3, 4].map((i) => addDays(start, i));
}

export function toBeijingIso(d: Date): string {
  return new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 19) + '+08:00';
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function monthRange(month: string): { first: string; last: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { first: `${month}-01`, last };
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** 已过截止、可以计入次数的最后一天（今天未到 9:30 时为昨天）。 */
export function lastCountedDay(now: Date): string {
  const today = beijingToday(now);
  return isDeadlinePassed(today, now) ? today : addDays(today, -1);
}

/** 只接受带时区偏移（Z 或 ±hh:mm）的 ISO 8601 时刻。 */
export function parseOffsetIso(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
