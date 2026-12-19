// AC-110、AC-111、AC-112、AC-113、AC-117
import { test, expect } from '@playwright/test';
import { adminClient, addDays, at, browserAt, Client, createUser, dayMenu, dept, disableCreated, freeWeek, order, publish, uiLogin, withdrawWeek, type TestUser } from '../support/api';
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

test('行政不能停用自己、不能改自己的角色，能改自己的姓名部门；能改另一个行政的角色（AC-110、AC-117）', async ({ browser }) => {
  const me = await createUser(admin, { role: 'admin', name: '行政甲' });
  const other = await createUser(admin, { role: 'admin', name: '行政乙' });
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, me.loginId);
  await page.goto('/admin/accounts');
  await page.getByRole('searchbox', { name: '搜索工号或姓名' }).fill(me.loginId);
  const row = page.getByRole('row', { name: new RegExp(me.loginId) });
  await expect(row).toContainText('（我）');
  await expect(row.getByRole('button', { name: '停用' })).toBeDisabled();
  await row.getByRole('button', { name: '编辑' }).click();
  const dlg = page.getByRole('dialog', { name: '编辑账号' });
  await expect(dlg.getByLabel('角色')).toBeDisabled();
  await expect(dlg.getByLabel(/工号 \/ 登录名/)).toBeDisabled();
  const nd = dept('self');
  await dlg.getByLabel('姓名').fill('行政甲改');
  await dlg.getByRole('combobox', { name: /部门/ }).fill(nd);
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(row).toContainText('行政甲改');
  await expect(row).toContainText(nd);
  await expect(row).toContainText('行政管理员');
  await page.goto('/admin/import');
  await expect(page.getByRole('heading', { name: '导入员工名单' })).toBeVisible();
  // 编辑另一个行政的角色
  await page.goto('/admin/accounts');
  await page.getByRole('searchbox', { name: '搜索工号或姓名' }).fill(other.loginId);
  const r2 = page.getByRole('row', { name: new RegExp(other.loginId) });
  await r2.getByRole('button', { name: '编辑' }).click();
  await page.getByRole('dialog', { name: '编辑账号' }).getByLabel('角色').selectOption('employee');
  await page.getByRole('dialog', { name: '编辑账号' }).getByRole('button', { name: '保存' }).click();
  await expect(r2.getByRole('cell').nth(3)).toHaveText('员工');
  expect((await me.client.call('PATCH', `/api/accounts/${me.id}`, { role: 'employee' })).json.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
  expect((await me.client.call('POST', `/api/accounts/${me.id}/disable`, {})).json.error.code).toBe('CANNOT_DISABLE_SELF');
  await ctx.close();
});

test('新建账号工号重复（含已停用）提示已存在；员工缺部门不保存；编辑时工号不能改（AC-111、AC-112）', async ({ browser }) => {
  const u = await createUser(admin, { name: '张晓雨' });
  await admin.call('POST', `/api/accounts/${u.id}/disable`, {});
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/admin/accounts');
  await page.getByRole('button', { name: '新建账号' }).click();
  const dlg = page.getByRole('dialog', { name: '新建账号' });
  await dlg.getByLabel('工号 / 登录名').fill(u.loginId.toUpperCase());
  await dlg.getByLabel('姓名').fill('张小雨');
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(dlg.getByText('员工、行政管理员必须填部门。')).toBeVisible();
  await dlg.getByRole('combobox', { name: /部门/ }).fill(u.department!);
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(dlg.getByText(`工号 ${u.loginId} 已存在（张晓雨，${u.department}）。`)).toBeVisible();
  await dlg.getByRole('button', { name: '取消' }).click();

  const e = await createUser(admin, { name: '编辑前' });
  await page.getByRole('searchbox', { name: '搜索工号或姓名' }).fill(e.loginId);
  const row = page.getByRole('row', { name: new RegExp(e.loginId) });
  await row.getByRole('button', { name: '编辑' }).click();
  const ed = page.getByRole('dialog', { name: '编辑账号' });
  await expect(ed.getByLabel(/工号 \/ 登录名/)).toBeDisabled();
  const nd = dept('ed');
  await ed.getByLabel('姓名').fill('编辑后');
  await ed.getByRole('combobox', { name: /部门/ }).fill(nd);
  await ed.getByLabel('角色').selectOption('admin');
  await ed.getByRole('button', { name: '保存' }).click();
  await expect(row).toContainText('编辑后');
  await expect(row).toContainText(nd);
  await expect(row).toContainText('行政管理员');
  expect((await admin.call('PATCH', `/api/accounts/${e.id}`, { loginId: 'x' })).status).toBe(400);
  await ctx.close();
});

test('停用：确认框列出将取消的未截止订餐；停用后不能登录；重新启用后能登录能订餐，取消的仍为不吃（AC10、AC-113）', async ({ browser }) => {
  week = await freeWeek(cook.client);
  const mon = week;
  await publish(cook.client, mon, [0, 1, 2].map((i) => dayMenu(addDays(mon, i), 'a' + i, 'b' + i)), at(addDays(mon, -3), '15:00'));
  const u = await createUser(admin, { name: '赵磊' });
  await order(u.client, mon, [0, 1, 2].map((i) => ({ date: addDays(mon, i), choice: 'A' as const })), at(addDays(mon, -3), '16:00'));
  const now = at(mon, '10:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/admin/accounts');
  await page.getByRole('searchbox', { name: '搜索工号或姓名' }).fill(u.loginId);
  const row = page.getByRole('row', { name: new RegExp(u.loginId) });
  await row.getByRole('button', { name: '停用' }).click();
  const dlg = page.getByRole('dialog', { name: '停用账号' });
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  await expect(dlg).toContainText(`还没过 9:30 截止的 2 天订餐（${md(addDays(mon, 1))}、${md(addDays(mon, 2))}）会自动取消`);
  await dlg.getByRole('button', { name: '停用' }).click();
  await expect(row).toContainText('已停用');
  expect(await new Client().login(u.loginId, PASSWORD)).toBe(403);
  await row.getByRole('button', { name: '重新启用' }).click();
  await expect(row).toContainText('在用');
  await ctx.close();
  const back = new Client();
  back.now = now;
  expect(await back.login(u.loginId, PASSWORD)).toBe(200);
  const w = await back.call('GET', `/api/orders/week?start=${mon}`);
  expect(w.json.days.slice(0, 3).map((d: { myChoice: string }) => d.myChoice)).toEqual(['A', 'NONE', 'NONE']);
  const again = await back.call('PUT', '/api/orders/week', { weekStart: mon, choices: [{ date: addDays(mon, 2), choice: 'B' }] });
  expect(again.json.saved).toEqual([addDays(mon, 2)]);
});
