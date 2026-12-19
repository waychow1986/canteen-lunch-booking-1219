import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, call, dayMenu, login, makeUser, randomMonday, plusDays, setupEnv, STRONG, uid, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => { env = await setupEnv(); });
afterAll(async () => { await env?.close(); });

describe('新建账号（AC9、AC-112、FR-070、FR-071）', () => {
  it('建员工、食堂管理员，只显示一次临时密码；对方能登录', async () => {
    const e = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: ' 10301 ', name: ' 林佳 ', role: 'employee', department: '研发二部' } });
    expect(e.statusCode).toBe(201);
    expect(e.json().account).toMatchObject({ loginId: '10301', name: '林佳', department: '研发二部', role: 'employee', status: 'active' });
    expect(e.json().temporaryPassword).toMatch(/^[A-Za-z2-9]{10}$/);
    expect(JSON.stringify(e.json().account)).not.toContain('hash');
    const c = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: 'C001', name: '王建国', role: 'canteen', department: '不该保存' } });
    expect(c.json().account.department).toBeNull();
    expect(await login(env, 'C001', c.json().temporaryPassword)).toBeTruthy();
  });

  it('工号重复（含停用、不分大小写）409 并给出已有账号信息', async () => {
    await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: 'Dup1', name: '甲', role: 'employee', department: '一部' } });
    const r = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: 'dup1', name: '乙', role: 'employee', department: '一部' } });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatchObject({ code: 'LOGIN_ID_EXISTS', details: { loginId: 'Dup1', name: '甲', department: '一部' } });
    expect(r.json().error.message).toBe('工号 Dup1 已存在（甲，一部）。');
  });

  it('缺必填项不保存并指出缺哪项；员工、行政缺部门不保存', async () => {
    const r1 = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: '  ', name: 'x', role: 'employee', department: 'd' } });
    expect(r1.json().error).toMatchObject({ code: 'INVALID_BODY', field: 'loginId', reason: 'REQUIRED' });
    const r2 = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: uid(), name: 'x', role: 'admin', department: ' ' } });
    expect(r2.json().error).toMatchObject({ field: 'department', reason: 'REQUIRED' });
  });
});

describe('列表、搜索、部门（FR-072、R5）', () => {
  it('按工号或姓名搜索、按角色部门状态筛选、分页与统计', async () => {
    const dept = '搜索部' + uid();
    await makeUser(env, 'employee', dept, '欧阳搜索');
    await makeUser(env, 'employee', dept, '司马搜索');
    const r = await call(env, 'GET', `/api/accounts?q=${encodeURIComponent('搜索')}&department=${encodeURIComponent(dept)}&role=employee&status=active&pageSize=1&page=2`, { cookie: env.adminCookie });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ total: 2, page: 2, pageSize: 1 });
    expect(r.json().items).toHaveLength(1);
    expect(r.json().stats.total).toBeGreaterThan(2);
    const deps = await call(env, 'GET', '/api/departments', { cookie: env.adminCookie });
    expect(deps.json().departments).toContain(dept);
    const self = await call(env, 'GET', '/api/accounts?q=A001', { cookie: env.adminCookie });
    expect(self.json().items[0]).toMatchObject({ loginId: 'A001', isSelf: true });
  });

  it('查询参数不合要求 400 并指明参数名（组织约定）', async () => {
    const cases: [string, string, string][] = [
      ['role=boss', 'role', 'NOT_ALLOWED_VALUE'],
      ['status=x', 'status', 'NOT_ALLOWED_VALUE'],
      ['page=0', 'page', 'OUT_OF_RANGE'],
      ['page=abc', 'page', 'INVALID_FORMAT'],
      ['page=999', 'page', 'OUT_OF_RANGE'],
      ['pageSize=101', 'pageSize', 'OUT_OF_RANGE'],
      ['q=', 'q', 'EMPTY'],
      [`q=${'x'.repeat(51)}`, 'q', 'OUT_OF_RANGE'],
      ['role=admin&role=employee', 'role', 'DUPLICATE'],
      ['foo=1', 'foo', 'UNKNOWN_PARAMETER'],
    ];
    for (const [qs, param, reason] of cases) {
      const r = await call(env, 'GET', `/api/accounts?${qs}`, { cookie: env.adminCookie });
      expect(r.statusCode, qs).toBe(400);
      expect(r.json().error, qs).toMatchObject({ code: 'INVALID_PARAMETER', param, reason });
    }
  });
});

describe('编辑账号（AC-111、AC-117、A-06）', () => {
  it('改姓名、部门、角色；工号不能改', async () => {
    const u = await makeUser(env);
    const r = await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, body: { name: '新名字', department: '市场部', role: 'admin' } });
    expect(r.statusCode).toBe(200);
    expect(r.json().account).toMatchObject({ name: '新名字', department: '市场部', role: 'admin' });
    const bad = await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, body: { loginId: 'X' } });
    expect(bad.json().error).toMatchObject({ code: 'INVALID_BODY', field: 'loginId', reason: 'NOT_ALLOWED_VALUE' });
  });

  it('行政不能改自己的角色，能改自己的姓名、部门；能改另一个行政的角色', async () => {
    const me = await call(env, 'GET', '/api/me', { cookie: env.adminCookie });
    const id = me.json().id;
    const r = await call(env, 'PATCH', `/api/accounts/${id}`, { cookie: env.adminCookie, body: { role: 'employee' } });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
    const ok = await call(env, 'PATCH', `/api/accounts/${id}`, { cookie: env.adminCookie, body: { name: '何晓兰', department: '行政部', role: 'admin' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().account.role).toBe('admin');
    expect((await call(env, 'GET', '/api/accounts', { cookie: env.adminCookie })).statusCode).toBe(200);
    const other = await makeUser(env, 'admin', '行政部');
    const r2 = await call(env, 'PATCH', `/api/accounts/${other.id}`, { cookie: env.adminCookie, body: { role: 'employee' } });
    expect(r2.json().account.role).toBe('employee');
  });

  it('改成食堂管理员：部门清空、未截止订单取消；改回员工须填部门', async () => {
    const mon = randomMonday();
    const cook = await makeUser(env, 'canteen', null);
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(mon, '08:00'), body: { weekStart: mon, days: [dayMenu(mon, 'a', 'b'), dayMenu(plusDays(mon, 1), 'c', 'd')] } });
    const u = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '08:00'), body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }, { date: plusDays(mon, 1), choice: 'B' }] } });
    const r = await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, now: at(mon, '10:00'), body: { role: 'canteen' } });
    expect(r.json()).toMatchObject({ account: { role: 'canteen', department: null }, cancelledOrderDates: [plusDays(mon, 1)] });
    const back = await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, body: { role: 'employee' } });
    expect(back.json().error).toMatchObject({ field: 'department', reason: 'REQUIRED' });
    const back2 = await call(env, 'PATCH', `/api/accounts/${u.id}`, { cookie: env.adminCookie, body: { role: 'employee', department: '销售部' } });
    expect(back2.json().account).toMatchObject({ role: 'employee', department: '销售部' });
  });
});

describe('停用与重新启用（AC10、AC-110、AC-113、FR-074）', () => {
  it('不能停用自己', async () => {
    const me = (await call(env, 'GET', '/api/me', { cookie: env.adminCookie })).json();
    const r = await call(env, 'POST', `/api/accounts/${me.id}/disable`, { cookie: env.adminCookie });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('CANNOT_DISABLE_SELF');
  });

  it('停用前列出未截止订单；停用后取消这些订单；重新启用后能登录能订，取消的不恢复', async () => {
    const mon = randomMonday();
    const cook = await makeUser(env, 'canteen', null);
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(mon, '08:00'), body: { weekStart: mon, days: [0, 1, 2].map((i) => dayMenu(plusDays(mon, i), 'a' + i, 'b' + i)) } });
    const u = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', {
      cookie: u.cookie, now: at(mon, '08:00'),
      body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }, { date: plusDays(mon, 1), choice: 'B' }, { date: plusDays(mon, 2), choice: 'NONE' }] },
    });
    const now = at(mon, '09:45');
    const pend = await call(env, 'GET', `/api/accounts/${u.id}/pending-orders`, { cookie: env.adminCookie, now });
    expect(pend.json().orders).toEqual([{ date: plusDays(mon, 1), choice: 'B' }]);
    const d = await call(env, 'POST', `/api/accounts/${u.id}/disable`, { cookie: env.adminCookie, now });
    expect(d.json()).toMatchObject({ account: { status: 'disabled', disabledAt: now }, cancelledOrderDates: [plusDays(mon, 1)] });
    expect((await call(env, 'POST', `/api/accounts/${u.id}/disable`, { cookie: env.adminCookie })).json().error.code).toBe('ALREADY_DISABLED');
    const en = await call(env, 'POST', `/api/accounts/${u.id}/enable`, { cookie: env.adminCookie });
    expect(en.json().account).toMatchObject({ status: 'active', disabledAt: null });
    const c = await login(env, u.loginId, STRONG);
    const week = (await call(env, 'GET', `/api/orders/week?start=${mon}`, { cookie: c, now })).json();
    expect(week.days.map((x: { myChoice: string | null }) => x.myChoice).slice(0, 3)).toEqual(['A', 'NONE', 'NONE']);
    const again = await call(env, 'PUT', '/api/orders/week', { cookie: c, now, body: { weekStart: mon, choices: [{ date: plusDays(mon, 1), choice: 'A' }] } });
    expect(again.json().saved).toEqual([plusDays(mon, 1)]);
  });

  it('不存在的账号 404', async () => {
    expect((await call(env, 'POST', '/api/accounts/999999/enable', { cookie: env.adminCookie })).statusCode).toBe(404);
    expect((await call(env, 'POST', '/api/accounts/abc/enable', { cookie: env.adminCookie })).statusCode).toBe(404);
  });
});
