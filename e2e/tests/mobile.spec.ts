// AC11：375 像素宽度下不需要左右滚动就能完成登录、看菜单、订一周、改订和取消
import { test, expect, type Page } from '@playwright/test';
import { adminClient, addDays, at, browserAt, createUser, dayMenu, disableCreated, freeWeek, publish, uiLogin, withdrawWeek, type Client, type TestUser } from '../support/api';
import { randomBytes } from 'node:crypto';
import { BASE_URL, PASSWORD } from '../support/env';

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

async function noHScroll(page: Page) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBeLessThanOrEqual(375);
}

test('手机 375×812：登录、看菜单、订一周、改订、取消', async ({ browser }) => {
  week = await freeWeek(cook.client);
  const mon = week;
  await publish(cook.client, mon, [0, 1, 2, 3, 4].map((i) => dayMenu(addDays(mon, i), `超长的菜名用来检查换行的小炒黄牛肉盖浇饭${i}`, `剁椒鱼块饭${i}`, false, true)), at(addDays(mon, -3), '15:00'));
  const u = await createUser(admin, { department: '手机测试部门名称也比较长' });
  const ctx = await browserAt(browser, at(addDays(mon, -3), '16:00'), { width: 375, height: 812 });
  const page = await ctx.newPage();
  await page.goto('/login');
  await noHScroll(page);
  await page.getByLabel('工号 / 登录名').fill(u.loginId);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page).toHaveURL(/\/order/);
  await noHScroll(page);
  const tabs = page.getByRole('navigation', { name: '底部导航' });
  await expect(tabs).toBeVisible();
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeHidden();
  await page.getByRole('button', { name: /^下周/ }).click();
  await noHScroll(page);
  // 订一周
  for (let i = 0; i < 5; i++) {
    const g = page.getByRole('group').nth(i);
    await g.getByRole('radio').nth(i % 2).check();
  }
  await page.getByRole('button', { name: '保存下周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存下周的选择' })).toContainText('A 3 天、B 2 天');
  await noHScroll(page);
  // 改订：第一天改成 B；取消：第二天改成不吃
  await page.getByRole('group').nth(0).getByRole('radio').nth(1).check();
  await page.getByRole('group').nth(1).getByRole('radio', { name: '不吃' }).check();
  await page.getByRole('button', { name: '保存下周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存下周的选择' })).toContainText('A 2 天、B 2 天、不吃 1 天');
  await noHScroll(page);
  await tabs.getByRole('link', { name: '我的订餐' }).click();
  await expect(page.getByRole('region', { name: '下周' }).getByRole('listitem').nth(1)).toContainText('不吃');
  await noHScroll(page);
  await tabs.getByRole('link', { name: '密码' }).click();
  await expect(page.getByRole('heading', { name: '修改密码' })).toBeVisible();
  await noHScroll(page);
  await ctx.close();
});

// LF-002：行政管理员在手机宽度下，顶部完整显示“工号 姓名 · 部门”，底部导航有订餐、我的订餐、密码
test('手机 390×844：行政管理员顶部完整显示当前用户（LF-002）', async ({ browser }) => {
  // 与预置的 A001“预置行政管理员 · 行政部”同样长度的工号、姓名与部门
  const loginId = 'A' + randomBytes(2).toString('hex').toUpperCase();
  const u = await createUser(admin, { role: 'admin', loginId, name: '测试行政管理员', department: '行政部' });
  const ctx = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  for (const p of ['/order', '/my-orders']) {
    await page.goto(p);
    const uname = page.locator('header .uname');
    await expect(uname).toHaveText(`${u.loginId} 测试行政管理员 · 行政部`);
    // 没有被省略号截断
    const clipped = await uname.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(clipped).toBe(false);
    await expect(page.getByRole('button', { name: '退出' })).toBeVisible();
    await expect(page.getByText('午餐预订').first()).toBeVisible();
    const tabs = page.getByRole('navigation', { name: '底部导航' });
    await expect(tabs.getByRole('link', { name: '订餐', exact: true })).toBeVisible();
    await expect(tabs.getByRole('link', { name: '我的订餐' })).toBeVisible();
    await expect(tabs.getByRole('link', { name: '密码' })).toBeVisible();
    // 行政功能仍能从顶部导航进入
    const nav = page.getByRole('navigation', { name: '主导航' });
    await expect(nav.getByRole('link', { name: '账号管理' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await ctx.close();
});
