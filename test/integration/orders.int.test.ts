import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, call, dayMenu, makeUser, plusDays, randomMonday, setupEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let cook: { cookie: string };
beforeAll(async () => {
  env = await setupEnv();
  cook = await makeUser(env, 'canteen', null);
});
afterAll(async () => { await env?.close(); });

async function weekWithMenu(skip: number[] = [], now?: string): Promise<string> {
  const mon = randomMonday();
  const days = [0, 1, 2, 3, 4].filter((i) => !skip.includes(i)).map((i) => dayMenu(plusDays(mon, i), `A菜${i}`, `B菜${i}`, false, i % 2 === 1));
  const r = await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: now ?? at(plusDays(mon, -3), '15:00'), body: { weekStart: mon, days } });
  expect(r.statusCode).toBe(200);
  return mon;
}

const view = async (cookie: string, mon: string, now: string) =>
  (await call(env, 'GET', `/api/orders/week?start=${mon}`, { cookie, now })).json();

describe('订一周（AC2、AC3、FR-030～FR-033）', () => {
  it('一次提交保存；再打开一致；没菜单的日子不能订；保存结果汇总', async () => {
    const mon = await weekWithMenu([4]);
    const u = await makeUser(env);
    const now = at(plusDays(mon, -3), '16:00');
    const r = await call(env, 'PUT', '/api/orders/week', {
      cookie: u.cookie, now,
      body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }, { date: plusDays(mon, 1), choice: 'A' }, { date: plusDays(mon, 2), choice: 'NONE' }, { date: plusDays(mon, 4), choice: 'A' }] },
    });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j.saved).toEqual([mon, plusDays(mon, 1), plusDays(mon, 2)]);
    expect(j.rejected).toEqual([{ date: plusDays(mon, 4), reason: 'NO_MENU', currentChoice: null, currentDishName: null }]);
    expect(j.summary).toEqual({ A: 1, B: 1, NONE: 1, unselected: [plusDays(mon, 3)] });
    const v = await view(u.cookie, mon, now);
    expect(v.menuReleased).toBe(true);
    expect(v.days.map((d: { myChoice: string | null }) => d.myChoice)).toEqual(['B', 'A', 'NONE', null, null]);
    expect(v.days[4]).toMatchObject({ menu: 'none', a: null });
    expect(v.days[1]).toMatchObject({ menu: 'open', b: { name: 'B菜1', spicy: true } });
    // 重复提交结果不变（SEC-006）
    const again = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now, body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }] } });
    expect(again.json().week.days[0].myChoice).toBe('B');
  });

  it('一周都还没选也能保存（提交 0 天）', async () => {
    const mon = await weekWithMenu();
    const u = await makeUser(env);
    const r = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(plusDays(mon, -3), '16:00'), body: { weekStart: mon, choices: [] } });
    expect(r.json().summary.unselected).toHaveLength(5);
  });

  it('weeks：本周、下周总在；更后面有菜单的周也出现', async () => {
    const mon = await weekWithMenu();
    const u = await makeUser(env);
    const r = await call(env, 'GET', '/api/orders/weeks', { cookie: u.cookie, now: at(plusDays(mon, -17), '12:00') });
    // 同一 schema 里其他用例也可能在更晚的周放了菜单，那些周同样合法地出现在后面
    const ws = r.json().weeks.map((w: { weekStart: string; kind: string }) => [w.weekStart, w.kind]);
    expect(ws.slice(0, 2)).toEqual([[plusDays(mon, -21), 'this'], [plusDays(mon, -14), 'next']]);
    expect(ws).toContainEqual([mon, 'later']);
    expect(ws.slice(2).every((w: string[]) => w[1] === 'later' && w[0] > plusDays(mon, -14))).toBe(true);
    const empty = await view(u.cookie, plusDays(mon, 7), at(plusDays(mon, 3), '12:00'));
    expect(empty.menuReleased).toBe(false);
  });

  it('参数：start 早于本周或不是周一 400', async () => {
    const mon = randomMonday();
    const u = await makeUser(env);
    const r = await call(env, 'GET', `/api/orders/week?start=${plusDays(mon, -7)}`, { cookie: u.cookie, now: at(mon, '08:00') });
    expect(r.json().error).toMatchObject({ code: 'INVALID_PARAMETER', param: 'start', reason: 'OUT_OF_RANGE' });
    const bad = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, body: { weekStart: mon, choices: [{ date: mon, choice: 'C' }] } });
    expect(bad.json().error).toMatchObject({ code: 'INVALID_BODY', field: 'choices[0].choice', reason: 'NOT_ALLOWED_VALUE' });
  });
});

describe('9:30 截止（AC4、FR-034～FR-036、R17）', () => {
  it('9:30 前可改为另一套餐、不吃；9:30 起拒绝且保持原选择，其他日子照常保存', async () => {
    const mon = await weekWithMenu();
    const u = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '07:00'), body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }, { date: plusDays(mon, 1), choice: 'A' }] } });
    const before = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '09:29'), body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }] } });
    expect(before.json().saved).toEqual([mon]);
    const cancel = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '09:29'), body: { weekStart: mon, choices: [{ date: mon, choice: 'NONE' }] } });
    expect(cancel.json().week.days[0].myChoice).toBe('NONE');
    await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '09:29'), body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }] } });
    const late = await call(env, 'PUT', '/api/orders/week', {
      cookie: u.cookie, now: at(mon, '09:30'),
      body: { weekStart: mon, choices: [{ date: mon, choice: 'NONE' }, { date: plusDays(mon, 1), choice: 'B' }] },
    });
    const j = late.json();
    expect(j.rejected).toEqual([{ date: mon, reason: 'DEADLINE_PASSED', currentChoice: 'A', currentDishName: 'A菜0' }]);
    expect(j.saved).toEqual([plusDays(mon, 1)]);
    expect(j.week.days[0]).toMatchObject({ myChoice: 'A', deadlinePassed: true, isToday: true });
  });
});

describe('菜单有调整（AC6、FR-040、T-12）', () => {
  it('只标在订了被改套餐的人；重新提交这一天后标记消失；只提交另一天时标记仍在', async () => {
    const mon = await weekWithMenu();
    const [ua, ub, un] = [await makeUser(env), await makeUser(env), await makeUser(env)];
    const t = at(plusDays(mon, -2), '10:00');
    const both = [{ date: mon, choice: 'A' }, { date: plusDays(mon, 1), choice: 'A' }];
    await call(env, 'PUT', '/api/orders/week', { cookie: ua.cookie, now: t, body: { weekStart: mon, choices: both } });
    await call(env, 'PUT', '/api/orders/week', { cookie: ub.cookie, now: t, body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }] } });
    await call(env, 'PUT', '/api/orders/week', { cookie: un.cookie, now: t, body: { weekStart: mon, choices: [{ date: mon, choice: 'NONE' }] } });
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: t, body: { weekStart: mon, days: [dayMenu(mon, '土豆烧排骨饭', 'B菜0')] } });
    const va = await view(ua.cookie, mon, t);
    expect(va.days[0]).toMatchObject({ a: { name: '土豆烧排骨饭' }, adjusted: { package: 'A', originalName: 'A菜0', originalSpicy: false } });
    expect((await view(ub.cookie, mon, t)).days[0].adjusted).toBeNull();
    expect((await view(un.cookie, mon, t)).days[0].adjusted).toBeNull();
    // 只提交另一天：标记仍在
    await call(env, 'PUT', '/api/orders/week', { cookie: ua.cookie, now: t, body: { weekStart: mon, choices: [{ date: plusDays(mon, 1), choice: 'A' }] } });
    expect((await view(ua.cookie, mon, t)).days[0].adjusted).not.toBeNull();
    // 重新提交这一天：标记消失
    await call(env, 'PUT', '/api/orders/week', { cookie: ua.cookie, now: t, body: { weekStart: mon, choices: both } });
    expect((await view(ua.cookie, mon, t)).days[0].adjusted).toBeNull();
  });
});

describe('撤掉整天菜单（AC15 员工一侧、A-17）', () => {
  it('订了的员工看到当天不开餐与作废的套餐；不能再订；重新放出后显示还没选', async () => {
    const mon = await weekWithMenu();
    const u = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '07:00'), body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }] } });
    await call(env, 'POST', `/api/menus/${mon}/withdraw`, { cookie: cook.cookie, now: at(mon, '08:00') });
    const v = await view(u.cookie, mon, at(mon, '08:01'));
    expect(v.days[0]).toMatchObject({ menu: 'withdrawn', myChoice: null, voidedChoice: 'B' });
    const r = await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '08:02'), body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }] } });
    expect(r.json().rejected[0]).toMatchObject({ date: mon, reason: 'NO_MENU' });
    await call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now: at(mon, '08:10'), body: { weekStart: mon, days: [dayMenu(mon, '新A', '新B')] } });
    const v2 = await view(u.cookie, mon, at(mon, '08:11'));
    expect(v2.days[0]).toMatchObject({ menu: 'open', myChoice: null, voidedChoice: null });
  });
});

describe('并发：停用与订单提交（T-16）', () => {
  it('停用之后不会再有该账号的 A/B 订单计入份数', async () => {
    const mon = await weekWithMenu();
    const dept = '并发部' + Date.now();
    for (let round = 0; round < 5; round++) {
      const u = await makeUser(env, 'employee', dept);
      const now = at(mon, '08:00');
      const submit = call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now, body: { weekStart: mon, choices: [{ date: mon, choice: 'A' }] } });
      const disable = call(env, 'POST', `/api/accounts/${u.id}/disable`, { cookie: env.adminCookie, now });
      await Promise.all([submit, disable]);
    }
    const r = await env.pool.query(
      `select count(*)::int as n from orders o join accounts a on a.id = o.account_id where a.department = $1 and o.choice in ('A','B')`,
      [dept],
    );
    expect(r.rows[0].n).toBe(0);
  });
});
