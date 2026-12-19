import type { Choice } from './api';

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

export interface OrderWeek {
  weekStart: string;
  weekEnd: string;
  now: string;
  menuReleased: boolean;
  days: DayView[];
}

export interface WeekRef { weekStart: string; weekEnd: string; kind: 'this' | 'next' | 'later' }

export interface SaveResult {
  saved: string[];
  rejected: { date: string; reason: 'DEADLINE_PASSED' | 'NO_MENU'; currentChoice: Choice | null; currentDishName: string | null }[];
  summary: { A: number; B: number; NONE: number; unselected: string[] };
  week: OrderWeek;
}
