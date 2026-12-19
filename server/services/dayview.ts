// 员工某天看到的菜单与选择（计划 6.2）。
import { beijingToday, deadlineOf, isDeadlinePassed, toBeijingIso, weekdayOf } from '../lib/time.js';
import type { Choice, MenuRow, OrderRow } from '../lib/types.js';

export interface Dish { name: string; spicy: boolean }

export interface DayView {
  date: string;
  weekday: number;
  isToday: boolean;
  deadline: string;
  deadlinePassed: boolean;
  menu: 'open' | 'none' | 'withdrawn';
  a: Dish | null;
  b: Dish | null;
  myChoice: Choice | null;
  adjusted: { package: 'A' | 'B'; originalName: string; originalSpicy: boolean } | null;
  voidedChoice: 'A' | 'B' | null;
}

export function dishOf(m: MenuRow, pkg: 'A' | 'B'): Dish {
  return pkg === 'A' ? { name: m.a_name ?? '', spicy: m.a_spicy } : { name: m.b_name ?? '', spicy: m.b_spicy };
}

/** 订了 A/B 且所订套餐的（菜名, 辣）与提交时看到的不同 → 菜单有调整。 */
export function adjustedFor(m: MenuRow, o: OrderRow | null): DayView['adjusted'] {
  if (!o || m.status !== 'published' || o.generation !== m.generation) return null;
  if (o.choice !== 'A' && o.choice !== 'B') return null;
  const cur = dishOf(m, o.choice);
  if (o.seen_name === null) return null;
  if (cur.name === o.seen_name && cur.spicy === Boolean(o.seen_spicy)) return null;
  return { package: o.choice, originalName: o.seen_name, originalSpicy: Boolean(o.seen_spicy) };
}

export function computeDayView(date: string, m: MenuRow | null, o: OrderRow | null, now: Date): DayView {
  const base = {
    date,
    weekday: weekdayOf(date),
    isToday: beijingToday(now) === date,
    deadline: toBeijingIso(deadlineOf(date)),
    deadlinePassed: isDeadlinePassed(date, now),
  };
  if (!m || m.status === 'closed') {
    return { ...base, menu: 'none', a: null, b: null, myChoice: null, adjusted: null, voidedChoice: null };
  }
  if (m.status === 'withdrawn') {
    const voided = o && o.generation === m.generation && (o.choice === 'A' || o.choice === 'B') ? o.choice : null;
    return { ...base, menu: 'withdrawn', a: null, b: null, myChoice: null, adjusted: null, voidedChoice: voided };
  }
  const current = o && o.generation === m.generation ? o : null;
  return {
    ...base,
    menu: 'open',
    a: dishOf(m, 'A'),
    b: dishOf(m, 'B'),
    myChoice: current ? current.choice : null,
    adjusted: adjustedFor(m, current),
    voidedChoice: null,
  };
}
