// 月度次数与列出的人（计划 6.4；决定 HT-0001）。
import type pg from 'pg';
import { compareDepartment, compareLoginId } from '../lib/collate.js';
import { beijingToday, lastCountedDay, monthOf, monthRange } from '../lib/time.js';
import type { Role } from '../lib/types.js';

export interface ExportRow {
  loginId: string;
  name: string;
  department: string | null;
  count: number;
}

interface Candidate { login_id: string; name: string; department: string | null; role: Role; status: 'active' | 'disabled'; cnt: string }

/** 计入次数的日期范围：月初到（月末与“已过截止的最后一天”中较早的一天）。 */
export function countedRange(month: string, now: Date): { first: string; until: string } {
  const { first, last } = monthRange(month);
  const lc = lastCountedDay(now);
  return { first, until: lc < last ? lc : last };
}

/** 列出规则：在用的员工和行政管理员全部列出；当月次数大于 0 的停用账号与食堂管理员也列出（HT-0001）。 */
export function shouldList(c: { role: Role; status: 'active' | 'disabled'; count: number }): boolean {
  if (c.count > 0) return true;
  return c.status === 'active' && (c.role === 'employee' || c.role === 'admin');
}

export function sortRows(rows: ExportRow[]): ExportRow[] {
  return rows.sort((a, b) => compareDepartment(a.department, b.department) || compareLoginId(a.loginId, b.loginId));
}

export async function monthlyRows(pool: pg.Pool, month: string, now: Date): Promise<ExportRow[]> {
  const { first, until } = countedRange(month, now);
  const r = await pool.query<Candidate>(
    `select a.login_id, a.name, a.department, a.role, a.status, coalesce(c.cnt, 0) as cnt
     from accounts a left join (
       select o.account_id, count(*) as cnt from orders o
       join menu_days m on m.day = o.day and m.generation = o.generation
       where m.status = 'published' and o.choice in ('A','B') and o.day >= $1 and o.day <= $2
       group by o.account_id
     ) c on c.account_id = a.id`,
    [first, until],
  );
  return sortRows(
    r.rows
      .map((x) => ({ ...x, count: Number(x.cnt) }))
      .filter(shouldList)
      .map((x) => ({ loginId: x.login_id, name: x.name, department: x.department, count: x.count })),
  );
}

export async function openDays(pool: pg.Pool, month: string, now: Date): Promise<number> {
  const { first, until } = countedRange(month, now);
  const r = await pool.query<{ n: string }>(
    `select count(*) as n from menu_days where status = 'published' and day >= $1 and day <= $2`,
    [first, until],
  );
  return Number(r.rows[0].n);
}

export async function selectableMonths(pool: pg.Pool, now: Date): Promise<{ currentMonth: string; months: string[] }> {
  const currentMonth = monthOf(beijingToday(now));
  const r = await pool.query<{ value: string }>(`select value from settings where key = 'system_started_month'`);
  let startMonth = r.rows[0]?.value ?? currentMonth;
  if (startMonth > currentMonth) startMonth = currentMonth;
  const months: string[] = [];
  let m = currentMonth;
  while (m >= startMonth && months.length < 600) {
    months.push(m);
    const [y, mm] = m.split('-').map(Number);
    m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
  }
  return { currentMonth, months };
}

export function exportFileName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `订餐次数_${y}年${m}月.xlsx`;
}
