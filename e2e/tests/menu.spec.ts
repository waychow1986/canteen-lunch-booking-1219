// AC1、AC-104、AC15（食堂一侧）、FR-024 改菜确认框人数
import { test, expect } from '@playwright/test';
import { adminClient, addDays, at, browserAt, createUser, dayMenu, disableCreated, freeWeek, order, publish, uiLogin, withdrawWeek, type Client, type TestUser } from '../support/api';

let admin: Client;
let cook: TestUser;
const weeks: string[] = [];
test.beforeAll(async () => {
  admin = await adminClient();
  cook = await createUser(admin, { role: 'canteen' });
});
test.afterAll(async () => {
  for (const w of weeks) await withdrawWeek(cook.client, w);
  await disableCreated();
});

const cardName = (d: string) => {
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${d}T00:00:00Z`).getUTCDay()];
  return `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日 ${wd}`;
};

test('放一周菜单：填 A、B 菜名并标辣，保存即放出；员工看到菜名和辣标记；只填一个不能保存；都留空为不开餐（AC1、AC-104）', async ({ browser }) => {
  const mon = await freeWeek(cook.client);
  weeks.push(mon);
  const now = at(addDays(mon, -3), '15:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, cook.loginId);
  await page.goto(`/canteen/menu?week=${mon}`);
  await expect(page.getByText('这一周的菜单还没放出')).toBeVisible();
  for (let i = 0; i < 4; i++) {
    const g = page.getByRole('group', { name: cardName(addDays(mon, i)) });
    await expect(g.getByText('未放')).toBeVisible();
    await g.getByLabel('套餐 A 菜名').fill(`红烧鸡腿饭${i}`);
    await g.getByLabel('套餐 B 菜名').fill(`麻婆豆腐饭${i}`);
    await g.getByLabel('套餐 B 辣').check();
  }
  // 周三只填 A
  await page.getByRole('group', { name: cardName(addDays(mon, 2)) }).getByLabel('套餐 B 菜名').fill('');
  await page.getByRole('button', { name: '保存并放出' }).click();
  await expect(page.getByRole('alert')).toContainText('只填了 A，没有填 B');
  await expect(page.getByRole('group', { name: cardName(addDays(mon, 2)) }).getByText('缺少 B 的菜名')).toBeVisible();
  expect((await cook.client.call('GET', `/api/menus/week?start=${mon}`, undefined, now)).json.published).toBe(false);
  await page.getByRole('group', { name: cardName(addDays(mon, 2)) }).getByLabel('套餐 B 菜名').fill('麻婆豆腐饭2');
  await page.getByRole('button', { name: '保存并放出' }).click();
  for (let i = 0; i < 4; i++) await expect(page.getByRole('group', { name: cardName(addDays(mon, i)) }).getByText('已放')).toBeVisible();
  await expect(page.getByRole('group', { name: cardName(addDays(mon, 4)) }).getByText('不开餐')).toBeVisible();
  await ctx.close();

  const u = await createUser(admin);
  const c2 = await browserAt(browser, at(addDays(mon, -3), '16:00'));
  const p2 = await c2.newPage();
  await uiLogin(p2, u.loginId);
  await p2.goto(`/order?week=${mon}`);
  const g0 = p2.getByRole('group', { name: cardName(mon) });
  await expect(g0.getByRole('radio', { name: '套餐 A 红烧鸡腿饭0' })).toBeVisible();
  await expect(g0.getByRole('radio', { name: '套餐 B 麻婆豆腐饭0 辣' })).toBeVisible();
  await expect(g0.getByText('🌶 辣')).toBeVisible();
  await expect(p2.getByRole('group', { name: cardName(addDays(mon, 4)) }).getByText('不开餐')).toBeVisible();
  await c2.close();
});

test('改菜确认框列出改动与人数；撤掉整天菜单后可重新放出；9:30 后修改与撤销都被拒（AC6、AC15、FR-024～FR-027）', async ({ browser }) => {
  const mon = await freeWeek(cook.client);
  weeks.push(mon);
  await publish(cook.client, mon, [0, 1].map((i) => dayMenu(addDays(mon, i), `糖醋排骨饭${i}`, `水煮肉片饭${i}`, false, true)), at(addDays(mon, -3), '15:00'));
  for (const c of ['A', 'A', 'B'] as const) {
    const u = await createUser(admin);
    await order(u.client, mon, [{ date: mon, choice: c }, { date: addDays(mon, 1), choice: c }], at(addDays(mon, -3), '16:00'));
  }
  const now = at(mon, '08:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, cook.loginId);
  await page.goto(`/canteen/menu?week=${mon}`);
  const g0 = page.getByRole('group', { name: cardName(mon) });
  await expect(g0.getByText('已订 A 2 · B 1')).toBeVisible();
  await g0.getByLabel('套餐 A 菜名').fill('土豆烧排骨饭');
  await page.getByRole('button', { name: '保存修改' }).click();
  const dlg = page.getByRole('dialog', { name: '保存菜单修改' });
  await expect(dlg).toContainText('“糖醋排骨饭0” → “土豆烧排骨饭”');
  await expect(dlg).toContainText('已订这一套餐的 2 人会在自己的订单上看到“菜单有调整”');
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(dlg).toBeHidden();
  await expect(g0.getByLabel('套餐 A 菜名')).toHaveValue('土豆烧排骨饭');

  // 撤掉第二天
  const g1 = page.getByRole('group', { name: cardName(addDays(mon, 1)) });
  await g1.getByRole('button', { name: '撤掉这天菜单' }).click();
  const wd = page.getByRole('dialog', { name: '撤掉整天菜单' });
  await expect(wd).toContainText('这天已有 3 人订餐（A 2、B 1）');
  await wd.getByRole('button', { name: '确认撤掉' }).click();
  await expect(g1.getByText('已撤掉')).toBeVisible();
  await expect(g1).toContainText('原有 3 份订单已作废');
  // 重新放出
  await g1.getByLabel('套餐 A 菜名').fill('新A');
  await g1.getByLabel('套餐 B 菜名').fill('新B');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(g1.getByText('已放')).toBeVisible();
  await expect(g1.getByText('已订 A 0 · B 0')).toBeVisible();
  await ctx.close();

  // 9:12 打开、9:30 才提交：被拒并提示
  const c2 = await browserAt(browser, at(mon, '09:12'));
  const p2 = await c2.newPage();
  await uiLogin(p2, cook.loginId);
  await p2.goto(`/canteen/menu?week=${mon}`);
  await p2.getByRole('group', { name: cardName(mon) }).getByLabel('套餐 B 菜名').fill('改不了');
  await c2.setExtraHTTPHeaders({ 'X-Test-Token': process.env.AIDH_SECRET_TEST_HOOKS_TOKEN!, 'X-Test-Now': at(mon, '09:30') });
  await p2.getByRole('button', { name: '保存修改' }).click();
  const confirm = p2.getByRole('dialog', { name: '保存菜单修改' });
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button', { name: '保存' }).click();
  await expect(p2.getByRole('alert')).toContainText('已过截止时间 9:30，当天菜单不能再修改或撤销，修改没有保存');
  await expect(p2.getByRole('group', { name: cardName(mon) }).getByText('🔒 已截止')).toBeVisible();
  await expect(p2.getByRole('group', { name: cardName(mon) })).toContainText('水煮肉片饭0');
  await c2.close();
  const r = await cook.client.call('POST', `/api/menus/${mon}/withdraw`, {}, at(mon, '09:30'));
  expect(r.status).toBe(409);
  expect(r.json.error.code).toBe('DEADLINE_PASSED');
});
