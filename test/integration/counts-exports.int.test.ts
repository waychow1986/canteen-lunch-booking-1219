import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { at, call, dayMenu, makeUser, plusDays, setupEnv, uid, type TestEnv } from './helpers.js';

let env: TestEnv;
let cook: { cookie: string; id: number };
beforeAll(async () => {
  env = await setupEnv();
  cook = await makeUser(env, 'canteen', null);
});
afterAll(async () => { await env?.close(); });

const order = (cookie: string, mon: string, now: string, choices: { date: string; choice: string }[]) =>
  call(env, 'PUT', '/api/orders/week', { cookie, now, body: { weekStart: mon, choices } });

describe('份数统计（AC7、AC10、FR-050～FR-055）', () => {
  it('9:30 后 A、B 份数与按部门相加；停用账号未截止订单不计；截止后不再变化', async () => {
    const mon = '2031-03-03';
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(mon, '06:00'), body: { weekStart: mon, days: [dayMenu(mon, '土豆烧排骨饭', '水煮肉片饭', false, true), dayMenu(plusDays(mon, 1), 'x', 'y')] } });
    const d1 = 'D1-' + uid(), d2 = 'D2-' + uid();
    const users = [await makeUser(env, 'employee', d1), await makeUser(env, 'employee', d1), await makeUser(env, 'employee', d2), await makeUser(env, 'admin', d2)];
    const t = at(mon, '07:00');
    await order(users[0].cookie, mon, t, [{ date: mon, choice: 'A' }, { date: plusDays(mon, 1), choice: 'A' }]);
    await order(users[1].cookie, mon, t, [{ date: mon, choice: 'B' }]);
    await order(users[2].cookie, mon, t, [{ date: mon, choice: 'A' }]);
    await order(users[3].cookie, mon, t, [{ date: mon, choice: 'NONE' }]);
    const before = (await call(env, 'GET', `/api/counts?date=${mon}`, { cookie: cook.cookie, now: at(mon, '09:12') })).json();
    expect(before).toMatchObject({ deadlinePassed: false, menu: 'open', total: 3 });
    const after = (await call(env, 'GET', `/api/counts?date=${mon}`, { cookie: cook.cookie, now: at(mon, '09:31') })).json();
    expect(after).toMatchObject({ deadlinePassed: true, a: { name: '土豆烧排骨饭', count: 2 }, b: { name: '水煮肉片饭', spicy: true, count: 1 }, total: 3 });
    const deps = Object.fromEntries(after.departments.map((d: { department: string }) => [d.department, d]));
    expect(deps[d1]).toEqual({ department: d1, A: 1, B: 1, total: 2 });
    expect(deps[d2]).toEqual({ department: d2, A: 1, B: 0, total: 1 });
    expect(after.departments.reduce((s: number, d: { total: number }) => s + d.total, 0)).toBe(after.total);
    expect(after.selectableDates).toHaveLength(10);
    // 截止后停用 users[0]：今天的份数不变，明天的订单取消
    await call(env, 'POST', `/api/accounts/${users[0].id}/disable`, { cookie: env.adminCookie, now: at(mon, '10:00') });
    expect((await call(env, 'GET', `/api/counts?date=${mon}`, { cookie: cook.cookie, now: at(mon, '10:01') })).json().a.count).toBe(2);
    expect((await call(env, 'GET', `/api/counts?date=${plusDays(mon, 1)}`, { cookie: cook.cookie, now: at(mon, '10:01') })).json().a.count).toBe(0);
    // 改部门后按新部门计（FR-054）
    await call(env, 'PATCH', `/api/accounts/${users[2].id}`, { cookie: env.adminCookie, body: { department: d1 } });
    const moved = (await call(env, 'GET', `/api/counts?date=${mon}`, { cookie: cook.cookie, now: at(mon, '10:02') })).json();
    expect(moved.departments.find((d: { department: string }) => d.department === d1)).toMatchObject({ A: 2, B: 1 });
  });

  it('不开餐、撤掉的日子没有份数；日期须在本周、下周', async () => {
    const mon = '2031-03-10';
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(mon, '06:00'), body: { weekStart: mon, days: [dayMenu(mon, 'a', 'b')] } });
    await call(env, 'POST', `/api/menus/${mon}/withdraw`, { cookie: cook.cookie, now: at(mon, '07:00') });
    const w = (await call(env, 'GET', `/api/counts?date=${mon}`, { cookie: cook.cookie, now: at(mon, '10:00') })).json();
    expect(w).toMatchObject({ menu: 'withdrawn', withdrawnAt: at(mon, '07:00'), total: 0, a: null });
    expect((await call(env, 'GET', `/api/counts?date=${plusDays(mon, 1)}`, { cookie: cook.cookie, now: at(mon, '10:00') })).json().menu).toBe('none');
    const far = await call(env, 'GET', `/api/counts?date=${plusDays(mon, 14)}`, { cookie: cook.cookie, now: at(mon, '10:00') });
    expect(far.json().error).toMatchObject({ code: 'INVALID_PARAMETER', param: 'date', reason: 'OUT_OF_RANGE' });
    const sat = await call(env, 'GET', `/api/counts?date=${plusDays(mon, 5)}`, { cookie: cook.cookie, now: at(mon, '10:00') });
    expect(sat.statusCode).toBe(400);
  });
});

async function readXlsx(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('订餐次数')!;
  const rows: unknown[][] = [];
  ws.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
  return rows;
}

describe('月度导出（AC8、AC10、AC-105～AC-107、HT-0001）', () => {
  it('AC8 例子 3 次；停用前次数保留；月中改成食堂管理员且次数大于 0 的也列出；只有四列', async () => {
    // 2031-04：周一 4/7、4/14
    const weeks = ['2031-04-07', '2031-04-14'];
    for (const mon of weeks) {
      await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(plusDays(mon, -3), '12:00'), body: { weekStart: mon, days: [0, 1, 2, 3, 4].map((i) => dayMenu(plusDays(mon, i), 'a', 'b')) } });
    }
    const dept = 'EX-' + uid();
    const zhang = await makeUser(env, 'employee', dept, '张晓雨');
    const sun = await makeUser(env, 'employee', dept, '孙浩');
    const liu = await makeUser(env, 'employee', dept, '刘芳');
    const mover = await makeUser(env, 'employee', dept, '改角色');
    const w1 = weeks[0];
    const pre = at(plusDays(w1, -1), '12:00');
    // 张：3 天订着 A/B（含 1 天没来吃，系统不记录到场）、1 天 9:30 前取消、2 天不吃
    await order(zhang.cookie, w1, pre, [
      { date: w1, choice: 'A' }, { date: plusDays(w1, 1), choice: 'B' }, { date: plusDays(w1, 2), choice: 'A' },
      { date: plusDays(w1, 3), choice: 'A' }, { date: plusDays(w1, 4), choice: 'NONE' },
    ]);
    await order(zhang.cookie, w1, at(plusDays(w1, 3), '09:00'), [{ date: plusDays(w1, 3), choice: 'NONE' }]);
    await order(zhang.cookie, weeks[1], pre, [{ date: weeks[1], choice: 'NONE' }]);
    await order(sun.cookie, w1, pre, [{ date: w1, choice: 'A' }, { date: plusDays(w1, 1), choice: 'A' }, { date: plusDays(w1, 4), choice: 'A' }]);
    await order(mover.cookie, w1, pre, [{ date: w1, choice: 'B' }]);
    // 4/9 10:00 停用孙浩（4/7、4/8 已截止，4/11 被取消）；把 mover 改成食堂管理员
    await call(env, 'POST', `/api/accounts/${sun.id}/disable`, { cookie: env.adminCookie, now: at(plusDays(w1, 2), '10:00') });
    await call(env, 'PATCH', `/api/accounts/${mover.id}`, { cookie: env.adminCookie, now: at(plusDays(w1, 2), '10:00'), body: { role: 'canteen' } });
    void liu;

    const now = '2031-05-02T12:00:00+08:00';
    const months = (await call(env, 'GET', '/api/exports/months', { cookie: cook.cookie, now })).json();
    expect(months.currentMonth).toBe('2031-05');
    expect(months.months).toContain('2031-04');
    const sum = (await call(env, 'GET', '/api/exports/monthly/summary?month=2031-04', { cookie: env.adminCookie, now })).json();
    expect(sum).toMatchObject({ month: '2031-04', isCurrentMonth: false, countedUntil: '2031-04-30', openDays: 10, fileName: '订餐次数_2031年4月.xlsx' });
    const r = await call(env, 'GET', '/api/exports/monthly?month=2031-04', { cookie: cook.cookie, now });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-disposition']).toContain(encodeURIComponent('订餐次数_2031年4月.xlsx'));
    const rows = await readXlsx(r.rawPayload);
    expect(rows[0]).toEqual(['工号', '姓名', '部门', '当月次数']);
    expect(rows.every((x) => x.length <= 4)).toBe(true);
    expect(rows.length - 1).toBe(sum.accountCount);
    const by = Object.fromEntries(rows.slice(1).map((x) => [x[0], x]));
    expect(by[zhang.loginId]).toEqual([zhang.loginId, '张晓雨', dept, 3]);
    expect(by[sun.loginId]).toEqual([sun.loginId, '孙浩', dept, 2]);
    expect(by[liu.loginId]).toEqual([liu.loginId, '刘芳', dept, 0]);
    expect(by[mover.loginId]?.[3]).toBe(1);
    // 次数为 0 的食堂管理员不列出
    expect(rows.some((x) => x[1] === '测试员工' && x[2] === '')).toBe(false);
    // 排序：同部门内按工号
    const mine = rows.slice(1).filter((x) => x[2] === dept).map((x) => x[0] as string);
    expect(mine).toEqual([...mine].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true })));
  });

  it('当月未结束：只计已截止的日子（AC-105）', async () => {
    const mon = '2031-06-02';
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(plusDays(mon, -3), '12:00'), body: { weekStart: mon, days: [0, 1, 2].map((i) => dayMenu(plusDays(mon, i), 'a', 'b')) } });
    const u = await makeUser(env, 'employee', 'CUR-' + uid());
    await order(u.cookie, mon, at(plusDays(mon, -1), '12:00'), [0, 1, 2].map((i) => ({ date: plusDays(mon, i), choice: 'A' })));
    const now = at(plusDays(mon, 1), '09:00');
    const sum = (await call(env, 'GET', '/api/exports/monthly/summary?month=2031-06', { cookie: cook.cookie, now })).json();
    expect(sum).toMatchObject({ isCurrentMonth: true, countedUntil: plusDays(mon, 1), openDays: 1 });
    const rows = await readXlsx((await call(env, 'GET', '/api/exports/monthly?month=2031-06', { cookie: cook.cookie, now })).rawPayload);
    expect(rows.find((x) => x[0] === u.loginId)?.[3]).toBe(1);
  });

  it('9:30 前撤掉有人订的日子且不重新放出：截止后份数为 0，当月导出次数不含这一天（AC15）', async () => {
    // 2031-08：周一 8/4
    const mon = '2031-08-04';
    const tue = plusDays(mon, 1);
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(plusDays(mon, -3), '12:00'), body: { weekStart: mon, days: [dayMenu(mon, 'a', 'b'), dayMenu(tue, 'c', 'd')] } });
    const dept = 'WD-' + uid();
    const u1 = await makeUser(env, 'employee', dept);
    const u2 = await makeUser(env, 'admin', dept);
    await order(u1.cookie, mon, at(plusDays(mon, -1), '12:00'), [{ date: mon, choice: 'A' }, { date: tue, choice: 'A' }]);
    await order(u2.cookie, mon, at(plusDays(mon, -1), '12:00'), [{ date: tue, choice: 'B' }]);
    const wd = await call(env, 'POST', `/api/menus/${tue}/withdraw`, { cookie: cook.cookie, now: at(tue, '08:00') });
    expect(wd.statusCode).toBe(200);
    const c = (await call(env, 'GET', `/api/counts?date=${tue}`, { cookie: cook.cookie, now: at(tue, '09:31') })).json();
    expect(c).toMatchObject({ deadlinePassed: true, total: 0 });
    expect((c.departments ?? []).reduce((s: number, d: { A: number; B: number }) => s + d.A + d.B, 0)).toBe(0);
    const now = '2031-09-01T12:00:00+08:00';
    const rows = await readXlsx((await call(env, 'GET', '/api/exports/monthly?month=2031-08', { cookie: env.adminCookie, now })).rawPayload);
    expect(rows.find((x) => x[0] === u1.loginId)?.[3]).toBe(1);
    expect(rows.find((x) => x[0] === u2.loginId)?.[3]).toBe(0);
  });

  it('月份不合要求 400 并指明 month，不生成文件（AC-107）', async () => {
    const now = '2031-06-03T12:00:00+08:00';
    for (const [qs, reason] of [['month=2031-07', 'OUT_OF_RANGE'], ['month=2025-12', 'OUT_OF_RANGE'], ['month=2031-6', 'INVALID_FORMAT'], ['', 'MISSING'], ['month=', 'EMPTY']]) {
      const r = await call(env, 'GET', `/api/exports/monthly?${qs}`, { cookie: cook.cookie, now });
      expect(r.statusCode, qs).toBe(400);
      expect(r.json().error, qs).toMatchObject({ code: 'INVALID_PARAMETER', param: 'month', reason });
    }
  });
});
