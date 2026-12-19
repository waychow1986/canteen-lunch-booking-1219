import { describe, it, expect } from 'vitest';
import { parseQuery } from './query.js';
import { ApiError } from './errors.js';

function err(fn: () => unknown) {
  try { fn(); } catch (e) { return e as ApiError; }
  throw new Error('没有抛错');
}

describe('查询参数白名单（T-08）', () => {
  const spec = { month: { required: true }, page: { required: false } };
  it('取值', () => {
    expect(parseQuery('/x?month=2026-12', spec)).toEqual({ month: '2026-12' });
  });
  it('缺少、空值、重复、未识别都 400 并指明参数', () => {
    expect(err(() => parseQuery('/x', spec))).toMatchObject({ status: 400, body: { param: 'month', reason: 'MISSING' } });
    expect(err(() => parseQuery('/x?month=', spec))).toMatchObject({ body: { param: 'month', reason: 'EMPTY' } });
    expect(err(() => parseQuery('/x?month=a&month=b', spec))).toMatchObject({ body: { param: 'month', reason: 'DUPLICATE' } });
    expect(err(() => parseQuery('/x?month=a&foo=1', spec))).toMatchObject({ body: { param: 'foo', reason: 'UNKNOWN_PARAMETER' } });
  });
  it('错误体不回显原值', () => {
    const e = err(() => parseQuery('/x?secretvalue=张三', spec));
    expect(JSON.stringify(e.body)).not.toContain('张三');
  });
});
