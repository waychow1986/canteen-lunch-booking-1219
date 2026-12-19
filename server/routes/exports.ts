import type { FastifyInstance, FastifyRequest } from 'fastify';
import { invalidParam } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { beijingToday, isValidMonth, monthOf, monthRange } from '../lib/time.js';
import { buildExportWorkbook } from '../lib/xlsx.js';
import { guard } from '../plugins/session.js';
import { countedRange, exportFileName, monthlyRows, openDays, selectableMonths } from '../services/exports.js';

export default async function exportRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;
  const opts = { preHandler: guard(['canteen', 'admin']) };

  async function monthParam(req: FastifyRequest): Promise<string> {
    const q = parseQuery(req.url, { month: { required: true } });
    const month = q.month!;
    if (!isValidMonth(month)) throw invalidParam('month', 'INVALID_FORMAT', '月份格式不对');
    const { months } = await selectableMonths(pool, req.now);
    if (!months.includes(month)) throw invalidParam('month', 'OUT_OF_RANGE', '只能选择系统开始使用的月份到本月之间的月份');
    return month;
  }

  app.get('/api/exports/months', opts, async (req) => {
    parseQuery(req.url, {});
    return selectableMonths(pool, req.now);
  });

  app.get('/api/exports/monthly/summary', opts, async (req) => {
    const month = await monthParam(req);
    const isCurrentMonth = month === monthOf(beijingToday(req.now));
    const { until } = countedRange(month, req.now);
    const rows = await monthlyRows(pool, month, req.now);
    return {
      month,
      isCurrentMonth,
      countedUntil: isCurrentMonth ? beijingToday(req.now) : monthRange(month).last,
      countedThrough: until,
      openDays: await openDays(pool, month, req.now),
      accountCount: rows.length,
      fileName: exportFileName(month),
    };
  });

  app.get('/api/exports/monthly', opts, async (req, reply) => {
    const month = await monthParam(req);
    const buf = await buildExportWorkbook(await monthlyRows(pool, month, req.now));
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(exportFileName(month))}`)
      .header('cache-control', 'no-store')
      .send(buf);
  });
}
