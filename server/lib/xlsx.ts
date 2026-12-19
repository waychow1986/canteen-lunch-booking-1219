// Excel 读写（T-04）：名单解析与行校验、月度导出、初始密码清单、导入模板。
import ExcelJS from 'exceljs';
import { compareLoginId } from './collate.js';

export const MAX_ROWS = 1000;
export const HEADER = ['工号', '姓名', '部门'] as const;

export interface RosterRow {
  rowNumber: number;
  loginId: string | null;
  name: string | null;
  department: string | null;
}

export type ParseResult =
  | { ok: true; rows: RosterRow[] }
  | { ok: false; reason: 'NOT_XLSX' | 'BAD_HEADER' | 'TOO_MANY_ROWS'; rowCount?: number };

export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown; formula?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join('');
    if ('result' in o) return cellText(o.result);
    if ('text' in o) return cellText(o.text);
  }
  return '';
}

function trimmedOrNull(v: unknown): string | null {
  const t = cellText(v).trim();
  return t ? t : null;
}

export async function parseRoster(buf: Buffer, fileName: string): Promise<ParseResult> {
  if (!/\.xlsx$/i.test(fileName)) return { ok: false, reason: 'NOT_XLSX' };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    return { ok: false, reason: 'NOT_XLSX' };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { ok: false, reason: 'BAD_HEADER' };
  const head = ws.getRow(1);
  for (let i = 0; i < 3; i++) {
    if (cellText(head.getCell(i + 1).value).trim() !== HEADER[i]) return { ok: false, reason: 'BAD_HEADER' };
  }
  const rows: RosterRow[] = [];
  let count = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const loginId = trimmedOrNull(row.getCell(1).value);
    const name = trimmedOrNull(row.getCell(2).value);
    const department = trimmedOrNull(row.getCell(3).value);
    if (!loginId && !name && !department) continue; // 完全空白的行忽略（A-14）
    count++;
    if (count > MAX_ROWS) continue;
    rows.push({ rowNumber: r, loginId, name, department });
  }
  if (count > MAX_ROWS) return { ok: false, reason: 'TOO_MANY_ROWS', rowCount: count };
  return { ok: true, rows };
}

export type FailCode = 'MISSING_FIELD' | 'DUPLICATE_EXISTING' | 'DUPLICATE_IN_FILE';
export interface FailedRow extends RosterRow { codes: FailCode[]; reason: string }
export interface ValidRow { rowNumber: number; loginId: string; name: string; department: string }

export function validateRosterRows(
  rows: RosterRow[],
  existing: Map<string, { loginId: string; name: string }>,
): { valid: ValidRow[]; failed: FailedRow[] } {
  const byKey = new Map<string, number[]>();
  for (const r of rows) {
    if (!r.loginId) continue;
    const k = r.loginId.trim().toLowerCase();
    byKey.set(k, [...(byKey.get(k) ?? []), r.rowNumber]);
  }
  const valid: ValidRow[] = [];
  const failed: FailedRow[] = [];
  for (const r of rows) {
    const codes: FailCode[] = [];
    const reasons: string[] = [];
    const missing = [!r.loginId && '工号', !r.name && '姓名', !r.department && '部门'].filter(Boolean);
    if (missing.length) {
      codes.push('MISSING_FIELD');
      reasons.push(`缺少${missing.join('、')}`);
    }
    if (r.loginId) {
      const k = r.loginId.trim().toLowerCase();
      const ex = existing.get(k);
      if (ex) {
        codes.push('DUPLICATE_EXISTING');
        reasons.push(`工号重复：系统中已有账号 ${ex.loginId}（${ex.name}）`);
      }
      const same = byKey.get(k)!;
      if (same.length > 1) {
        codes.push('DUPLICATE_IN_FILE');
        reasons.push(`文件内工号重复（第 ${same.join('、')} 行）`);
      }
    }
    if (codes.length) failed.push({ ...r, codes, reason: reasons.join('；') });
    else valid.push({ rowNumber: r.rowNumber, loginId: r.loginId!, name: r.name!, department: r.department! });
  }
  return { valid, failed };
}

async function toBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function buildExportWorkbook(rows: { loginId: string; name: string; department: string | null; count: number }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('订餐次数');
  ws.columns = [{ width: 14 }, { width: 14 }, { width: 16 }, { width: 10 }];
  ws.addRow(['工号', '姓名', '部门', '当月次数']).font = { bold: true };
  for (const r of rows) {
    const row = ws.addRow([r.loginId, r.name, r.department ?? '', r.count]);
    row.getCell(1).numFmt = '@';
  }
  return toBuffer(wb);
}

export async function buildPasswordList(rows: { loginId: string; name: string; password: string }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('初始密码');
  ws.columns = [{ width: 14 }, { width: 14 }, { width: 16 }];
  ws.addRow(['工号', '姓名', '初始密码']).font = { bold: true };
  for (const r of [...rows].sort((a, b) => compareLoginId(a.loginId, b.loginId))) {
    const row = ws.addRow([r.loginId, r.name, r.password]);
    row.getCell(1).numFmt = '@';
  }
  return toBuffer(wb);
}

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('员工名单');
  ws.columns = [{ width: 14, style: { numFmt: '@' } }, { width: 14 }, { width: 16 }];
  ws.addRow([...HEADER]).font = { bold: true };
  return toBuffer(wb);
}
