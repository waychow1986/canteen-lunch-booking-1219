import type { FastifyInstance } from 'fastify';
import { invalidBody, invalidParam } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { bodyObject, enumValue, requiredArray, requiredDate } from '../lib/body.js';
import { weekDays, weekdayOf } from '../lib/time.js';
import { currentAccount, guard } from '../plugins/session.js';
import { assertNotBeforeThisWeek, orderWeek, orderWeeks, saveOrders, type ChoiceInput } from '../services/orders.js';
import { mondayParam } from './menus.js';

export default async function orderRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;
  const eater = { preHandler: guard(['employee', 'admin']) };

  app.get('/api/orders/weeks', eater, async (req) => {
    parseQuery(req.url, {});
    return orderWeeks(pool, req.now);
  });

  app.get('/api/orders/week', eater, async (req) => {
    const q = parseQuery(req.url, { start: { required: true } });
    const start = mondayParam('start', q.start);
    if (!assertNotBeforeThisWeek(start, req.now)) throw invalidParam('start', 'OUT_OF_RANGE', '只能查看本周及以后的订餐');
    return orderWeek(pool, currentAccount(req).id, start, req.now);
  });

  app.put('/api/orders/week', eater, async (req) => {
    parseQuery(req.url, {});
    const b = bodyObject(req.body);
    const weekStart = requiredDate(b, 'weekStart');
    if (weekdayOf(weekStart) !== 1) throw invalidBody('weekStart', 'OUT_OF_RANGE', 'weekStart 必须是周一');
    const allowed = new Set(weekDays(weekStart));
    const arr = requiredArray(b, 'choices');
    if (arr.length > 5) throw invalidBody('choices', 'OUT_OF_RANGE');
    const seen = new Set<string>();
    const choices: ChoiceInput[] = arr.map((x, i) => {
      const o = bodyObject(x, `choices[${i}]`);
      const date = requiredDate(o, 'date', `choices[${i}].date`);
      if (!allowed.has(date)) throw invalidBody(`choices[${i}].date`, 'OUT_OF_RANGE');
      if (seen.has(date)) throw invalidBody(`choices[${i}].date`, 'DUPLICATE');
      seen.add(date);
      return { date, choice: enumValue(o, 'choice', ['A', 'B', 'NONE'] as const, `choices[${i}].choice`) };
    });
    return saveOrders(pool, currentAccount(req).id, weekStart, choices, req.now);
  });
}
