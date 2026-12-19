import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { validateRosterRows, parseRoster, buildExportWorkbook, cellText } from './xlsx.js';
import { shouldList, sortRows, countedRange } from '../services/exports.js';

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('名单');
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('名单行校验（FR-082、R9、A-13）', () => {
  it('缺字段、与已有账号重复、文件内重复（这几行都不导入）', () => {
    const r = validateRosterRows(
      [
        { rowNumber: 2, loginId: '10301', name: '林佳', department: '研发二部' },
        { rowNumber: 3, loginId: '10235', name: '张小雨', department: '研发一部' },
        { rowNumber: 4, loginId: '10309', name: '郑凯', department: null },
        { rowNumber: 5, loginId: 'x1', name: '甲', department: '一部' },
        { rowNumber: 6, loginId: ' X1 ', name: '乙', department: '一部' },
        { rowNumber: 7, loginId: null, name: null, department: '一部' },
      ],
      new Map([['10235', { loginId: '10235', name: '张晓雨' }]]),
    );
    expect(r.valid.map((x) => x.rowNumber)).toEqual([2]);
    const byRow = Object.fromEntries(r.failed.map((f) => [f.rowNumber, f]));
    expect(byRow[3]).toMatchObject({ codes: ['DUPLICATE_EXISTING'], reason: '工号重复：系统中已有账号 10235（张晓雨）' });
    expect(byRow[4]).toMatchObject({ codes: ['MISSING_FIELD'], reason: '缺少部门' });
    expect(byRow[5]).toMatchObject({ codes: ['DUPLICATE_IN_FILE'], reason: '文件内工号重复（第 5、6 行）' });
    expect(byRow[6].reason).toBe('文件内工号重复（第 5、6 行）');
    expect(byRow[7].reason).toBe('缺少工号、姓名');
  });
});

describe('名单文件解析（FR-080、FR-081、A-14）', () => {
  it('数字工号按整数文本读；完全空白的行忽略；表头之后的列忽略', async () => {
    const buf = await xlsx([['工号', '姓名', '部门', '备注'], [10236, ' 赵磊 ', '研发一部', 'x'], [null, null, null], ['10237', '钱多', '销售部']]);
    const r = await parseRoster(buf, '名单.xlsx');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rows).toEqual([
        { rowNumber: 2, loginId: '10236', name: '赵磊', department: '研发一部' },
        { rowNumber: 4, loginId: '10237', name: '钱多', department: '销售部' },
      ]);
    }
  });
  it('表头不对、不是 xlsx、超过 1000 行都整份拒绝', async () => {
    expect(await parseRoster(await xlsx([['姓名', '工号', '部门']]), 'a.xlsx')).toMatchObject({ ok: false, reason: 'BAD_HEADER' });
    expect(await parseRoster(Buffer.from('PK not really'), 'a.xlsx')).toMatchObject({ ok: false, reason: 'NOT_XLSX' });
    expect(await parseRoster(await xlsx([['工号', '姓名', '部门']]), 'a.docx')).toMatchObject({ ok: false, reason: 'NOT_XLSX' });
    const many = [['工号', '姓名', '部门'], ...Array.from({ length: 1001 }, (_, i) => [String(20000 + i), '某', '部'])];
    expect(await parseRoster(await xlsx(many), 'a.xlsx')).toMatchObject({ ok: false, reason: 'TOO_MANY_ROWS', rowCount: 1001 });
  });
  it('cellText 处理富文本与公式结果', () => {
    expect(cellText({ richText: [{ text: '张' }, { text: '三' }] })).toBe('张三');
    expect(cellText({ formula: 'A1', result: 12 })).toBe('12');
    expect(cellText(10235)).toBe('10235');
  });
});

describe('月度导出（FR-061～FR-063、HT-0001）', () => {
  it('列出的人：在用员工、行政全部；停用与食堂管理员次数大于 0 才列', () => {
    expect(shouldList({ role: 'employee', status: 'active', count: 0 })).toBe(true);
    expect(shouldList({ role: 'admin', status: 'active', count: 0 })).toBe(true);
    expect(shouldList({ role: 'employee', status: 'disabled', count: 0 })).toBe(false);
    expect(shouldList({ role: 'employee', status: 'disabled', count: 2 })).toBe(true);
    expect(shouldList({ role: 'canteen', status: 'active', count: 0 })).toBe(false);
    expect(shouldList({ role: 'canteen', status: 'active', count: 1 })).toBe(true);
  });
  it('按部门再按工号排序，无部门的排最后', () => {
    const rows = sortRows([
      { loginId: '20', name: '', department: '研发部', count: 0 },
      { loginId: 'C1', name: '', department: null, count: 1 },
      { loginId: '3', name: '', department: '研发部', count: 0 },
      { loginId: '9', name: '', department: '财务部', count: 0 },
    ]);
    expect(rows.map((r) => r.loginId)).toEqual(['9', '3', '20', 'C1']);
  });
  it('当月未结束只计已截止的日子（R6）', () => {
    expect(countedRange('2026-12', new Date('2026-12-24T09:00:00+08:00'))).toEqual({ first: '2026-12-01', until: '2026-12-23' });
    expect(countedRange('2026-11', new Date('2026-12-24T09:00:00+08:00'))).toEqual({ first: '2026-11-01', until: '2026-11-30' });
  });
  it('导出文件只有四列，工号为文本', async () => {
    const buf = await buildExportWorkbook([{ loginId: '10235', name: '张晓雨', department: '研发一部', count: 3 }]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('订餐次数')!;
    expect(ws.getRow(1).values).toEqual([undefined, '工号', '姓名', '部门', '当月次数']);
    expect(ws.getRow(2).values).toEqual([undefined, '10235', '张晓雨', '研发一部', 3]);
    expect(ws.columnCount).toBe(4);
  });
});
