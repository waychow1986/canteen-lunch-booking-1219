import type { FastifyInstance } from 'fastify';
import { invalidBody, invalidParam, notFound } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { bodyObject, enumValue, optionalString, requiredTrimmed } from '../lib/body.js';
import type { Role } from '../lib/types.js';
import { currentAccount, guard } from '../plugins/session.js';
import {
  accountDto, createAccount, disableAccount, enableAccount, findById, listAccounts, listDepartments, patchAccount,
  pendingOrders, resetPassword,
} from '../services/accounts.js';

const ROLES = ['employee', 'canteen', 'admin'] as const;

function idParam(raw: string): string {
  if (!/^[1-9]\d{0,15}$/.test(raw)) throw notFound();
  return raw;
}

function positiveInt(name: string, v: string | undefined, max?: number): number | undefined {
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) throw invalidParam(name, 'INVALID_FORMAT');
  const n = Number(v);
  if (n < 1 || (max !== undefined && n > max)) throw invalidParam(name, 'OUT_OF_RANGE');
  return n;
}

export default async function accountRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;
  const admin = { preHandler: guard(['admin']) };

  app.get('/api/accounts', admin, async (req) => {
    const q = parseQuery(req.url, {
      q: { required: false }, role: { required: false }, department: { required: false }, status: { required: false },
      page: { required: false }, pageSize: { required: false },
    });
    const text = q.q?.trim();
    if (text !== undefined && text.length > 50) throw invalidParam('q', 'OUT_OF_RANGE');
    if (q.role !== undefined && !(ROLES as readonly string[]).includes(q.role)) throw invalidParam('role', 'NOT_ALLOWED_VALUE');
    if (q.status !== undefined && q.status !== 'active' && q.status !== 'disabled') throw invalidParam('status', 'NOT_ALLOWED_VALUE');
    const pageSize = positiveInt('pageSize', q.pageSize, 100) ?? 20;
    const page = positiveInt('page', q.page) ?? 1;
    const { items, stats } = await listAccounts(pool, {
      q: text, role: q.role as Role | undefined, department: q.department, status: q.status as 'active' | 'disabled' | undefined,
    });
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    if (page > pages) throw invalidParam('page', 'OUT_OF_RANGE');
    const self = currentAccount(req);
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize).map((a) => accountDto(a, self.id)),
      total: items.length, page, pageSize, stats,
    };
  });

  app.get('/api/departments', admin, async (req) => {
    parseQuery(req.url, {});
    return { departments: await listDepartments(pool) };
  });

  app.post('/api/accounts', admin, async (req, reply) => {
    parseQuery(req.url, {});
    const b = bodyObject(req.body);
    const role = enumValue(b, 'role', ROLES);
    const loginId = requiredTrimmed(b, 'loginId', 'loginId', '请填写工号 / 登录名');
    const name = requiredTrimmed(b, 'name', 'name', '请填写姓名');
    let department: string | null = null;
    if (role !== 'canteen') department = requiredTrimmed(b, 'department', 'department', '员工、行政管理员必须填部门');
    const { account, temporaryPassword } = await createAccount(pool, { loginId, name, role, department }, req.now);
    return reply.status(201).send({ account: accountDto(account, currentAccount(req).id), temporaryPassword });
  });

  app.patch<{ Params: { id: string } }>('/api/accounts/:id', admin, async (req) => {
    parseQuery(req.url, {});
    const id = idParam(req.params.id);
    const b = bodyObject(req.body);
    if (b.loginId !== undefined) throw invalidBody('loginId', 'NOT_ALLOWED_VALUE', '工号不能改');
    const patch: { name?: string; department?: string | null; role?: Role } = {};
    if (b.name !== undefined) patch.name = requiredTrimmed(b, 'name', 'name', '请填写姓名');
    if (b.role !== undefined) patch.role = enumValue(b, 'role', ROLES);
    if (b.department !== undefined) {
      const d = optionalString(b, 'department');
      patch.department = d && d.trim() ? d.trim() : null; // 空部门：角色是员工、行政管理员时由服务层拒绝
    }
    const self = currentAccount(req);
    const r = await patchAccount(pool, self, id, patch, req.now);
    return { account: accountDto(r.account, self.id), cancelledOrderDates: r.cancelledOrderDates };
  });

  app.get<{ Params: { id: string } }>('/api/accounts/:id/pending-orders', admin, async (req) => {
    parseQuery(req.url, {});
    const id = idParam(req.params.id);
    await findById(pool, id);
    return { orders: (await pendingOrders(pool, id, req.now)).map((o) => ({ date: o.day, choice: o.choice })) };
  });

  app.post<{ Params: { id: string } }>('/api/accounts/:id/disable', admin, async (req) => {
    parseQuery(req.url, {});
    const self = currentAccount(req);
    const r = await disableAccount(pool, self, idParam(req.params.id), req.now);
    return { account: accountDto(r.account, self.id), cancelledOrderDates: r.cancelledOrderDates };
  });

  app.post<{ Params: { id: string } }>('/api/accounts/:id/enable', admin, async (req) => {
    parseQuery(req.url, {});
    const a = await enableAccount(pool, idParam(req.params.id));
    return { account: accountDto(a, currentAccount(req).id) };
  });

  app.post<{ Params: { id: string } }>('/api/accounts/:id/reset-password', admin, async (req) => {
    parseQuery(req.url, {});
    const r = await resetPassword(pool, idParam(req.params.id));
    return { temporaryPassword: r.temporaryPassword, account: accountDto(r.account, currentAccount(req).id) };
  });
}
