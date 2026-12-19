import type { FastifyInstance } from 'fastify';
import { invalidParam } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { compareDepartment } from '../lib/collate.js';
import { addDays, beijingToday, deadlineOf, isDeadlinePassed, isValidDate, toBeijingIso, weekDays, weekStartOf } from '../lib/time.js';
import { guard } from '../plugins/session.js';
import { loadMenus } from '../services/menus.js';

export const NO_DEPARTMENT = '（无部门）';

export default async function countRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;

  app.get('/api/counts', { preHandler: guard(['canteen']) }, async (req) => {
    const q = parseQuery(req.url, { date: { required: true } });
    const date = q.date!;
    if (!isValidDate(date)) throw invalidParam('date', 'INVALID_FORMAT');
    const thisWeek = weekStartOf(beijingToday(req.now));
    const selectable = [...weekDays(thisWeek), ...weekDays(addDays(thisWeek, 7))];
    if (!selectable.includes(date)) throw invalidParam('date', 'OUT_OF_RANGE', '只能查看本周、下周的周一到周五');
    const m = (await loadMenus(pool, [date])).get(date);
    const base = {
      date,
      now: toBeijingIso(req.now),
      deadline: toBeijingIso(deadlineOf(date)),
      deadlinePassed: isDeadlinePassed(date, req.now),
      selectableDates: selectable,
    };
    if (!m || m.status !== 'published') {
      return {
        ...base,
        menu: m?.status === 'withdrawn' ? 'withdrawn' : 'none',
        withdrawnAt: m?.status === 'withdrawn' && m.withdrawn_at ? toBeijingIso(m.withdrawn_at) : null,
        a: null, b: null, total: 0, departments: [],
      };
    }
    const r = await pool.query<{ department: string | null; choice: 'A' | 'B'; n: string }>(
      `select a.department, o.choice, count(*) as n from orders o join accounts a on a.id = o.account_id
       where o.day = $1 and o.generation = $2 and o.choice in ('A','B') group by a.department, o.choice`,
      [date, m.generation],
    );
    const deps = new Map<string, { A: number; B: number }>();
    const active = await pool.query<{ department: string }>(
      `select distinct department from accounts where status = 'active' and role in ('employee','admin') and department is not null`,
    );
    for (const d of active.rows) deps.set(d.department, { A: 0, B: 0 });
    let A = 0, B = 0;
    for (const x of r.rows) {
      const key = x.department ?? NO_DEPARTMENT;
      const c = deps.get(key) ?? { A: 0, B: 0 };
      c[x.choice] += Number(x.n);
      deps.set(key, c);
      if (x.choice === 'A') A += Number(x.n); else B += Number(x.n);
    }
    const departments = [...deps.entries()]
      .sort(([a], [b]) => compareDepartment(a === NO_DEPARTMENT ? null : a, b === NO_DEPARTMENT ? null : b))
      .map(([department, c]) => ({ department, A: c.A, B: c.B, total: c.A + c.B }));
    return {
      ...base,
      menu: 'open',
      withdrawnAt: null,
      a: { name: m.a_name!, spicy: m.a_spicy, count: A },
      b: { name: m.b_name!, spicy: m.b_spicy, count: B },
      total: A + B,
      departments,
    };
  });
}
