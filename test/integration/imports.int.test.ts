import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { call, login, setupEnv, uid, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => { env = await setupEnv(); });
afterAll(async () => { await env?.close(); });

export async function makeXlsx(rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('名单');
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function multipart(fileName: string, content: Buffer, field = 'file') {
  const boundary = '----it' + Date.now();
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${fileName}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, content, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

async function upload(fileName: string, content: Buffer, field = 'file') {
  const m = multipart(fileName, content, field);
  return env.app.inject({ method: 'POST', url: '/api/imports', payload: m.payload, headers: { ...m.headers, cookie: env.adminCookie } });
}

describe('名单导入（AC14、AC-108、AC-109、FR-080～FR-084）', () => {
  it('10 行中 2 行有问题：建 8 个并列出 2 行；初始密码清单能登录且须先改密码', async () => {
    const p = uid('I');
    await call(env, 'POST', '/api/accounts', { cookie: env.adminCookie, body: { loginId: `${p}-04`, name: '张晓雨', role: 'employee', department: '研发一部' } });
    const rows: unknown[][] = [['工号', '姓名', '部门']];
    for (let i = 1; i <= 10; i++) rows.push([`${p}-${String(i).padStart(2, '0')}`, `员工${i}`, i === 8 ? null : '研发二部']);
    const r = await upload('员工名单.xlsx', await makeXlsx(rows));
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j).toMatchObject({ totalRows: 10, createdCount: 8, failedCount: 2 });
    expect(j.failedRows).toEqual([
      { rowNumber: 5, loginId: `${p}-04`, name: '员工4', department: '研发二部', codes: ['DUPLICATE_EXISTING'], reason: `工号重复：系统中已有账号 ${p}-04（张晓雨）` },
      { rowNumber: 9, loginId: `${p}-08`, name: '员工8', department: null, codes: ['MISSING_FIELD'], reason: '缺少部门' },
    ]);
    expect(j.passwordList.fileName).toBe('初始密码_8人.xlsx');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(j.passwordList.contentBase64, 'base64') as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('初始密码')!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(['工号', '姓名', '初始密码']);
    expect(ws.rowCount).toBe(9);
    const [loginId, , pw] = (ws.getRow(2).values as string[]).slice(1);
    expect(loginId).toBe(`${p}-01`);
    const c = await login(env, loginId, pw);
    expect((await call(env, 'GET', '/api/me', { cookie: c })).json()).toMatchObject({ role: 'employee', department: '研发二部', mustChangePassword: true });
  });

  it('同一文件内工号重复：这几行都不导入', async () => {
    const p = uid('J');
    const r = await upload('a.xlsx', await makeXlsx([['工号', '姓名', '部门'], [`${p}1`, '甲', '一部'], [`${p}1`, '乙', '一部'], [`${p}2`, '丙', '一部']]));
    expect(r.json()).toMatchObject({ createdCount: 1, failedCount: 2 });
    expect(r.json().failedRows.map((f: { reason: string }) => f.reason)).toEqual(['文件内工号重复（第 2、3 行）', '文件内工号重复（第 2、3 行）']);
  });

  it('不是 .xlsx、表头不对、超过 1000 行：一行都不导入（AC-108）', async () => {
    const p = uid('K');
    const docx = await upload('员工名单.docx', Buffer.from('not excel'));
    expect(docx.statusCode).toBe(400);
    expect(docx.json().error).toMatchObject({ code: 'INVALID_FILE', reason: 'NOT_XLSX', details: { createdCount: 0 } });
    expect(docx.json().error.message).toContain('没有导入任何账号');
    const head = await upload('a.xlsx', await makeXlsx([['姓名', '工号', '部门'], ['x', `${p}1`, 'y']]));
    expect(head.json().error.reason).toBe('BAD_HEADER');
    const many: unknown[][] = [['工号', '姓名', '部门'], ...Array.from({ length: 1001 }, (_, i) => [`${p}-${i}`, '某', '部'])];
    const big = await upload('a.xlsx', await makeXlsx(many));
    expect(big.json().error).toMatchObject({ reason: 'TOO_MANY_ROWS' });
    expect(big.json().error.message).toContain('1001');
    const r = await call(env, 'GET', `/api/accounts?q=${p}`, { cookie: env.adminCookie });
    expect(r.json().total).toBe(0);
  });

  it('超过 10 MB：文件太大（T-13）', async () => {
    const r = await upload('a.xlsx', Buffer.alloc(10 * 1024 * 1024 + 10, 1));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatchObject({ code: 'INVALID_FILE', reason: 'FILE_TOO_LARGE' });
    expect(r.json().error.message).toContain('文件太大（超过 10 MB）');
  });

  it('1000 行导入用时（TR-1、H-03）', async () => {
    const p = uid('L');
    const rows: unknown[][] = [['工号', '姓名', '部门'], ...Array.from({ length: 1000 }, (_, i) => [`${p}-${i}`, `人${i}`, '批量部'])];
    const t = Date.now();
    const r = await upload('a.xlsx', await makeXlsx(rows));
    const ms = Date.now() - t;
    expect(r.json().createdCount).toBe(1000);
    expect(ms).toBeLessThan(60000);
    console.log(`1000 行导入用时 ${ms} ms`);
  });

  it('模板：只有表头', async () => {
    const r = await call(env, 'GET', '/api/imports/template', { cookie: env.adminCookie });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.rawPayload as unknown as ArrayBuffer);
    expect((wb.worksheets[0].getRow(1).values as unknown[]).slice(1)).toEqual(['工号', '姓名', '部门']);
    expect(wb.worksheets[0].rowCount).toBe(1);
  });
});
