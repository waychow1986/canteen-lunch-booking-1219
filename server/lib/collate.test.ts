import { describe, it, expect } from 'vitest';
import { compareLoginId, compareDepartment } from './collate.js';

describe('排序（T-11）', () => {
  it('工号按数字大小', () => {
    expect(['10', '9', 'A001', '100'].sort(compareLoginId)).toEqual(['9', '10', '100', 'A001']);
  });
  it('部门按中文拼音，空部门排最后', () => {
    expect(['研发部', null, '财务部', '行政部'].sort(compareDepartment)).toEqual(['财务部', '行政部', '研发部', null]);
  });
});
