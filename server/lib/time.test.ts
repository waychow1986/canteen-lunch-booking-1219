import { describe, it, expect } from 'vitest';
import {
  beijingToday, deadlineOf, isDeadlinePassed, weekStartOf, addDays, weekdayOf, toBeijingIso,
  isValidDate, isValidMonth, monthOf, monthRange, lastCountedDay, parseOffsetIso,
} from './time.js';

describe('北京时间与截止（BR-001、A-12）', () => {
  it('UTC 16:00 已是北京时间次日', () => {
    expect(beijingToday(new Date('2026-12-23T16:00:00Z'))).toBe('2026-12-24');
    expect(beijingToday(new Date('2026-12-23T15:59:59Z'))).toBe('2026-12-23');
  });
  it('截止时刻是当天 9:30:00+08:00，等于 9:30 即已截止', () => {
    expect(deadlineOf('2026-12-24').toISOString()).toBe('2026-12-24T01:30:00.000Z');
    expect(isDeadlinePassed('2026-12-24', new Date('2026-12-24T09:29:59.999+08:00'))).toBe(false);
    expect(isDeadlinePassed('2026-12-24', new Date('2026-12-24T09:30:00+08:00'))).toBe(true);
  });
  it('本周周一：周六、周日为刚过去这一周的周一', () => {
    expect(weekStartOf('2026-12-24')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-21')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-26')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-27')).toBe('2026-12-21');
    expect(weekStartOf('2026-12-28')).toBe('2026-12-28');
  });
  it('日期加减与星期', () => {
    expect(addDays('2026-12-28', 4)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -5)).toBe('2026-12-27');
    expect(weekdayOf('2027-01-01')).toBe(5);
    expect(weekdayOf('2026-12-27')).toBe(7);
  });
  it('时刻以 +08:00 输出', () => {
    expect(toBeijingIso(new Date('2026-12-24T01:30:00Z'))).toBe('2026-12-24T09:30:00+08:00');
  });
  it('日期、月份格式校验', () => {
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-1-01')).toBe(false);
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
  });
  it('月份范围与已计入的最后一天（R6）', () => {
    expect(monthOf('2026-12-24')).toBe('2026-12');
    expect(monthRange('2027-02')).toEqual({ first: '2027-02-01', last: '2027-02-28' });
    expect(lastCountedDay(new Date('2026-12-24T09:29:00+08:00'))).toBe('2026-12-23');
    expect(lastCountedDay(new Date('2026-12-24T09:30:00+08:00'))).toBe('2026-12-24');
  });
  it('解析带偏移的 ISO 时刻，没有偏移的不接受', () => {
    expect(parseOffsetIso('2026-12-24T09:30:00+08:00')?.toISOString()).toBe('2026-12-24T01:30:00.000Z');
    expect(parseOffsetIso('2026-12-24T01:30:00Z')?.toISOString()).toBe('2026-12-24T01:30:00.000Z');
    expect(parseOffsetIso('2026-12-24T09:30:00')).toBeNull();
    expect(parseOffsetIso('abc')).toBeNull();
  });
});
