// AC7、AC10（停用后未截止订单不计份数）
import { test, expect } from '@playwright/test';
import { adminClient, addDays, at, browserAt, createUser, dayMenu, dept, disableCreated, freeWeek, order, publish, uiLogin, withdrawWeek, type Client, type TestUser } from '../support/api';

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

test('9:30 后看到当天 A、B 份数与各部门份数，相加等于合计；停用账号未截止的订单不计（AC7、AC10）', async ({ browser }) => {
  week = await freeWeek(cook.client);
  const mon = week;
  const tue = addDays(mon, 1);
  await publish(cook.client, mon, [dayMenu(mon, '土豆烧排骨饭', '水煮肉片饭', false, true), dayMenu(tue, '卤肉饭', '回锅肉饭')], at(addDays(mon, -3), '15:00'));
  const d1 = dept('一'), d2 = dept('二');
  const users = [await createUser(admin, { department: d1 }), await createUser(admin, { department: d1 }), await createUser(admin, { department: d2 }), await createUser(admin, { department: d2 })];
  const t = at(addDays(mon, -3), '16:00');
  await order(users[0].client, mon, [{ date: mon, choice: 'A' }, { date: tue, choice: 'A' }], t);
  await order(users[1].client, mon, [{ date: mon, choice: 'B' }, { date: tue, choice: 'B' }], t);
  await order(users[2].client, mon, [{ date: mon, choice: 'A' }, { date: tue, choice: 'A' }], t);
  await order(users[3].client, mon, [{ date: mon, choice: 'NONE' }, { date: tue, choice: 'A' }], t);
  // 周一 10:00 停用 users[0]：周一已截止保留，周二未截止被取消
  const dis = await admin.call('POST', `/api/accounts/${users[0].id}/disable`, {}, at(mon, '10:00'));
  expect(dis.json.cancelledOrderDates).toEqual([tue]);

  const ctx = await browserAt(browser, at(mon, '09:31'));
  const page = await ctx.newPage();
  await uiLogin(page, cook.loginId);
  await page.goto('/canteen/counts');
  await expect(page.getByLabel('日期')).toHaveValue(mon);
  await expect(page.getByText('已截止（9:30），份数不再变化')).toBeVisible();
  await expect(page.getByRole('region', { name: '合计' })).toContainText('3');
  await expect(page.getByRole('region', { name: '套餐 A' })).toContainText('土豆烧排骨饭');
  await expect(page.getByRole('region', { name: '套餐 A' }).locator('.value')).toHaveText('2');
  await expect(page.getByRole('region', { name: '套餐 B' }).locator('.value')).toHaveText('1');
  const table = page.getByRole('table', { name: '按部门' });
  await expect(table.getByRole('row', { name: new RegExp(d1) })).toContainText(/1\s*1\s*2/);
  await expect(table.getByRole('row', { name: new RegExp(d2) })).toContainText(/1\s*0\s*1/);
  await ctx.close();

  // 周二：停用账号的订单不计；9:30 前注明数字可能变化
  const c2 = await browserAt(browser, at(tue, '09:00'));
  const p2 = await c2.newPage();
  await uiLogin(p2, cook.loginId);
  await p2.goto(`/canteen/counts?date=${tue}`);
  await expect(p2.getByText(/尚未截止.*数字可能变化/)).toBeVisible();
  await expect(p2.getByRole('region', { name: '套餐 A' }).locator('.value')).toHaveText('2');
  await expect(p2.getByRole('region', { name: '套餐 B' }).locator('.value')).toHaveText('1');
  await c2.close();

  const api = await cook.client.call('GET', `/api/counts?date=${mon}`, undefined, at(mon, '12:00'));
  const sum = api.json.departments.reduce((s: number, d: { total: number }) => s + d.total, 0);
  expect(sum).toBe(api.json.total);
});
