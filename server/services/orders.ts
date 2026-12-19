// 订餐与我的订餐（计划 4.4、6.1、T-12、T-16）。
import type pg from 'pg';
import { unauthenticated, forbidden } from '../lib/errors.js';
import { addDays, beijingToday, toBeijingIso, weekDays, weekStartOf } from '../lib/time.js';
import type { AccountRow, Choice, OrderRow } from '../lib/types.js';
import { withTx } from '../db/pool.js';
import { computeDayView, dishOf } from './dayview.js';
import { loadMenus } from './menus.js';

export async function orderWeeks(pool: pg.Pool, now: Date) {
  const thisWeek = weekStartOf(beijingToday(now));
  const nextWeek = addDays(thisWeek, 7);
  const r = await pool.query<{ day: string }>(
    `select day from menu_days where status = 'published' and day >= $1 order by day`,
    [addDays(nextWeek, 7)],
  );
  const later = [...new Set(r.rows.map((x) => weekStartOf(x.day)))];
  const mk = (s: string, kind: 'this' | 'next' | 'later') => ({ weekStart: s, weekEnd: addDays(s, 4), kind });
  return { weeks: [mk(thisWeek, 'this'), mk(nextWeek, 'next'), ...later.map((s) => mk(s, 'later'))] };
}

export async function orderWeek(db: pg.Pool | pg.PoolClient, accountId: string, start: string, now: Date) {
  const days = weekDays(start);
  const menus = await loadMenus(db, days);
  const r = await db.query<OrderRow>('select * from orders where account_id = $1 and day = any($2::date[])', [accountId, days]);
  const orders = new Map(r.rows.map((o) => [o.day, o]));
  return {
    weekStart: start,
    weekEnd: days[4],
    now: toBeijingIso(now),
    menuReleased: menus.size > 0,
    days: days.map((d) => computeDayView(d, menus.get(d) ?? null, orders.get(d) ?? null, now)),
  };
}

export interface ChoiceInput { date: string; choice: Choice }

export async function saveOrders(pool: pg.Pool, accountId: string, start: string, choices: ChoiceInput[], now: Date) {
  const saved: string[] = [];
  const rejected: { date: string; reason: 'DEADLINE_PASSED' | 'NO_MENU'; currentChoice: Choice | null; currentDishName: string | null }[] = [];
  await withTx(pool, async (c) => {
    const acc = await c.query<AccountRow>('select * from accounts where id = $1 for share', [accountId]);
    const a = acc.rows[0];
    if (!a || a.status !== 'active') throw unauthenticated();
    if (a.role !== 'employee' && a.role !== 'admin') throw forbidden();
    const dates = choices.map((x) => x.date).sort();
    const menus = await loadMenus(c, dates, true);
    const ex = await c.query<OrderRow>('select * from orders where account_id = $1 and day = any($2::date[])', [accountId, dates]);
    const existing = new Map(ex.rows.map((o) => [o.day, o]));
    for (const ch of [...choices].sort((x, y) => (x.date < y.date ? -1 : 1))) {
      const m = menus.get(ch.date) ?? null;
      const view = computeDayView(ch.date, m, existing.get(ch.date) ?? null, now);
      if (view.deadlinePassed) {
        const cur = view.myChoice;
        rejected.push({
          date: ch.date, reason: 'DEADLINE_PASSED', currentChoice: cur,
          currentDishName: cur === 'A' ? view.a!.name : cur === 'B' ? view.b!.name : null,
        });
        continue;
      }
      if (!m || view.menu !== 'open') {
        rejected.push({ date: ch.date, reason: 'NO_MENU', currentChoice: null, currentDishName: null });
        continue;
      }
      const seen = ch.choice === 'NONE' ? null : dishOf(m, ch.choice);
      await c.query(
        `insert into orders (account_id, day, choice, generation, seen_name, seen_spicy, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (account_id, day) do update set choice = $3, generation = $4, seen_name = $5, seen_spicy = $6, updated_at = $7`,
        [accountId, ch.date, ch.choice, m.generation, seen?.name ?? null, seen?.spicy ?? null, now],
      );
      saved.push(ch.date);
    }
  });
  const week = await orderWeek(pool, accountId, start, now);
  const open = week.days.filter((d) => d.menu === 'open');
  const summary = {
    A: open.filter((d) => d.myChoice === 'A').length,
    B: open.filter((d) => d.myChoice === 'B').length,
    NONE: open.filter((d) => d.myChoice === 'NONE').length,
    unselected: open.filter((d) => d.myChoice === null).map((d) => d.date),
  };
  return { saved, rejected, summary, week };
}

export function assertNotBeforeThisWeek(start: string, now: Date): boolean {
  return start >= weekStartOf(beijingToday(now));
}
