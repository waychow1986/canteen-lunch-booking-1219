import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, call, dayMenu, makeUser, randomMonday, setupEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let cookies: Record<'employee' | 'canteen' | 'admin', string>;
let otherId: number;
beforeAll(async () => {
  env = await setupEnv();
  const e = await makeUser(env);
  const c = await makeUser(env, 'canteen', null);
  otherId = (await makeUser(env)).id;
  cookies = { employee: e.cookie, canteen: c.cookie, admin: env.adminCookie };
});
afterAll(async () => { await env?.close(); });

type R = 'employee' | 'canteen' | 'admin';
const mon = '2032-03-01';
const ENDPOINTS: { method: string; url: string; body?: unknown; allowed: R[] }[] = [
  { method: 'GET', url: '/api/orders/weeks', allowed: ['employee', 'admin'] },
  { method: 'GET', url: `/api/orders/week?start=${mon}`, allowed: ['employee', 'admin'] },
  { method: 'PUT', url: '/api/orders/week', body: { weekStart: mon, choices: [] }, allowed: ['employee', 'admin'] },
  { method: 'GET', url: `/api/menus/week?start=${mon}`, allowed: ['canteen'] },
  { method: 'POST', url: '/api/menus/week/preview', body: { weekStart: mon, days: [dayMenu(mon, 'a', 'b')] }, allowed: ['canteen'] },
  { method: 'PUT', url: '/api/menus/week', body: { weekStart: mon, days: [dayMenu(mon, '', '')] }, allowed: ['canteen'] },
  { method: 'POST', url: `/api/menus/2032-03-02/withdraw`, allowed: ['canteen'] },
  { method: 'GET', url: '/api/counts?date=2032-03-01', allowed: ['canteen'] },
  { method: 'GET', url: '/api/exports/months', allowed: ['canteen', 'admin'] },
  { method: 'GET', url: '/api/exports/monthly/summary?month=2032-02', allowed: ['canteen', 'admin'] },
  { method: 'GET', url: '/api/exports/monthly?month=2032-02', allowed: ['canteen', 'admin'] },
  { method: 'GET', url: '/api/accounts', allowed: ['admin'] },
  { method: 'GET', url: '/api/departments', allowed: ['admin'] },
  { method: 'POST', url: '/api/accounts', body: { loginId: 'PERM-X', name: 'x', role: 'employee', department: 'd' }, allowed: ['admin'] },
  { method: 'PATCH', url: '/api/accounts/OTHER', body: { name: '改名' }, allowed: ['admin'] },
  { method: 'GET', url: '/api/accounts/OTHER/pending-orders', allowed: ['admin'] },
  { method: 'POST', url: '/api/accounts/OTHER/reset-password', allowed: ['admin'] },
  { method: 'POST', url: '/api/accounts/OTHER/disable', allowed: ['admin'] },
  { method: 'POST', url: '/api/accounts/OTHER/enable', allowed: ['admin'] },
  { method: 'GET', url: '/api/imports/template', allowed: ['admin'] },
];

describe('权限矩阵（AC13、AC16、FR-003、SEC-002）', () => {
  for (const ep of ENDPOINTS) {
    for (const role of ['employee', 'canteen', 'admin'] as R[]) {
      const expectAllowed = ep.allowed.includes(role);
      it(`${role} ${ep.method} ${ep.url} → ${expectAllowed ? '允许' : '403'}`, async () => {
        const url = ep.url.replace('OTHER', String(otherId));
        const r = await call(env, ep.method, url, { cookie: cookies[role], body: ep.body, now: '2032-03-01T07:00:00+08:00' });
        if (expectAllowed) expect(r.statusCode, r.body).not.toBe(403);
        else {
          expect(r.statusCode).toBe(403);
          expect(r.json()).toEqual({ error: { code: 'FORBIDDEN', message: '你没有权限打开这个页面' } });
        }
      });
    }
    it(`未登录 ${ep.method} ${ep.url} → 401`, async () => {
      const r = await call(env, ep.method, ep.url.replace('OTHER', String(otherId)), { body: ep.body });
      expect(r.statusCode).toBe(401);
    });
  }

  it('员工只能看到、改动本人的订单（AC-115）', async () => {
    const m = randomMonday();
    const cook = await makeUser(env, 'canteen', null);
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(m, '06:00'), body: { weekStart: m, days: [dayMenu(m, 'a', 'b')] } });
    const x = await makeUser(env), y = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', { cookie: y.cookie, now: at(m, '07:00'), body: { weekStart: m, choices: [{ date: m, choice: 'B' }] } });
    const xv = (await call(env, 'GET', `/api/orders/week?start=${m}&accountId=${y.id}`, { cookie: x.cookie, now: at(m, '07:00') }));
    expect(xv.statusCode).toBe(400);
    expect(xv.json().error).toMatchObject({ param: 'accountId', reason: 'UNKNOWN_PARAMETER' });
    const xw = await call(env, 'PUT', '/api/orders/week', { cookie: x.cookie, now: at(m, '07:00'), body: { weekStart: m, accountId: y.id, choices: [{ date: m, choice: 'A' }] } });
    expect(xw.statusCode).toBe(200);
    const yv = (await call(env, 'GET', `/api/orders/week?start=${m}`, { cookie: y.cookie, now: at(m, '07:01') })).json();
    expect(yv.days[0].myChoice).toBe('B');
    const xv2 = (await call(env, 'GET', `/api/orders/week?start=${m}`, { cookie: x.cookie, now: at(m, '07:01') })).json();
    expect(xv2.days[0].myChoice).toBe('A');
  });

  it('改成食堂管理员后，原会话不能再订餐（当次生效）', async () => {
    const u = await makeUser(env);
    await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, body: { role: 'canteen' } });
    expect((await call(env, 'GET', '/api/orders/weeks', { cookie: u.cookie })).statusCode).toBe(403);
  });
});

// 计划 4.1：未识别的查询参数名，本服务所有接口一律 400 INVALID_PARAMETER（reason = UNKNOWN_PARAMETER），不静默忽略（ai-review）
describe('所有接口拒绝未识别的查询参数（计划 4.1、组织约定）', () => {
  const EXTRA: { method: string; url: string; body?: unknown; allowed: (R | 'none')[] }[] = [
    { method: 'POST', url: '/api/auth/login', body: { loginId: 'A001', password: 'x' }, allowed: ['none'] },
    { method: 'POST', url: '/api/auth/logout', allowed: ['admin'] },
    { method: 'GET', url: '/api/me', allowed: ['admin'] },
    { method: 'PUT', url: '/api/me/password', body: {}, allowed: ['admin'] },
    { method: 'POST', url: '/api/imports', body: {}, allowed: ['admin'] },
  ];
  for (const ep of [...ENDPOINTS, ...EXTRA]) {
    it(`${ep.method} ${ep.url} 带未识别参数 → 400 并指明参数名`, async () => {
      const role = ep.allowed[0];
      const base = ep.url.replace('OTHER', String(otherId));
      const url = base + (base.includes('?') ? '&' : '?') + 'zz=1';
      const r = await call(env, ep.method, url, { cookie: role === 'none' ? undefined : cookies[role], body: ep.body, now: '2032-03-01T07:00:00+08:00' });
      expect(r.statusCode, r.body).toBe(400);
      expect(r.json().error).toMatchObject({ code: 'INVALID_PARAMETER', param: 'zz', reason: 'UNKNOWN_PARAMETER' });
      expect(r.body).not.toContain('=1');
    });
  }

  it('PUT /api/orders/week?accountId=… 400，订单不保存', async () => {
    const m = randomMonday();
    const cook = await makeUser(env, 'canteen', null);
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(m, '06:00'), body: { weekStart: m, days: [dayMenu(m, 'a', 'b')] } });
    const x = await makeUser(env);
    const w = await call(env, 'PUT', `/api/orders/week?accountId=${otherId}`, { cookie: x.cookie, now: at(m, '07:00'), body: { weekStart: m, choices: [{ date: m, choice: 'A' }] } });
    expect(w.statusCode).toBe(400);
    expect(w.json().error).toMatchObject({ param: 'accountId', reason: 'UNKNOWN_PARAMETER' });
    const v = (await call(env, 'GET', `/api/orders/week?start=${m}`, { cookie: x.cookie, now: at(m, '07:01') })).json();
    expect(v.days[0].myChoice).not.toBe('A');
  });
});
