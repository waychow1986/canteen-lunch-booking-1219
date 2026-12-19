import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, cookieOf, login, makeUser, setupEnv, STRONG, TEST_TOKEN, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => { env = await setupEnv(); });
afterAll(async () => { await env?.close(); });

describe('登录（AC9、FR-010～FR-013、AC-101）', () => {
  it('预置 A001 已登录；/api/me 返回角色与本周', async () => {
    const r = await call(env, 'GET', '/api/me', { cookie: env.adminCookie, now: '2026-12-26T10:00:00+08:00' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      loginId: 'A001', role: 'admin', mustChangePassword: false, today: '2026-12-26',
      thisWeekStart: '2026-12-21', nextWeekStart: '2026-12-28', now: '2026-12-26T10:00:00+08:00',
    });
  });

  it('员工用工号登录，大小写与前后空格不影响；账号不存在与密码错误同一提示', async () => {
    const u = await makeUser(env);
    expect(await login(env, `  ${u.loginId.toLowerCase()} `, STRONG)).toMatch(/^lunch_session=/);
    const nouser = await call(env, 'POST', '/api/auth/login', { body: { loginId: 'NOPE-x', password: STRONG } });
    const wrong = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: 'Wrong1234' } });
    expect(nouser.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(nouser.json().error).toEqual(wrong.json().error);
    expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');
  });

  it('缺字段 400', async () => {
    const r = await call(env, 'POST', '/api/auth/login', { body: { loginId: 'x' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatchObject({ code: 'INVALID_BODY', field: 'password', reason: 'REQUIRED' });
  });

  it('会话 Cookie：HttpOnly、Secure、SameSite=Lax', async () => {
    const u = await makeUser(env);
    const r = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG } });
    const c = r.cookies.find((x) => x.name === 'lunch_session')!;
    expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    expect(c.maxAge).toBeUndefined();
  });

  it('连续输错 5 次锁定 15 分钟；到期后能登录（AC-101）', async () => {
    const u = await makeUser(env);
    const t0 = '2026-12-24T09:00:00+08:00';
    for (let i = 1; i <= 5; i++) {
      const r = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: 'Bad12345' }, now: t0 });
      expect(r.statusCode).toBe(401);
    }
    const locked = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG }, now: '2026-12-24T09:14:59+08:00' });
    expect(locked.statusCode).toBe(423);
    expect(locked.json().error).toMatchObject({ code: 'ACCOUNT_LOCKED', details: { lockedUntil: '2026-12-24T09:15:00+08:00' } });
    expect(locked.json().error.message).toContain('15 分钟后再试');
    const ok = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG }, now: '2026-12-24T09:15:00+08:00' });
    expect(ok.statusCode).toBe(200);
  });

  it('同时发出多个输错的登录请求，次数照样累加，之后账号处于锁定状态（FR-013、SEC-006）', async () => {
    const u = await makeUser(env);
    const t0 = '2026-12-24T10:00:00+08:00';
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: `Bad1234${i}x` }, now: t0 })),
    );
    for (const r of rs) expect([401, 423]).toContain(r.statusCode);
    const after = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG }, now: '2026-12-24T10:01:00+08:00' });
    expect(after.statusCode).toBe(423);
  });

  it('锁定期间行政重置密码后，用临时密码能立即登录（AC-101）', async () => {
    const u = await makeUser(env);
    for (let i = 0; i < 5; i++) await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: 'Bad12345' } });
    expect((await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG } })).statusCode).toBe(423);
    const reset = await call(env, 'POST', `/api/accounts/${u.id}/reset-password`, { cookie: env.adminCookie });
    expect(reset.statusCode).toBe(200);
    const tmp = reset.json().temporaryPassword;
    const c = await login(env, u.loginId, tmp);
    const me = await call(env, 'GET', '/api/me', { cookie: c });
    expect(me.json().mustChangePassword).toBe(true);
    // 旧密码立即失效（AC12 细化）
    expect((await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG } })).statusCode).toBe(401);
    // 重置后原会话失效
    expect((await call(env, 'GET', '/api/me', { cookie: u.cookie })).statusCode).toBe(401);
  });

  it('停用账号：密码正确提示已停用，错误提示账号或密码不正确（FR-012）', async () => {
    const u = await makeUser(env);
    await call(env, 'POST', `/api/accounts/${u.id}/disable`, { cookie: env.adminCookie });
    const right = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG } });
    expect(right.statusCode).toBe(403);
    expect(right.json().error.code).toBe('ACCOUNT_DISABLED');
    expect(right.json().error.message).toContain('该账号已停用');
    const wrong = await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: 'Bad12345' } });
    expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');
    // 已登录的会话也立即失效（A-04）
    expect((await call(env, 'GET', '/api/me', { cookie: u.cookie })).statusCode).toBe(401);
  });

  it('账号不存在与密码错误耗时相近（T-05）', async () => {
    const u = await makeUser(env);
    const time = async (loginId: string) => {
      const t = performance.now();
      await call(env, 'POST', '/api/auth/login', { body: { loginId, password: 'Bad12345x' } });
      return performance.now() - t;
    };
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < 20; i++) {
      a.push(await time('nobody-' + i));
      b.push(await time(u.loginId));
      // 避免把这个账号锁住
      if (i % 4 === 3) await env.pool.query('update accounts set failed_attempts = 0, locked_until = null where login_id = $1', [u.loginId]);
    }
    const med = (x: number[]) => x.sort((p, q) => p - q)[10];
    const ma = med(a), mb = med(b);
    expect(Math.abs(ma - mb)).toBeLessThan(Math.max(ma, mb) * 0.5);
  });
});

describe('首次登录须先设置新密码（AC-102、FR-014）', () => {
  it('临时密码登录后只能调用 me、改密码、退出', async () => {
    const r = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: 'NEW-1', name: '新人', role: 'employee', department: '财务部' } });
    expect(r.statusCode).toBe(201);
    const c = await login(env, 'NEW-1', r.json().temporaryPassword);
    const blocked = await call(env, 'GET', '/api/orders/weeks', { cookie: c });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const set = await call(env, 'PUT', '/api/me/password', { cookie: c, body: { newPassword: STRONG, confirmPassword: STRONG } });
    expect(set.statusCode).toBe(200);
    expect(set.json().account.mustChangePassword).toBe(false);
    expect((await call(env, 'GET', '/api/orders/weeks', { cookie: c })).statusCode).toBe(200);
  });
});

describe('修改密码（AC12、AC-103）', () => {
  it('不合要求、不一致、当前密码不对都不保存，一次返回全部问题', async () => {
    const u = await makeUser(env);
    for (const bad of ['abc12', 'abcdefgh', '12345678']) {
      const r = await call(env, 'PUT', '/api/me/password', { cookie: u.cookie, body: { currentPassword: STRONG, newPassword: bad, confirmPassword: bad } });
      expect(r.statusCode).toBe(400);
      expect(r.json().error.details).toEqual([{ field: 'newPassword', reason: 'PASSWORD_POLICY' }]);
    }
    const r = await call(env, 'PUT', '/api/me/password', { cookie: u.cookie, body: { currentPassword: 'Nope12345', newPassword: 'Good1234', confirmPassword: 'Good1235' } });
    expect(r.json().error.details).toEqual([
      { field: 'currentPassword', reason: 'CURRENT_PASSWORD_WRONG' },
      { field: 'confirmPassword', reason: 'PASSWORD_MISMATCH' },
    ]);
  });

  it('改后新密码能登录、旧密码不能；其他会话失效、本会话保留', async () => {
    const u = await makeUser(env);
    const other = await login(env, u.loginId, STRONG);
    const r = await call(env, 'PUT', '/api/me/password', { cookie: u.cookie, body: { currentPassword: STRONG, newPassword: 'Newpass99', confirmPassword: 'Newpass99' } });
    expect(r.statusCode).toBe(200);
    expect((await call(env, 'GET', '/api/me', { cookie: u.cookie })).statusCode).toBe(200);
    expect((await call(env, 'GET', '/api/me', { cookie: other })).statusCode).toBe(401);
    expect((await call(env, 'POST', '/api/auth/login', { body: { loginId: u.loginId, password: STRONG } })).statusCode).toBe(401);
    expect(await login(env, u.loginId, 'Newpass99')).toBeTruthy();
  });

  it('退出后会话失效', async () => {
    const u = await makeUser(env);
    const r = await call(env, 'POST', '/api/auth/logout', { cookie: u.cookie });
    expect(r.statusCode).toBe(204);
    expect((await call(env, 'GET', '/api/me', { cookie: u.cookie })).statusCode).toBe(401);
  });
});

describe('测试时钟（7.3）', () => {
  it('令牌不对 403；时刻格式不对 400；正确时 now 取设定值', async () => {
    const bad = await env.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: env.adminCookie, 'x-test-token': 'nope', 'x-test-now': '2030-01-07T09:00:00+08:00' } });
    expect(bad.statusCode).toBe(403);
    expect(bad.json().error.code).toBe('TEST_TOKEN_INVALID');
    const fmt = await env.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: env.adminCookie, 'x-test-token': TEST_TOKEN, 'x-test-now': '2030-01-07 09:00' } });
    expect(fmt.statusCode).toBe(400);
    expect(fmt.json().error).toMatchObject({ code: 'INVALID_PARAMETER', param: 'X-Test-Now' });
    const ok = await call(env, 'GET', '/api/me', { cookie: env.adminCookie, now: '2030-01-07T09:00:00+08:00' });
    expect(ok.json().now).toBe('2030-01-07T09:00:00+08:00');
  });

  it('未登录 401；healthz 200', async () => {
    expect((await call(env, 'GET', '/api/me')).statusCode).toBe(401);
    expect((await call(env, 'GET', '/healthz')).json()).toEqual({ status: 'ok' });
  });

  it('改数据的接口：Origin 不是本站时 403', async () => {
    const r = await env.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://evil.example', host: 'lunch.local' }, payload: { loginId: 'a', password: 'b' } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('FORBIDDEN_ORIGIN');
    const same = await env.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://lunch.local', host: 'lunch.local' }, payload: { loginId: 'a', password: 'b' } });
    expect(same.statusCode).toBe(401);
    void cookieOf;
  });
});
