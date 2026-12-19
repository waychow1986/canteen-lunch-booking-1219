// AC9、AC10（登录部分）、AC12、AC-101、AC-102、AC-103、AC-114
import { test, expect } from '@playwright/test';
import { adminClient, at, browserAt, Client, createUser, disableCreated, uniq, dept, uiLogin } from '../support/api';
import { BASE_URL, PASSWORD } from '../support/env';

let admin: Client;
test.beforeAll(async () => { admin = await adminClient(); });
test.afterAll(async () => { await disableCreated(); });

test('没有登录时打开任何页面都转到登录页（AC-114）', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  for (const p of ['/', '/order', '/canteen/menu', '/admin/accounts', '/export']) {
    await page.goto(p);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('忘记密码？请联系行政部重置。')).toBeVisible();
  }
  await ctx.close();
});

test('行政建员工与食堂管理员账号：显示一次初始密码，登录后须先设置新密码（AC9、AC-102、AC-103）', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/admin/accounts');
  const loginId = uniq('new');
  await page.getByRole('button', { name: '新建账号' }).click();
  const dlg = page.getByRole('dialog', { name: '新建账号' });
  await dlg.getByLabel('工号 / 登录名').fill(loginId);
  await dlg.getByLabel('姓名').fill('林佳');
  await dlg.getByRole('combobox', { name: /部门/ }).fill(dept());
  await dlg.getByRole('button', { name: '保存' }).click();
  const shown = page.getByRole('dialog', { name: '账号已建好' });
  const tmp = (await shown.getByLabel('初始密码').textContent())!.trim();
  expect(tmp).toMatch(/^[A-Za-z2-9]{10}$/);
  await expect(shown).toContainText('密码只显示这一次，请转告本人');
  await shown.getByRole('button', { name: '完成' }).click();
  await ctx.close();
  // 停用由 afterAll 统一处理：这里查出编号登记
  const found = await admin.call('GET', `/api/accounts?q=${encodeURIComponent(loginId)}`);
  const id = found.json.items[0].id;

  const c2 = await browser.newContext({ baseURL: BASE_URL });
  const p2 = await c2.newPage();
  await uiLogin(p2, loginId, tmp);
  await expect(p2).toHaveURL(/\/password/);
  await expect(p2.getByRole('heading', { name: '请先设置新密码' })).toBeVisible();
  await expect(p2.getByLabel('当前密码')).toHaveCount(0);
  await p2.goto('/order');
  await expect(p2).toHaveURL(/\/password/);
  for (const bad of ['abc12', 'abcdefgh', '12345678']) {
    await p2.getByLabel('新密码', { exact: true }).fill(bad);
    await p2.getByLabel('再次输入新密码').fill(bad);
    await p2.getByRole('button', { name: '保存新密码' }).click();
    await expect(p2.getByText('至少 8 位，且同时包含字母和数字。')).toBeVisible();
  }
  await p2.getByLabel('新密码', { exact: true }).fill(PASSWORD);
  await p2.getByLabel('再次输入新密码').fill(PASSWORD + 'x');
  await p2.getByRole('button', { name: '保存新密码' }).click();
  await expect(p2.getByText('两次输入的新密码不一致。')).toBeVisible();
  await p2.getByLabel('再次输入新密码').fill(PASSWORD);
  await p2.getByRole('button', { name: '保存新密码' }).click();
  await expect(p2).toHaveURL(/\/order/);
  await c2.close();
  await admin.call('POST', `/api/accounts/${id}/disable`, {});

  // 食堂管理员用行政分配的登录名登录
  const cook = await createUser(admin, { role: 'canteen' });
  const c3 = await browser.newContext({ baseURL: BASE_URL });
  const p3 = await c3.newPage();
  await uiLogin(p3, cook.loginId);
  await expect(p3).toHaveURL(/\/canteen\/menu/);
  await c3.close();
});

test('账号不存在或密码错误不能登录，提示相同（AC9）', async ({ browser }) => {
  const u = await createUser(admin);
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('工号 / 登录名').fill(uniq('nobody'));
  await page.getByLabel('密码').fill('Whatever123');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('账号或密码不正确，请重新输入。');
  await page.getByLabel('工号 / 登录名').fill(u.loginId);
  await page.getByLabel('密码').fill('Whatever123');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('账号或密码不正确，请重新输入。');
  await ctx.close();
});

test('改自己的密码：当前密码不对不能保存；改后新密码能登录、旧密码不能（AC12、AC-103）', async ({ browser }) => {
  const u = await createUser(admin);
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '修改密码' }).click();
  await expect(page.getByRole('heading', { name: '修改密码' })).toBeVisible();
  const next = 'New' + PASSWORD;
  await page.getByLabel('当前密码').fill('Wrong12345');
  await page.getByLabel('新密码', { exact: true }).fill(next);
  await page.getByLabel('再次输入新密码').fill(next);
  await page.getByRole('button', { name: '保存新密码' }).click();
  await expect(page.getByText('当前密码不对。')).toBeVisible();
  await page.getByLabel('当前密码').fill(PASSWORD);
  await page.getByRole('button', { name: '保存新密码' }).click();
  await expect(page.getByRole('status')).toHaveText('密码已修改。下次登录请使用新密码。');
  await ctx.close();
  expect(await new Client().login(u.loginId, PASSWORD)).toBe(401);
  expect(await new Client().login(u.loginId, next)).toBe(200);
});

test('连续输错 5 次锁定 15 分钟，到期后能登录；锁定期间重置密码后能立即登录（AC-101、AC12）', async ({ browser }) => {
  const u = await createUser(admin);
  const t0 = at('2031-02-03', '09:00');
  const c = new Client();
  c.now = t0;
  for (let i = 0; i < 5; i++) expect(await c.login(u.loginId, 'Bad' + PASSWORD)).toBe(401);
  const ctx = await browserAt(browser, at('2031-02-03', '09:10'));
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('工号 / 登录名').fill(u.loginId);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toContainText('连续输错 5 次，账号已锁定，请 15 分钟后再试');
  await ctx.close();
  const later = new Client();
  later.now = at('2031-02-03', '09:15');
  expect(await later.login(u.loginId, PASSWORD)).toBe(200);

  // 再锁一次，由行政重置密码解锁
  for (let i = 0; i < 5; i++) expect(await new Client().login(u.loginId, 'Bad' + PASSWORD)).toBe(401);
  expect(await new Client().login(u.loginId, PASSWORD)).toBe(423);
  const ac = await browser.newContext({ baseURL: BASE_URL });
  const ap = await ac.newPage();
  await uiLogin(ap, 'A001');
  await ap.goto('/admin/accounts');
  await ap.getByRole('searchbox', { name: '搜索工号或姓名' }).fill(u.loginId);
  const row = ap.getByRole('row', { name: new RegExp(u.loginId) });
  await row.getByRole('button', { name: '重置密码' }).click();
  await ap.getByRole('dialog', { name: '重置密码' }).getByRole('button', { name: '重置密码' }).click();
  const tmp = (await ap.getByRole('dialog', { name: '密码已重置' }).getByLabel('临时密码').textContent())!.trim();
  await ac.close();
  const after = new Client();
  expect(await after.login(u.loginId, tmp)).toBe(200);
  expect((await after.call('GET', '/api/me')).json.mustChangePassword).toBe(true);
  expect(await new Client().login(u.loginId, PASSWORD)).toBe(401);
});

test('停用的账号：密码正确提示已停用，错误提示账号或密码不正确（AC10、R15）', async ({ browser }) => {
  const u = await createUser(admin);
  await admin.call('POST', `/api/accounts/${u.id}/disable`, {});
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('工号 / 登录名').fill(u.loginId);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toContainText('该账号已停用');
  await page.getByLabel('密码').fill('Bad' + PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toHaveText('账号或密码不正确，请重新输入。');
  await ctx.close();
});
