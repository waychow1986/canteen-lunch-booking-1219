import { describe, it, expect } from 'vitest';
import { computeDayView, adjustedFor } from './dayview.js';
import type { MenuRow, OrderRow } from '../lib/types.js';

const NOW = new Date('2026-12-24T09:12:00+08:00');

function menu(p: Partial<MenuRow> = {}): MenuRow {
  return {
    day: '2026-12-28', status: 'published', a_name: '黄焖鸡米饭', b_name: '剁椒鱼块饭', a_spicy: false, b_spicy: true,
    generation: 1, published_at: NOW, updated_at: NOW, withdrawn_at: null, voided_count: 0, ...p,
  };
}
function order(p: Partial<OrderRow> = {}): OrderRow {
  return { account_id: '1', day: '2026-12-28', choice: 'A', generation: 1, seen_name: '黄焖鸡米饭', seen_spicy: false, updated_at: NOW, ...p };
}

describe('DayView（6.2）', () => {
  it('没有菜单或保存为不开餐 → none，myChoice null（AC2）', () => {
    expect(computeDayView('2026-12-28', null, order(), NOW)).toMatchObject({ menu: 'none', myChoice: null, a: null });
    expect(computeDayView('2026-12-28', menu({ status: 'closed', a_name: null, b_name: null }), null, NOW)).toMatchObject({ menu: 'none' });
  });
  it('已放：菜名、辣标记与本人的选择（AC1、AC3）', () => {
    const v = computeDayView('2026-12-28', menu(), order({ choice: 'B', seen_name: '剁椒鱼块饭', seen_spicy: true }), NOW);
    expect(v).toMatchObject({ menu: 'open', a: { name: '黄焖鸡米饭', spicy: false }, b: { name: '剁椒鱼块饭', spicy: true }, myChoice: 'B', adjusted: null });
    expect(v.deadline).toBe('2026-12-28T09:30:00+08:00');
    expect(v.deadlinePassed).toBe(false);
    expect(v.weekday).toBe(1);
  });
  it('还没选 → null', () => {
    expect(computeDayView('2026-12-28', menu(), null, NOW).myChoice).toBeNull();
  });
  it('撤掉：menu withdrawn，原订同代 A/B 显示 voidedChoice（AC15）', () => {
    const m = menu({ status: 'withdrawn', a_name: null, b_name: null });
    expect(computeDayView('2026-12-28', m, order({ choice: 'B' }), NOW)).toMatchObject({ menu: 'withdrawn', myChoice: null, voidedChoice: 'B' });
    expect(computeDayView('2026-12-28', m, order({ choice: 'NONE' }), NOW).voidedChoice).toBeNull();
  });
  it('撤掉后重放：旧代订单显示为还没选（A-17）', () => {
    expect(computeDayView('2026-12-28', menu({ generation: 2 }), order({ generation: 1 }), NOW).myChoice).toBeNull();
  });
  it('菜单有调整：只标在订了被改套餐的人（AC6）', () => {
    const m = menu({ a_name: '土豆烧排骨饭' });
    const v = computeDayView('2026-12-28', m, order({ choice: 'A', seen_name: '糖醋排骨饭' }), NOW);
    expect(v.adjusted).toEqual({ package: 'A', originalName: '糖醋排骨饭', originalSpicy: false });
    expect(computeDayView('2026-12-28', m, order({ choice: 'B', seen_name: '剁椒鱼块饭', seen_spicy: true }), NOW).adjusted).toBeNull();
    expect(computeDayView('2026-12-28', m, order({ choice: 'NONE', seen_name: null, seen_spicy: null }), NOW).adjusted).toBeNull();
  });
  it('只改辣标记也算调整', () => {
    expect(adjustedFor(menu({ a_spicy: true }), order())).toMatchObject({ package: 'A' });
  });
  it('已截止：deadlinePassed，myChoice 为截止时的选择（AC4）', () => {
    const v = computeDayView('2026-12-24', menu({ day: '2026-12-24' }), order({ day: '2026-12-24' }), new Date('2026-12-24T09:30:00+08:00'));
    expect(v).toMatchObject({ deadlinePassed: true, isToday: true, myChoice: 'A' });
  });
});
