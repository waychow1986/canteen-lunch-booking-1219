// AC-114 修复：站点首页 / 与其他页面路径一样回前端页面（由前端转到登录页），不返回 JSON 错误。
// 需要先 `npm run build` 生成 dist/web；没有构建时 / 回占位 HTML，断言同样成立。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, setupEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await setupEnv();
});
afterAll(async () => {
  await env.close();
});

describe('站点首页（AC-114）', () => {
  it.each(['/', '/?from=bookmark', '/order', '/login'])('未登录 GET %s 回前端页面', async (url) => {
    const r = await call(env, 'GET', url);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.body).not.toContain('INVALID_BODY');
  });

  it('已登录 GET / 回前端页面', async () => {
    const r = await call(env, 'GET', '/', { cookie: env.adminCookie });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
  });

  it.each(['/assets/'])('GET %s 回 404 NOT_FOUND（不是 400）', async (url) => {
    const r = await call(env, 'GET', url);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('NOT_FOUND');
  });

  it('HEAD / 不报错', async () => {
    const r = await call(env, 'HEAD', '/');
    expect(r.statusCode).toBe(200);
  });
});
