// AC-116：日志不含口令、临时密码、初始密码清单与名单、导出内容（T-09）。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { call, login, setupEnv, STRONG, uid, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  // 只在测试代码里加两个会出错的路由（产品代码没有）
  env = await setupEnv((app) => {
    app.get('/test-only/e1', async () => {
      throw new Error('E9001 张三 boom');
    });
    app.get('/test-only/pg', async () => {
      const e = Object.assign(new Error('duplicate key value violates unique constraint'), {
        code: '23505', detail: 'Key (login_key)=(e9001) already exists.', where: 'x', parameters: ['E9001'],
      });
      throw e;
    });
  });
});
afterAll(async () => { await env?.close(); });

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('名单');
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('日志内容（AC-116）', () => {
  it('未预期的错误：只记类型、错误码与调用帧，不记消息与 detail', async () => {
    const start = env.logs.length;
    const a = await call(env, 'GET', '/test-only/e1');
    const b = await call(env, 'GET', '/test-only/pg');
    for (const r of [a, b]) {
      expect(r.statusCode).toBe(500);
      expect(r.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: '系统出错了，请稍后再试' } });
    }
    const lines = env.logs.slice(start).map((l) => JSON.parse(l));
    const errs = lines.filter((l) => l.level === 'error');
    expect(errs).toHaveLength(2);
    for (const e of errs) {
      expect(e.msg).toBe('unexpected error');
      expect(e.err.type).toBe('Error');
      expect(e.err.stack).toMatch(/^ {4}at /);
      expect(e.err.message).toBeUndefined();
      expect(e.err.detail).toBeUndefined();
    }
    expect(errs[1].err.code).toBe('23505');
    const text = env.logs.slice(start).join('');
    for (const s of ['E9001', 'e9001', '张三', 'boom', 'duplicate key']) expect(text).not.toContain(s);
  });

  it('各类操作之后，日志里没有口令、工号、姓名、部门与查询内容', async () => {
    const start = env.logs.length;
    const secrets: string[] = [STRONG];
    const loginId = uid('LOGX');
    const name = '欧阳日志';
    const dept = '日志专用部' + uid();
    const created = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId, name, role: 'employee', department: dept } });
    const tmp = created.json().temporaryPassword;
    secrets.push(tmp, loginId, name, dept);
    // 登录：账号不存在、密码错误、成功
    await call(env, 'POST', '/api/auth/login', { body: { loginId: 'NOBODY' + loginId, password: 'Wrongpass1' } });
    await call(env, 'POST', '/api/auth/login', { body: { loginId, password: 'Wrongpass2' } });
    const c = await login(env, loginId, tmp);
    await call(env, 'PUT', '/api/me/password', { cookie: c, body: { newPassword: 'Logpass77x', confirmPassword: 'Logpass77x' } });
    secrets.push('Logpass77x', 'Wrongpass1', 'Wrongpass2');
    // 工号重复 409（4xx 日志）
    const dup = await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId, name: '别人', role: 'employee', department: dept } });
    expect(dup.statusCode).toBe(409);
    // 重置密码
    const reset = await call(env, 'POST', `/api/accounts/${created.json().account.id}/reset-password`, { cookie: env.adminCookie });
    secrets.push(reset.json().temporaryPassword);
    // 搜索与筛选（中文查询内容）
    await call(env, 'GET', `/api/accounts?q=${encodeURIComponent(name)}`, { cookie: env.adminCookie });
    await call(env, 'GET', `/api/accounts?department=${encodeURIComponent(dept)}`, { cookie: env.adminCookie });
    // 名单导入与初始密码清单
    const impId = uid('IMPX');
    const impName = '诸葛导入';
    const file = await xlsx([['工号', '姓名', '部门'], [impId, impName, dept]]);
    const boundary = '----log' + Date.now();
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="名单.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      file,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const imp = await env.app.inject({ method: 'POST', url: '/api/imports', payload, headers: { cookie: env.adminCookie, 'content-type': `multipart/form-data; boundary=${boundary}` } });
    expect(imp.json().createdCount).toBe(1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(imp.json().passwordList.contentBase64, 'base64') as unknown as ArrayBuffer);
    secrets.push(impId, impName, String(wb.worksheets[0].getRow(2).getCell(3).value));
    // 月度导出
    const months = (await call(env, 'GET', '/api/exports/months', { cookie: env.adminCookie })).json();
    const ex = await call(env, 'GET', `/api/exports/monthly?month=${months.currentMonth}`, { cookie: env.adminCookie });
    expect(ex.statusCode).toBe(200);
    // 找不到路径
    const nf = await call(env, 'GET', `/api/no-such-path?q=${encodeURIComponent(name)}&department=${encodeURIComponent(dept)}`);
    expect(nf.statusCode).toBe(404);
    expect(nf.json().error.code).toBe('NOT_FOUND');
    const page = await call(env, 'GET', `/no-such-page?q=${encodeURIComponent(name)}`);
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');

    const all = env.logs.slice(start).join('');
    for (const s of secrets) {
      expect(all, '日志里不应有：' + s).not.toContain(s);
      expect(all).not.toContain(encodeURIComponent(s));
    }
    expect(all).not.toMatch(/"path":"[^"]*\?/);
    expect(all).not.toContain('Route GET:');
    const lines = env.logs.slice(start).map((l) => JSON.parse(l));
    expect(lines.filter((l) => l.msg === 'route not found').map((l) => l.path)).toEqual(expect.arrayContaining(['/api/no-such-path', '/no-such-page']));
    const rejected = lines.find((l) => l.msg === 'request rejected' && l.code === 'LOGIN_ID_EXISTS');
    expect(rejected).toBeTruthy();
    expect(lines.every((l) => typeof l.level === 'string')).toBe(true);
    expect(lines.some((l) => l.level === 'error' || l.level === 'fatal')).toBe(false);
  });
});
