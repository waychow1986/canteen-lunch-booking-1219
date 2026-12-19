// 按公开接口造数（计划 7.6）：自建账号、放菜单、提交订单；结束时停用自建账号、撤掉测试周菜单。
import { randomBytes } from 'node:crypto';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { BASE_URL, PASSWORD, RUN, clockHeaders } from './env';

export type Role = 'employee' | 'canteen' | 'admin';

export class Client {
  cookie?: string;
  now?: string;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 用例里按接口契约直接取字段
  async call<T = any>(method: string, path: string, body?: unknown, now = this.now): Promise<{ status: number; json: T; headers: Headers; raw: Response }> {
    const headers: Record<string, string> = { ...clockHeaders(now) };
    if (this.cookie) headers.cookie = this.cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(BASE_URL + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const ct = res.headers.get('content-type') ?? '';
    const json = ct.includes('json') ? await res.json() : (undefined as T);
    return { status: res.status, json, headers: res.headers, raw: res };
  }

  async login(loginId: string, password: string): Promise<number> {
    const res = await fetch(BASE_URL + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...clockHeaders(this.now) },
      body: JSON.stringify({ loginId, password }),
    });
    if (res.status === 200) {
      const m = /lunch_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '');
      this.cookie = `lunch_session=${m![1]}`;
    }
    return res.status;
  }
}

let seq = 0;
export function uniq(tag: string): string {
  seq++;
  return `e2e-${RUN}-${tag}${seq}${randomBytes(1).toString('hex')}`;
}
export function dept(tag = 'D'): string {
  return `E2E-${RUN}-${tag}${randomBytes(2).toString('hex')}`;
}

export async function adminClient(): Promise<Client> {
  const c = new Client();
  const s = await c.login('A001', PASSWORD);
  expect(s, 'A001 用测试口令登录（先执行准备命令）').toBe(200);
  return c;
}

export interface TestUser { id: number; loginId: string; name: string; department: string | null; role: Role; client: Client }

const created: { admin: Client; id: number }[] = [];

/** 由 A001 建账号，用临时密码登录后把密码设为测试口令。 */
export async function createUser(admin: Client, o: { role?: Role; department?: string | null; name?: string; tag?: string; loginId?: string } = {}): Promise<TestUser> {
  const role = o.role ?? 'employee';
  const loginId = o.loginId ?? uniq(o.tag ?? role[0]);
  const department = role === 'canteen' ? null : o.department ?? dept();
  const name = o.name ?? '测试' + randomBytes(2).toString('hex');
  const r = await admin.call('POST', '/api/accounts', { loginId, name, role, ...(department ? { department } : {}) });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  created.push({ admin, id: r.json.account.id });
  const c = new Client();
  expect(await c.login(loginId, r.json.temporaryPassword)).toBe(200);
  const p = await c.call('PUT', '/api/me/password', { newPassword: PASSWORD, confirmPassword: PASSWORD });
  expect(p.status).toBe(200);
  return { id: r.json.account.id, loginId, name, department, role, client: c };
}

/** 用例结束时停用自建账号（没有删除功能，残留数据带运行号前缀）。 */
export async function disableCreated(): Promise<void> {
  for (const x of created.splice(0)) {
    await x.admin.call('POST', `/api/accounts/${x.id}/disable`, {}).catch(() => undefined);
  }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const at = (day: string, hhmm: string) => `${day}T${hhmm}:00+08:00`;

/** 随机挑 2030～2099 年中 5 天都还没有菜单的一周（避免与同时运行的用例共用日期）。 */
export async function freeWeek(canteen: Client): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const y = 2030 + Math.floor(Math.random() * 70);
    const d = new Date(Date.UTC(y, Math.floor(Math.random() * 12), 1 + Math.floor(Math.random() * 20)));
    d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
    const mon = d.toISOString().slice(0, 10);
    const r = await canteen.call('GET', `/api/menus/week?start=${mon}`);
    expect(r.status).toBe(200);
    // 前后一周也空着，避免“本周 / 下周”页面显示别人的数据
    const prev = await canteen.call('GET', `/api/menus/week?start=${addDays(mon, -7)}`);
    if (!r.json.published && !prev.json.published) return mon;
  }
  throw new Error('找不到空闲的测试周');
}

export function dayMenu(date: string, a: string, b: string, aSpicy = false, bSpicy = false) {
  return { date, a: { name: a, spicy: aSpicy }, b: { name: b, spicy: bSpicy } };
}

export async function publish(canteen: Client, mon: string, days: ReturnType<typeof dayMenu>[], now: string): Promise<void> {
  const r = await canteen.call('PUT', '/api/menus/week', { weekStart: mon, days }, now);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
}

export async function order(user: Client, mon: string, choices: { date: string; choice: 'A' | 'B' | 'NONE' }[], now: string) {
  const r = await user.call('PUT', '/api/orders/week', { weekStart: mon, choices }, now);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json;
}

/** 撤掉测试周里还没截止的已放菜单（清理用，时刻取周一之前） */
export async function withdrawWeek(canteen: Client, mon: string): Promise<void> {
  const before = at(addDays(mon, -3), '12:00');
  const w = await canteen.call('GET', `/api/menus/week?start=${mon}`, undefined, before);
  for (const d of w.json?.days ?? []) {
    if (d.status === 'published') await canteen.call('POST', `/api/menus/${d.date}/withdraw`, {}, before).catch(() => undefined);
  }
}

/** 浏览器上下文：整个页面处在测试时刻 now。 */
export async function browserAt(browser: Browser, now: string, viewport = { width: 1366, height: 900 }): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE_URL, extraHTTPHeaders: clockHeaders(now), viewport, locale: 'zh-CN' });
}

export async function uiLogin(page: Page, loginId: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('工号 / 登录名').fill(loginId);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** 确认测试时钟对这个上下文生效 */
export async function expectClock(page: Page, now: string): Promise<void> {
  const me = await page.request.get('/api/me');
  expect((await me.json()).now).toBe(now);
}
