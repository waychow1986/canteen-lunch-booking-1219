import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, call, dayMenu, makeUser, plusDays, randomMonday, setupEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let cook: { cookie: string };
beforeAll(async () => {
  env = await setupEnv();
  cook = await makeUser(env, 'canteen', null);
});
afterAll(async () => { await env?.close(); });

const put = (mon: string, days: unknown[], now: string) =>
  call(env, 'PUT', '/api/menus/week', { cookie: cook.cookie, now, body: { weekStart: mon, days } });

describe('放菜单（AC1、AC-104、FR-021、FR-022）', () => {
  it('保存即放出；A、B 都空的日子为不开餐；没提交的日子为未放', async () => {
    const mon = randomMonday();
    const r = await put(mon, [dayMenu(mon, '黄焖鸡米饭', '剁椒鱼块饭', false, true), dayMenu(plusDays(mon, 4), '', '')], at(plusDays(mon, -3), '15:00'));
    expect(r.statusCode).toBe(200);
    expect(r.json().saved).toEqual([mon, plusDays(mon, 4)]);
    const w = r.json().week;
    expect(w.published).toBe(true);
    expect(w.days.map((d: { status: string }) => d.status)).toEqual(['published', 'unpublished', 'unpublished', 'unpublished', 'closed']);
    expect(w.days[0]).toMatchObject({ a: { name: '黄焖鸡米饭', spicy: false }, b: { name: '剁椒鱼块饭', spicy: true }, orderedCounts: { A: 0, B: 0 } });
  });

  it('只填一个菜名：整次不保存，指出哪天缺哪个', async () => {
    const mon = randomMonday();
    const r = await put(mon, [dayMenu(mon, 'x', 'y'), dayMenu(plusDays(mon, 2), '西红柿炒蛋饭', '  ')], at(plusDays(mon, -3), '15:00'));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatchObject({ code: 'MENU_INCOMPLETE', details: [{ date: plusDays(mon, 2), missing: 'B' }] });
    const w = await call(env, 'GET', `/api/menus/week?start=${mon}`, { cookie: cook.cookie });
    expect(w.json().published).toBe(false);
  });

  it('参数与请求体校验', async () => {
    const mon = randomMonday();
    expect((await call(env, 'GET', `/api/menus/week?start=${plusDays(mon, 1)}`, { cookie: cook.cookie })).json().error).toMatchObject({ param: 'start', reason: 'OUT_OF_RANGE' });
    expect((await call(env, 'GET', '/api/menus/week?start=2030-13-01', { cookie: cook.cookie })).json().error).toMatchObject({ param: 'start', reason: 'INVALID_FORMAT' });
    expect((await call(env, 'GET', '/api/menus/week', { cookie: cook.cookie })).json().error).toMatchObject({ param: 'start', reason: 'MISSING' });
    const r = await put(mon, [dayMenu(plusDays(mon, 7), 'a', 'b')], at(mon, '08:00'));
    expect(r.json().error).toMatchObject({ code: 'INVALID_BODY', field: 'days[0].date', reason: 'OUT_OF_RANGE' });
  });
});

describe('改菜与撤掉（AC6、AC15、FR-024～FR-028、R18）', () => {
  it('改菜确认框人数 = 订了这一套餐的人数', async () => {
    const mon = randomMonday();
    await put(mon, [dayMenu(mon, '糖醋排骨饭', '水煮肉片饭', false, true)], at(mon, '07:00'));
    for (const ch of ['A', 'A', 'B']) {
      const u = await makeUser(env);
      await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '07:10'), body: { weekStart: mon, choices: [{ date: mon, choice: ch }] } });
    }
    const p = await call(env, 'POST', '/api/menus/week/preview', { cookie: cook.cookie, now: at(mon, '08:00'), body: { weekStart: mon, days: [dayMenu(mon, '土豆烧排骨饭', '水煮肉片饭', false, true)] } });
    expect(p.json().changes).toEqual([{ date: mon, package: 'A', oldName: '糖醋排骨饭', newName: '土豆烧排骨饭', oldSpicy: false, newSpicy: false, affectedCount: 2 }]);
    const w = await call(env, 'GET', `/api/menus/week?start=${mon}`, { cookie: cook.cookie, now: at(mon, '08:00') });
    expect(w.json().days[0].orderedCounts).toEqual({ A: 2, B: 1 });
  });

  it('已放出的日子两个都清空：须先撤掉', async () => {
    const mon = randomMonday();
    await put(mon, [dayMenu(mon, 'a', 'b')], at(mon, '07:00'));
    const r = await put(mon, [dayMenu(mon, '', '')], at(mon, '08:00'));
    expect(r.json().error).toMatchObject({ code: 'WITHDRAW_REQUIRED', details: [{ date: mon }] });
  });

  it('9:30 前撤掉：作废订单数、撤掉时间；可以重新放出；9:30 后改与撤都被拒', async () => {
    const mon = randomMonday();
    await put(mon, [dayMenu(mon, 'a', 'b')], at(mon, '07:00'));
    const u = await makeUser(env);
    await call(env, 'PUT', '/api/orders/week', { cookie: u.cookie, now: at(mon, '07:10'), body: { weekStart: mon, choices: [{ date: mon, choice: 'B' }] } });
    const wd = await call(env, 'POST', `/api/menus/${mon}/withdraw`, { cookie: cook.cookie, now: at(mon, '08:00') });
    expect(wd.json()).toEqual({ date: mon, withdrawnAt: at(mon, '08:00'), voidedCount: 1 });
    const w = (await call(env, 'GET', `/api/menus/week?start=${mon}`, { cookie: cook.cookie, now: at(mon, '08:01') })).json();
    expect(w.days[0]).toMatchObject({ status: 'withdrawn', withdrawnAt: at(mon, '08:00'), voidedCount: 1, a: null });
    expect((await call(env, 'POST', `/api/menus/${mon}/withdraw`, { cookie: cook.cookie, now: at(mon, '08:02') })).json().error.code).toBe('NOT_PUBLISHED');
    // 重新放出
    const re = await put(mon, [dayMenu(mon, 'c', 'd')], at(mon, '08:30'));
    expect(re.json().week.days[0]).toMatchObject({ status: 'published', orderedCounts: { A: 0, B: 0 } });
    // 9:30 及以后
    const late = await put(mon, [dayMenu(mon, 'e', 'f'), dayMenu(plusDays(mon, 1), 'g', 'h')], at(mon, '09:30'));
    expect(late.json().rejected).toEqual([{ date: mon, reason: 'DEADLINE_PASSED' }]);
    expect(late.json().saved).toEqual([plusDays(mon, 1)]);
    expect(late.json().week.days[0]).toMatchObject({ a: { name: 'c' }, deadlinePassed: true });
    const lw = await call(env, 'POST', `/api/menus/${mon}/withdraw`, { cookie: cook.cookie, now: at(mon, '09:30') });
    expect(lw.statusCode).toBe(409);
    expect(lw.json().error.code).toBe('DEADLINE_PASSED');
    expect(lw.json().error.message).toContain('已过截止时间 9:30');
  });
});
