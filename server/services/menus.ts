// 菜单管理（计划 4.3、6.6）。
import type pg from 'pg';
import { ApiError, conflict } from '../lib/errors.js';
import { deadlineOf, isDeadlinePassed, toBeijingIso, weekDays, weekdayOf } from '../lib/time.js';
import type { MenuRow } from '../lib/types.js';
import { withTx } from '../db/pool.js';

export interface MenuInputDay {
  date: string;
  a: { name: string; spicy: boolean };
  b: { name: string; spicy: boolean };
}

export async function loadMenus(db: pg.Pool | pg.PoolClient, days: string[], lock = false): Promise<Map<string, MenuRow>> {
  const r = await db.query<MenuRow>(
    `select * from menu_days where day = any($1::date[]) order by day ${lock ? 'for update' : ''}`,
    [days],
  );
  return new Map(r.rows.map((m) => [m.day, m]));
}

async function orderedCounts(db: pg.Pool | pg.PoolClient, days: string[]): Promise<Map<string, { A: number; B: number }>> {
  const r = await db.query<{ day: string; choice: 'A' | 'B'; n: string }>(
    `select o.day, o.choice, count(*) as n from orders o join menu_days m on m.day = o.day and m.generation = o.generation
     where o.day = any($1::date[]) and m.status = 'published' and o.choice in ('A','B') group by o.day, o.choice`,
    [days],
  );
  const out = new Map<string, { A: number; B: number }>();
  for (const x of r.rows) {
    const c = out.get(x.day) ?? { A: 0, B: 0 };
    c[x.choice] = Number(x.n);
    out.set(x.day, c);
  }
  return out;
}

export async function menuWeek(db: pg.Pool | pg.PoolClient, start: string, now: Date) {
  const days = weekDays(start);
  const menus = await loadMenus(db, days);
  const counts = await orderedCounts(db, days);
  return {
    weekStart: start,
    weekEnd: days[4],
    now: toBeijingIso(now),
    published: menus.size > 0,
    days: days.map((d) => {
      const m = menus.get(d);
      const status = m ? m.status : 'unpublished';
      return {
        date: d,
        weekday: weekdayOf(d),
        status,
        deadline: toBeijingIso(deadlineOf(d)),
        deadlinePassed: isDeadlinePassed(d, now),
        a: m && m.status === 'published' ? { name: m.a_name!, spicy: m.a_spicy } : null,
        b: m && m.status === 'published' ? { name: m.b_name!, spicy: m.b_spicy } : null,
        orderedCounts: m && m.status === 'published' ? counts.get(d) ?? { A: 0, B: 0 } : null,
        withdrawnAt: m && m.status === 'withdrawn' && m.withdrawn_at ? toBeijingIso(m.withdrawn_at) : null,
        voidedCount: m && m.status === 'withdrawn' ? m.voided_count : null,
      };
    }),
  };
}

/** 整次校验：只填了一个菜名；已放出、未截止的日子两个都清空（须先撤掉）。 */
function validateWhole(input: MenuInputDay[], menus: Map<string, MenuRow>, now: Date): void {
  const incomplete = input
    .filter((d) => Boolean(d.a.name) !== Boolean(d.b.name))
    .map((d) => ({ date: d.date, missing: d.a.name ? 'B' : 'A' }));
  if (incomplete.length) {
    throw new ApiError(400, {
      code: 'MENU_INCOMPLETE',
      message: '要开餐须同时填 A、B 的菜名；不开餐请两个都留空。',
      details: incomplete,
    });
  }
  const needWithdraw = input
    .filter((d) => !d.a.name && !d.b.name && menus.get(d.date)?.status === 'published' && !isDeadlinePassed(d.date, now))
    .map((d) => ({ date: d.date }));
  if (needWithdraw.length) {
    throw new ApiError(400, { code: 'WITHDRAW_REQUIRED', message: '已放出的菜单要先撤掉，才能改成不开餐。', details: needWithdraw });
  }
}

export async function previewChanges(pool: pg.Pool, input: MenuInputDay[], now: Date) {
  const menus = await loadMenus(pool, input.map((d) => d.date));
  validateWhole(input, menus, now);
  const changes = [];
  for (const d of input) {
    const m = menus.get(d.date);
    if (!m || m.status !== 'published' || !d.a.name || isDeadlinePassed(d.date, now)) continue;
    for (const pkg of ['A', 'B'] as const) {
      const nu = pkg === 'A' ? d.a : d.b;
      const oldName = pkg === 'A' ? m.a_name! : m.b_name!;
      const oldSpicy = pkg === 'A' ? m.a_spicy : m.b_spicy;
      if (nu.name === oldName && nu.spicy === oldSpicy) continue;
      const r = await pool.query<{ n: string }>(
        `select count(*) as n from orders where day = $1 and generation = $2 and choice = $3
         and not (seen_name is not distinct from $4 and coalesce(seen_spicy, false) = $5)`,
        [d.date, m.generation, pkg, nu.name, nu.spicy],
      );
      changes.push({ date: d.date, package: pkg, oldName, newName: nu.name, oldSpicy, newSpicy: nu.spicy, affectedCount: Number(r.rows[0].n) });
    }
  }
  return { changes };
}

export async function saveWeek(pool: pg.Pool, start: string, input: MenuInputDay[], now: Date) {
  const saved: string[] = [];
  const rejected: { date: string; reason: 'DEADLINE_PASSED' }[] = [];
  await withTx(pool, async (c) => {
    const menus = await loadMenus(c, input.map((d) => d.date), true);
    validateWhole(input, menus, now);
    for (const d of [...input].sort((x, y) => (x.date < y.date ? -1 : 1))) {
      if (isDeadlinePassed(d.date, now)) {
        rejected.push({ date: d.date, reason: 'DEADLINE_PASSED' });
        continue;
      }
      const m = menus.get(d.date);
      const open = Boolean(d.a.name);
      if (open) {
        if (!m) {
          await c.query(
            `insert into menu_days (day, status, a_name, b_name, a_spicy, b_spicy, generation, published_at, updated_at)
             values ($1, 'published', $2, $3, $4, $5, 1, $6, $6)
             on conflict (day) do update set status = 'published', a_name = $2, b_name = $3, a_spicy = $4, b_spicy = $5, published_at = $6, updated_at = $6`,
            [d.date, d.a.name, d.b.name, d.a.spicy, d.b.spicy, now],
          );
        } else if (m.status === 'published') {
          if (m.a_name !== d.a.name || m.b_name !== d.b.name || m.a_spicy !== d.a.spicy || m.b_spicy !== d.b.spicy) {
            await c.query(
              `update menu_days set a_name = $2, b_name = $3, a_spicy = $4, b_spicy = $5, updated_at = $6 where day = $1`,
              [d.date, d.a.name, d.b.name, d.a.spicy, d.b.spicy, now],
            );
          }
        } else {
          // 不开餐 → 开餐，或撤掉后重新放出（generation + 1，原订单不恢复，FR-026）
          const gen = m.status === 'withdrawn' ? m.generation + 1 : m.generation;
          await c.query(
            `update menu_days set status = 'published', a_name = $2, b_name = $3, a_spicy = $4, b_spicy = $5,
             generation = $6, published_at = $7, updated_at = $7, withdrawn_at = null, voided_count = 0 where day = $1`,
            [d.date, d.a.name, d.b.name, d.a.spicy, d.b.spicy, gen, now],
          );
        }
      } else if (!m) {
        await c.query(
          `insert into menu_days (day, status, updated_at) values ($1, 'closed', $2) on conflict (day) do nothing`,
          [d.date, now],
        );
      }
      // 两个都空且原来是不开餐或已撤掉：不变
      saved.push(d.date);
    }
  });
  return { saved, rejected, week: await menuWeek(pool, start, now) };
}

export async function withdrawDay(pool: pg.Pool, date: string, now: Date) {
  return withTx(pool, async (c) => {
    const m = (await loadMenus(c, [date], true)).get(date);
    if (isDeadlinePassed(date, now)) {
      throw conflict('DEADLINE_PASSED', `${monthDay(date)}已过截止时间 9:30，当天菜单不能再修改或撤销。`);
    }
    if (!m || m.status !== 'published') throw conflict('NOT_PUBLISHED', '这天没有已放出的菜单。');
    const r = await c.query<{ n: string }>(
      `select count(*) as n from orders where day = $1 and generation = $2 and choice in ('A','B')`,
      [date, m.generation],
    );
    const voided = Number(r.rows[0].n);
    await c.query(
      `update menu_days set status = 'withdrawn', a_name = null, b_name = null, a_spicy = false, b_spicy = false,
       withdrawn_at = $2, updated_at = $2, voided_count = $3 where day = $1`,
      [date, now, voided],
    );
    return { date, withdrawnAt: toBeijingIso(now), voidedCount: voided };
  });
}

export function monthDay(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${m} 月 ${d} 日`;
}
