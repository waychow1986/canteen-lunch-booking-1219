// 集成测试：对着依赖 db 的 dev 实例（AIDH_DEP_DB_*），每次运行建独立 schema，结束时删除（计划第 8 节）。
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import pg from 'pg';
import { readDbConfig } from '../../server/config.js';
import { createPool } from '../../server/db/pool.js';
import { migrate } from '../../server/db/migrate.js';
import { buildApp } from '../../server/app.js';
import { seedInitialAdmin } from '../../server/services/accounts.js';

export const TEST_TOKEN = 'it-test-token-' + randomBytes(6).toString('hex');
export const STRONG = 'Passw0rd' + randomBytes(3).toString('hex');

export interface TestEnv {
  app: FastifyInstance;
  pool: pg.Pool;
  logs: string[];
  adminCookie: string;
  close: () => Promise<void>;
}

export async function setupEnv(beforeReady?: (app: FastifyInstance) => void): Promise<TestEnv> {
  const cfg = readDbConfig();
  const schema = 'it_' + randomBytes(6).toString('hex');
  const adminPool = createPool(cfg);
  await adminPool.query(`create schema ${schema}`);
  const pool = createPool(cfg, schema);
  await migrate(pool, new Date('2026-01-05T08:00:00+08:00'));
  const initial = 'Init' + randomBytes(4).toString('hex') + '9';
  await seedInitialAdmin(pool, initial, new Date());
  const logs: string[] = [];
  const app = await buildApp({ pool, testHooksToken: TEST_TOKEN }, { logStream: { write: (s: string) => void logs.push(s) } });
  beforeReady?.(app);
  await app.ready();
  const env: TestEnv = {
    app, pool, logs, adminCookie: '',
    close: async () => {
      await app.close();
      await pool.end();
      await adminPool.query(`drop schema ${schema} cascade`);
      await adminPool.end();
    },
  };
  const first = await login(env, 'A001', initial);
  await call(env, 'PUT', '/api/me/password', { cookie: first, body: { newPassword: STRONG, confirmPassword: STRONG } });
  env.adminCookie = await login(env, 'A001', STRONG);
  return env;
}

export interface CallOpts {
  cookie?: string;
  body?: unknown;
  now?: string;
  headers?: Record<string, string>;
}

export async function call(env: TestEnv, method: string, url: string, o: CallOpts = {}): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.now) {
    headers['x-test-token'] = TEST_TOKEN;
    headers['x-test-now'] = o.now;
  }
  return env.app.inject({
    method: method as 'GET',
    url,
    headers,
    ...(o.body !== undefined ? { payload: o.body as object } : {}),
  });
}

export function cookieOf(res: LightMyRequestResponse): string {
  const c = res.cookies.find((x) => x.name === 'lunch_session');
  if (!c) throw new Error('没有会话 Cookie，状态 ' + res.statusCode);
  return `lunch_session=${c.value}`;
}

export async function login(env: TestEnv, loginId: string, password: string, now?: string): Promise<string> {
  const r = await call(env, 'POST', '/api/auth/login', { body: { loginId, password }, now });
  if (r.statusCode !== 200) throw new Error(`登录失败 ${r.statusCode} ${r.body}`);
  return cookieOf(r);
}

let seq = 0;
export function uid(prefix = 'U'): string {
  seq++;
  return `${prefix}${Date.now().toString(36)}${seq}`;
}

/** 由 A001 建账号并设好密码 STRONG，返回登录 Cookie 与账号编号。 */
export async function makeUser(
  env: TestEnv,
  role: 'employee' | 'canteen' | 'admin' = 'employee',
  department: string | null = '研发一部',
  name = '测试员工',
): Promise<{ id: number; loginId: string; cookie: string }> {
  const loginId = uid(role === 'canteen' ? 'C' : role === 'admin' ? 'A' : 'E');
  const r = await call(env, 'POST', '/api/accounts', {
    cookie: env.adminCookie,
    body: { loginId, name, role, ...(department ? { department } : {}) },
  });
  if (r.statusCode !== 201) throw new Error('建账号失败 ' + r.body);
  const { account, temporaryPassword } = r.json();
  const c = await login(env, loginId, temporaryPassword);
  const p = await call(env, 'PUT', '/api/me/password', { cookie: c, body: { newPassword: STRONG, confirmPassword: STRONG } });
  if (p.statusCode !== 200) throw new Error('设置密码失败 ' + p.body);
  return { id: account.id, loginId, cookie: await login(env, loginId, STRONG) };
}

/** 随机选一个 2030～2099 年的周一，避免不同用例共用日期。 */
export function randomMonday(): string {
  for (;;) {
    const y = 2030 + Math.floor(Math.random() * 70);
    const d = new Date(Date.UTC(y, Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 20)));
    const w = d.getUTCDay();
    d.setUTCDate(d.getUTCDate() + ((8 - w) % 7));
    return d.toISOString().slice(0, 10);
  }
}

export function plusDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 某天北京时间 hh:mm 的时刻字符串。 */
export function at(day: string, hhmm: string): string {
  return `${day}T${hhmm}:00+08:00`;
}

export function dayMenu(date: string, a: string, b: string, aSpicy = false, bSpicy = false) {
  return { date, a: { name: a, spicy: aSpicy }, b: { name: b, spicy: bSpicy } };
}
