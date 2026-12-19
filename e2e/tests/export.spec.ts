// AC8、AC10（停用前已截止的次数仍在）、HT-0001、AC-105、AC-106、AC-107
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { adminClient, addDays, at, browserAt, createUser, dayMenu, dept, disableCreated, freeWeek, order, publish, uiLogin, withdrawWeek, type Client, type TestUser } from '../support/api';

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

/** 找一个整周都在同一个月里的空闲周 */
async function monthWeek(): Promise<string> {
  for (;;) {
    const mon = await freeWeek(cook.client);
    if (mon.slice(0, 7) === addDays(mon, 4).slice(0, 7) && mon.slice(0, 7) === addDays(mon, 7 + 4).slice(0, 7)) {
      const n = await cook.client.call('GET', `/api/menus/week?start=${addDays(mon, 7)}`);
      if (!n.json.published) return mon;
    }
  }
}

async function rows(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: unknown[][] = [];
  wb.worksheets[0].eachRow((r) => out.push((r.values as unknown[]).slice(1)));
  return out;
}

test('导出月度次数：AC8 例子 3 次、停用员工与月中改成食堂管理员的人照常列出、只有四列（AC8、AC10、AC-106、HT-0001）', async ({ browser }) => {
  const w1 = await monthWeek();
  const w2 = addDays(w1, 7);
  weeks.push(w1, w2);
  const pre = at(addDays(w1, -3), '15:00');
  for (const w of [w1, w2]) await publish(cook.client, w, [0, 1, 2, 3, 4].map((i) => dayMenu(addDays(w, i), 'a' + i, 'b' + i)), pre);
  const d = dept('X');
  const zhang = await createUser(admin, { department: d, name: '张晓雨' });
  const sun = await createUser(admin, { department: d, name: '孙浩' });
  const liu = await createUser(admin, { department: d, name: '刘芳' });
  const mover = await createUser(admin, { department: d, name: '改角色' });
  const t = at(addDays(w1, -1), '12:00');
  // 张：w1 周一~周三订着 A/B（周三没来吃，系统不记录），周四订了 A 后 9:30 前取消，周五不吃，w2 周一不吃
  await order(zhang.client, w1, [
    { date: w1, choice: 'A' }, { date: addDays(w1, 1), choice: 'B' }, { date: addDays(w1, 2), choice: 'A' },
    { date: addDays(w1, 3), choice: 'A' }, { date: addDays(w1, 4), choice: 'NONE' }], t);
  await order(zhang.client, w1, [{ date: addDays(w1, 3), choice: 'NONE' }], at(addDays(w1, 3), '09:00'));
  await order(zhang.client, w2, [{ date: w2, choice: 'NONE' }], t);
  await order(sun.client, w1, [{ date: w1, choice: 'A' }, { date: addDays(w1, 1), choice: 'A' }, { date: addDays(w1, 4), choice: 'B' }], t);
  await order(mover.client, w1, [{ date: w1, choice: 'B' }], t);
  await admin.call('POST', `/api/accounts/${sun.id}/disable`, {}, at(addDays(w1, 2), '10:00'));
  await admin.call('PATCH', `/api/accounts/${mover.id}`, { role: 'canteen' }, at(addDays(w1, 2), '10:00'));

  const month = w1.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const nextMonthDay = new Date(Date.UTC(y, m, 2)).toISOString().slice(0, 10);
  const now = at(nextMonthDay, '12:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/export');
  await page.getByLabel('月份').selectOption(month);
  await expect(page.getByText(/个开餐日 · 将导出 \d+ 人/)).toBeVisible();
  await expect(page.getByText('计数口径')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 Excel' }).click()]);
  expect(dl.suggestedFilename()).toBe(`订餐次数_${y}年${m}月.xlsx`);
  const data = await rows(await readFile((await dl.path())!));
  await ctx.close();
  expect(data[0]).toEqual(['工号', '姓名', '部门', '当月次数']);
  expect(data.every((r) => r.length <= 4)).toBe(true);
  const by = Object.fromEntries(data.slice(1).map((r) => [r[0], r]));
  expect(by[zhang.loginId]).toEqual([zhang.loginId, '张晓雨', d, 3]);
  expect(by[sun.loginId]).toEqual([sun.loginId, '孙浩', d, 2]);
  expect(by[liu.loginId]).toEqual([liu.loginId, '刘芳', d, 0]);
  expect(by[mover.loginId]?.[3]).toBe(1);
  expect(by[cook.loginId]).toBeUndefined();
  // 同部门内按工号排序
  const mine = data.slice(1).filter((r) => r[2] === d).map((r) => String(r[0]));
  expect(mine).toEqual([...mine].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true })));
});

test('当月未结束时提示月底重新导出，只计已截止的日子；月份不对不生成文件（AC-105、AC-107）', async ({ browser }) => {
  const w = await monthWeek();
  weeks.push(w);
  await publish(cook.client, w, [0, 1, 2].map((i) => dayMenu(addDays(w, i), 'a', 'b')), at(addDays(w, -3), '15:00'));
  const u = await createUser(admin, { department: dept('C') });
  await order(u.client, w, [0, 1, 2].map((i) => ({ date: addDays(w, i), choice: 'A' as const })), at(addDays(w, -1), '12:00'));
  const now = at(addDays(w, 1), '09:00');
  const ctx = await browserAt(browser, now);
  const page = await ctx.newPage();
  await uiLogin(page, cook.loginId);
  await page.goto('/export');
  const month = w.slice(0, 7);
  await page.getByLabel('月份').selectOption(month);
  await expect(page.getByText(`${Number(month.slice(5))} 月还没结束`)).toBeVisible();
  await expect(page.getByText('月底请重新导出')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 Excel' }).click()]);
  const data = await rows(await readFile((await dl.path())!));
  expect(data.find((r) => r[0] === u.loginId)?.[3]).toBe(1);
  await ctx.close();

  const [y, m] = month.split('-').map(Number);
  const future = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
  const r = await cook.client.call('GET', `/api/exports/monthly?month=${future}`, undefined, now);
  expect(r.status).toBe(400);
  expect(r.json.error).toMatchObject({ code: 'INVALID_PARAMETER', param: 'month', reason: 'OUT_OF_RANGE' });
  expect(r.headers.get('content-type')).toContain('json');
});
