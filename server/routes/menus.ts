import type { FastifyInstance } from 'fastify';
import { invalidBody, invalidParam } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { bodyObject, optionalBoolean, requiredArray, requiredDate, type Obj } from '../lib/body.js';
import { isValidDate, weekDays, weekdayOf } from '../lib/time.js';
import { guard } from '../plugins/session.js';
import { menuWeek, previewChanges, saveWeek, withdrawDay, type MenuInputDay } from '../services/menus.js';

export function mondayParam(name: string, v: string | undefined): string {
  if (v === undefined) throw invalidParam(name, 'MISSING');
  if (!isValidDate(v)) throw invalidParam(name, 'INVALID_FORMAT');
  if (weekdayOf(v) !== 1) throw invalidParam(name, 'OUT_OF_RANGE', `查询参数 ${name} 必须是周一`);
  return v;
}

function dish(o: unknown, path: string): { name: string; spicy: boolean } {
  if (o === undefined || o === null) return { name: '', spicy: false };
  const b = bodyObject(o, path);
  const n = b.name;
  if (n !== undefined && n !== null && typeof n !== 'string') throw invalidBody(`${path}.name`, 'INVALID_FORMAT');
  return { name: typeof n === 'string' ? n.trim() : '', spicy: optionalBoolean(b, 'spicy', `${path}.spicy`) };
}

function parseMenuBody(body: unknown): { weekStart: string; days: MenuInputDay[] } {
  const b = bodyObject(body);
  const weekStart = requiredDate(b, 'weekStart');
  if (weekdayOf(weekStart) !== 1) throw invalidBody('weekStart', 'OUT_OF_RANGE', 'weekStart 必须是周一');
  const allowed = new Set(weekDays(weekStart));
  const arr = requiredArray(b, 'days');
  if (arr.length < 1 || arr.length > 5) throw invalidBody('days', 'OUT_OF_RANGE');
  const seen = new Set<string>();
  const days = arr.map((x, i) => {
    const d = bodyObject(x, `days[${i}]`) as Obj;
    const date = requiredDate(d, 'date', `days[${i}].date`);
    if (!allowed.has(date)) throw invalidBody(`days[${i}].date`, 'OUT_OF_RANGE');
    if (seen.has(date)) throw invalidBody(`days[${i}].date`, 'DUPLICATE');
    seen.add(date);
    return { date, a: dish(d.a, `days[${i}].a`), b: dish(d.b, `days[${i}].b`) };
  });
  return { weekStart, days };
}

export default async function menuRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;
  const canteen = { preHandler: guard(['canteen']) };

  app.get('/api/menus/week', canteen, async (req) => {
    const q = parseQuery(req.url, { start: { required: true } });
    return menuWeek(pool, mondayParam('start', q.start), req.now);
  });

  app.post('/api/menus/week/preview', canteen, async (req) => {
    parseQuery(req.url, {});
    const { days } = parseMenuBody(req.body);
    return previewChanges(pool, days, req.now);
  });

  app.put('/api/menus/week', canteen, async (req) => {
    parseQuery(req.url, {});
    const { weekStart, days } = parseMenuBody(req.body);
    return saveWeek(pool, weekStart, days, req.now);
  });

  app.post<{ Params: { date: string } }>('/api/menus/:date/withdraw', canteen, async (req) => {
    parseQuery(req.url, {});
    const date = req.params.date;
    if (!isValidDate(date)) throw invalidParam('date', 'INVALID_FORMAT');
    if (weekdayOf(date) > 5) throw invalidParam('date', 'OUT_OF_RANGE');
    return withdrawDay(pool, date, req.now);
  });
}
