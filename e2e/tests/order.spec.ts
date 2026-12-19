// AC2、AC3、AC4、AC5、AC6、AC15（员工一侧）
import { test, expect } from '@playwright/test';
import {
  adminClient, addDays, at, browserAt, createUser, dayMenu, disableCreated, expectClock, freeWeek, order, publish, uiLogin, withdrawWeek,
  type Client, type TestUser,
} from '../support/api';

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

async function setupWeek(skipFriday = true): Promise<string> {
  const mon = await freeWeek(cook.client);
  weeks.push(mon);
  const days = [0, 1, 2, 3, 4].filter((i) => !(skipFriday && i === 4))
    .map((i) => dayMenu(addDays(mon, i), `黄焖鸡米饭${i}`, `剁椒鱼块饭${i}`, false, true));
  await publish(cook.client, mon, days, at(addDays(mon, -3), '15:00'));
  return mon;
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const cardName = (d: string) => {
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${d}T00:00:00Z`).getUTCDay()];
  return `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日 ${wd}`;
};

test('一次订好下周并保存；没菜单的日子不开餐；再打开一致；我的订餐显示（AC2、AC3、AC5）', async ({ browser }) => {
  const mon = await setupWeek();
  const u = await createUser(admin);
  const now = at(addDays(mon, -3), '16:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  await expectClock(page, now);
  await expect(page).toHaveURL(/\/order/);
  await page.getByRole('button', { name: new RegExp(`^下周 ${md(mon)}`) }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^下周 ${md(mon)}`) })).toHaveAttribute('aria-pressed', 'true');

  const fri = page.getByRole('group', { name: cardName(addDays(mon, 4)) });
  await expect(fri.getByText('不开餐')).toBeVisible();
  await expect(fri.getByText('食堂没有放这天的菜单，不能订。')).toBeVisible();
  await expect(fri.getByRole('radio')).toHaveCount(0);

  const monCard = page.getByRole('group', { name: cardName(mon) });
  await expect(monCard.getByText('🌶 辣')).toBeVisible();
  await monCard.getByRole('radio', { name: '套餐 B 剁椒鱼块饭0 辣' }).check();
  await page.getByRole('group', { name: cardName(addDays(mon, 1)) }).getByRole('radio', { name: '套餐 A 黄焖鸡米饭1' }).check();
  await page.getByRole('group', { name: cardName(addDays(mon, 2)) }).getByRole('radio', { name: '不吃' }).check();
  await page.getByRole('button', { name: '保存下周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存下周的选择' })).toContainText(`A 1 天、B 1 天、不吃 1 天；${md(addDays(mon, 3))} 还没选（不选按不吃处理）`);

  await page.reload();
  await page.getByRole('button', { name: new RegExp(`^下周 ${md(mon)}`) }).click();
  await expect(page.getByRole('group', { name: cardName(mon) }).getByRole('radio', { name: '套餐 B 剁椒鱼块饭0 辣' })).toBeChecked();
  await expect(page.getByRole('group', { name: cardName(addDays(mon, 1)) }).getByRole('radio', { name: '套餐 A 黄焖鸡米饭1' })).toBeChecked();
  await expect(page.getByRole('group', { name: cardName(addDays(mon, 2)) }).getByRole('radio', { name: '不吃' })).toBeChecked();
  await expect(page.getByRole('group', { name: cardName(addDays(mon, 3)) }).getByRole('radio', { checked: true })).toHaveCount(0);

  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '我的订餐' }).click();
  const next = page.getByRole('region', { name: '下周' });
  const items = next.getByRole('listitem');
  await expect(items.nth(0)).toContainText('剁椒鱼块饭0');
  await expect(items.nth(1)).toContainText('黄焖鸡米饭1');
  await expect(items.nth(2)).toContainText('不吃');
  await expect(items.nth(3)).toContainText('还没选');
  await expect(items.nth(4)).toContainText('不开餐');
  await expect(page.getByText('只显示本周和下周。')).toBeVisible();
  await ctx.close();
});

test('9:30 前可改、可取消；9:30 后不能改，一次提交中过截止的那天被拒、其他照常保存（AC4）', async ({ browser }) => {
  const mon = await setupWeek(false);
  const u = await createUser(admin);
  await order(u.client, mon, [{ date: mon, choice: 'A' }, { date: addDays(mon, 1), choice: 'A' }], at(addDays(mon, -2), '10:00'));

  // 9:12：今天仍可改
  const before = at(mon, '09:12');
  const ctx = await browserAt(browser, before);
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  await expect(page.getByText('今天的订餐 9:30 截止，还剩 18 分钟。')).toBeVisible();
  const today = page.getByRole('group', { name: cardName(mon) });
  await expect(today.getByText('今天 9:30 截止')).toBeVisible();
  await today.getByRole('radio', { name: '套餐 B 剁椒鱼块饭0 辣' }).check();
  await page.getByRole('button', { name: '保存本周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存本周的选择' })).toBeVisible();
  await today.getByRole('radio', { name: '不吃' }).check();
  await page.getByRole('button', { name: '保存本周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存本周的选择' })).toContainText('不吃 1 天');
  await today.getByRole('radio', { name: '套餐 A 黄焖鸡米饭0' }).check();
  await page.getByRole('button', { name: '保存本周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存本周的选择' })).toContainText('A 2 天');
  await ctx.close();

  // 9:12 打开的页面，9:30 才提交：今天被拒，明天照常保存（R17）
  const late = at(mon, '09:30');
  const ctx2 = await browserAt(browser, before);
  const p2 = await ctx2.newPage();
  await uiLogin(p2, u.loginId);
  await p2.getByRole('group', { name: cardName(mon) }).getByRole('radio', { name: '套餐 B 剁椒鱼块饭0 辣' }).check();
  await p2.getByRole('group', { name: cardName(addDays(mon, 1)) }).getByRole('radio', { name: '套餐 B 剁椒鱼块饭1 辣' }).check();
  await ctx2.setExtraHTTPHeaders({ 'X-Test-Token': process.env.AIDH_SECRET_TEST_HOOKS_TOKEN!, 'X-Test-Now': late });
  await p2.getByRole('button', { name: '保存本周选择' }).click();
  const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${mon}T00:00:00Z`).getUTCDay()];
  await expect(p2.getByRole('alert')).toContainText(`${Number(mon.slice(5, 7))} 月 ${Number(mon.slice(8))} 日（${wd}）已过截止时间 9:30，这天的修改没有保存，仍为 A 黄焖鸡米饭0`);
  const card = p2.getByRole('group', { name: cardName(mon) });
  await expect(card.getByText('🔒 已截止')).toBeVisible();
  await expect(card.getByRole('radio')).toHaveCount(0);
  await expect(card).toContainText('黄焖鸡米饭0');
  await expect(p2.getByRole('group', { name: cardName(addDays(mon, 1)) }).getByRole('radio', { name: '套餐 B 剁椒鱼块饭1 辣' })).toBeChecked();
  await ctx2.close();

  // 接口：9:30 及以后新订、修改、取消都不成功
  for (const choice of ['B', 'NONE'] as const) {
    const r = await u.client.call('PUT', '/api/orders/week', { weekStart: mon, choices: [{ date: mon, choice }] }, late);
    expect(r.json.rejected[0]).toMatchObject({ reason: 'DEADLINE_PASSED', currentChoice: 'A' });
  }
});

test('菜单有调整：只标在订了被改套餐的人，显示新菜名与原菜名；重新提交后消失（AC6）', async ({ browser }) => {
  const mon = await setupWeek();
  const [ua, ub] = [await createUser(admin), await createUser(admin)];
  const t = at(addDays(mon, -3), '16:00');
  await order(ua.client, mon, [{ date: mon, choice: 'A' }], t);
  await order(ub.client, mon, [{ date: mon, choice: 'B' }], t);
  await publish(cook.client, mon, [dayMenu(mon, '土豆烧排骨饭', '剁椒鱼块饭0', false, true)], t);

  const ctx = await browserAt(browser, t);
  const page = await ctx.newPage();
  await uiLogin(page, ua.loginId);
  await page.goto(`/order?week=${mon}`);
  const card = page.getByRole('group', { name: cardName(mon) });
  await expect(card.getByText('菜单有调整')).toBeVisible();
  await expect(card).toContainText('你订的 A 由“黄焖鸡米饭0”换成了“土豆烧排骨饭”');
  await page.goto('/my-orders');
  const row = page.getByRole('region', { name: '下周' }).getByRole('listitem').first();
  await expect(row).toContainText('土豆烧排骨饭');
  await expect(row).toContainText('菜单有调整');
  await expect(row).toContainText('原为“黄焖鸡米饭0”');
  // 重新提交这一天后标记消失
  await page.goto(`/order?week=${mon}`);
  await page.getByRole('button', { name: '保存下周选择' }).click();
  await expect(page.getByRole('status').filter({ hasText: '已保存' })).toBeVisible();
  await expect(card.getByText('菜单有调整')).toHaveCount(0);
  await ctx.close();

  const ctx2 = await browserAt(browser, t);
  const p2 = await ctx2.newPage();
  await uiLogin(p2, ub.loginId);
  await p2.goto(`/order?week=${mon}`);
  await expect(p2.getByRole('group', { name: cardName(mon) }).getByText('菜单有调整')).toHaveCount(0);
  await ctx2.close();
});

test('撤掉整天菜单：订了的员工看到当天不开餐、原订作废，不能再订（AC15 员工一侧）', async ({ browser }) => {
  const mon = await setupWeek();
  const u = await createUser(admin);
  await order(u.client, mon, [{ date: addDays(mon, 1), choice: 'B' }], at(addDays(mon, -3), '16:00'));
  const r = await cook.client.call('POST', `/api/menus/${addDays(mon, 1)}/withdraw`, {}, at(mon, '08:00'));
  expect(r.status).toBe(200);
  const now = at(mon, '08:30');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, u.loginId);
  const card = page.getByRole('group', { name: cardName(addDays(mon, 1)) });
  await expect(card.getByText('当天不开餐')).toBeVisible();
  await expect(card).toContainText('食堂已撤掉这天的菜单，你原来订的 B 已作废，不计次数。');
  await expect(card.getByRole('radio')).toHaveCount(0);
  await page.goto('/my-orders');
  await expect(page.getByRole('region', { name: '本周' }).getByRole('listitem').nth(1)).toContainText('当天不开餐');
  await ctx.close();
});
