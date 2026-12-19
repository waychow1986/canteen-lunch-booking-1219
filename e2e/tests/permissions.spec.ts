// AC13、AC16、AC-115
import { test, expect } from '@playwright/test';
import { adminClient, addDays, at, browserAt, createUser, dayMenu, disableCreated, freeWeek, order, publish, uiLogin, withdrawWeek, type Client, type TestUser } from '../support/api';
import { BASE_URL } from '../support/env';

let admin: Client;
let cook: TestUser;
let week: string | null = null;
test.beforeAll(async () => {
  admin = await adminClient();
  cook = await createUser(admin, { role: 'canteen' });
});
test.afterAll(async () => {
  if (week) await withdrawWeek(cook.client, week);
  await disableCreated();
});

const ADMIN_ONLY = ['/admin/accounts', '/admin/import'];
const CANTEEN_ONLY = ['/canteen/menu', '/canteen/counts'];

test('员工：导航只有订餐、我的订餐、修改密码；管理页面打不开，接口 403（AC13）', async ({ browser }) => {
  const u = await createUser(admin);
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  const nav = page.getByRole('navigation', { name: '主导航' });
  await expect(nav.getByRole('link')).toHaveText(['订餐', '我的订餐', '修改密码']);
  for (const p of [...ADMIN_ONLY, ...CANTEEN_ONLY, '/export']) {
    await page.goto(p);
    await expect(page.getByText('你没有权限打开这个页面')).toBeVisible();
    await expect(page.getByText('如需使用，请联系行政部。')).toBeVisible();
  }
  for (const api of ['/api/accounts', '/api/menus/week?start=2031-01-06', '/api/counts?date=2031-01-06', '/api/exports/months', '/api/imports/template']) {
    expect((await u.client.call('GET', api)).status, api).toBe(403);
  }
  await ctx.close();
});

test('食堂管理员：能用菜单、份数、导出，打不开账号管理与名单导入（AC16）', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, cook.loginId);
  const nav = page.getByRole('navigation', { name: '主导航' });
  await expect(nav.getByRole('link')).toHaveText(['菜单管理', '份数统计', '月度导出', '修改密码']);
  for (const p of ADMIN_ONLY) {
    await page.goto(p);
    await expect(page.getByText('你没有权限打开这个页面')).toBeVisible();
  }
  for (const p of ['/canteen/menu', '/canteen/counts', '/export']) {
    await page.goto(p);
    await expect(page.getByText('你没有权限打开这个页面')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect((await cook.client.call('GET', '/api/accounts')).status).toBe(403);
  expect((await cook.client.call('POST', '/api/accounts', { loginId: 'x', name: 'x', role: 'employee', department: 'x' })).status).toBe(403);
  await ctx.close();
});

test('行政管理员像员工一样为自己订餐（AC13）；员工 X 看不到也改不了 Y 的订单（AC-115）', async ({ browser }) => {
  week = await freeWeek(cook.client);
  const mon = week;
  await publish(cook.client, mon, [dayMenu(mon, '黄焖鸡米饭', '剁椒鱼块饭')], at(addDays(mon, -3), '15:00'));
  const now = at(addDays(mon, -3), '16:00');
  const adm = await createUser(admin, { role: 'admin' });
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, adm.loginId);
  await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('link')).toHaveText(['订餐', '我的订餐', '账号管理', '名单导入', '月度导出', '修改密码']);
  await page.goto(`/order?week=${mon}`);
  await page.getByRole('radio', { name: '套餐 A 黄焖鸡米饭' }).check();
  await page.getByRole('button', { name: /保存.*选择/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存' })).toBeVisible();
  await ctx.close();

  const x = await createUser(admin);
  const y = await createUser(admin);
  await order(y.client, mon, [{ date: mon, choice: 'B' }], now);
  const peek = await x.client.call('GET', `/api/orders/week?start=${mon}&accountId=${y.id}`, undefined, now);
  expect(peek.status).toBe(400);
  await x.client.call('PUT', '/api/orders/week', { weekStart: mon, accountId: y.id, choices: [{ date: mon, choice: 'A' }] }, now);
  const yv = await y.client.call('GET', `/api/orders/week?start=${mon}`, undefined, now);
  expect(yv.json.days[0].myChoice).toBe('B');
  const xv = await x.client.call('GET', `/api/orders/week?start=${mon}`, undefined, now);
  expect(xv.json.days[0].myChoice).toBe('A');
});
