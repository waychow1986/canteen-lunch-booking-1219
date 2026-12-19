// AC14、AC-108、AC-109
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { adminClient, Client, createUser, dept, disableCreated, uiLogin, uniq } from '../support/api';
import { BASE_URL } from '../support/env';

let admin: Client;
const importedPrefixes: string[] = [];
test.beforeAll(async () => { admin = await adminClient(); });
test.afterAll(async () => {
  // 停用导入建出的账号
  for (const p of importedPrefixes) {
    const r = await admin.call('GET', `/api/accounts?q=${encodeURIComponent(p)}&pageSize=100`);
    for (const a of r.json.items ?? []) if (a.status === 'active') await admin.call('POST', `/api/accounts/${a.id}/disable`, {});
  }
  await disableCreated();
});

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('名单');
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('10 行中 2 行有问题：建 8 个并列出 2 行原因；下载初始密码清单，用清单登录后须先设置新密码（AC14、AC-109）', async ({ browser }) => {
  const p = uniq('imp');
  importedPrefixes.push(p);
  const d = dept('imp');
  const existing = await createUser(admin, { name: '张晓雨', department: d });
  const rows: unknown[][] = [['工号', '姓名', '部门']];
  for (let i = 1; i <= 10; i++) rows.push([`${p}-${String(i).padStart(2, '0')}`, `员工${i}`, d]);
  rows[3] = [existing.loginId, '张小雨', d];
  rows[8] = [`${p}-08`, '郑凯', null];
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/admin/import');
  await page.getByLabel('选择名单文件').setInputFiles({ name: '员工名单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await xlsx(rows) });
  await page.getByRole('button', { name: '开始导入' }).click();
  const result = page.getByRole('region', { name: '导入结果' });
  await expect(result).toContainText('文件行数');
  await expect(result.locator('.stat .value')).toHaveText(['10', '8', '2']);
  const table = page.getByRole('table', { name: '未导入的行' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('row').nth(1)).toContainText(`4${existing.loginId}张小雨${d}工号重复：系统中已有账号 ${existing.loginId}（张晓雨）`);
  await expect(table.getByRole('row').nth(2)).toContainText('9');
  await expect(table.getByRole('row').nth(2)).toContainText('缺少部门');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /下载初始密码清单/ }).click()]);
  expect(dl.suggestedFilename()).toBe('初始密码_8人.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await readFile((await dl.path())!)) as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual(['工号', '姓名', '初始密码']);
  expect(ws.rowCount).toBe(9);
  const [loginId, , pw] = (ws.getRow(2).values as string[]).slice(1);
  await ctx.close();

  const c2 = await browser.newContext({ baseURL: BASE_URL });
  const p2 = await c2.newPage();
  await uiLogin(p2, loginId, pw);
  await expect(p2.getByRole('heading', { name: '请先设置新密码' })).toBeVisible();
  await c2.close();
});

test('文件不对：.docx、表头不对、超过 1000 行都一行不导入（AC-108）', async ({ browser }) => {
  const p = uniq('bad');
  importedPrefixes.push(p);
  const ctx = await browser.newContext({ baseURL: BASE_URL });
  const page = await ctx.newPage();
  await uiLogin(page, 'A001');
  await page.goto('/admin/import');
  const files = [
    { name: '员工名单.docx', buffer: Buffer.from('not an excel file'), text: '只支持 .xlsx 文件' },
    { name: '名单.xlsx', buffer: await xlsx([['姓名', '工号', '部门'], ['甲', `${p}-1`, '部']]), text: '第一行必须是表头：工号、姓名、部门' },
    { name: '名单.xlsx', buffer: await xlsx([['工号', '姓名', '部门'], ...Array.from({ length: 1001 }, (_, i) => [`${p}-${i}`, '某', '部'])]), text: '一次最多 1000 行，这个文件有 1001 行' },
  ];
  for (const f of files) {
    await page.getByLabel('选择名单文件').setInputFiles({ name: f.name, mimeType: 'application/octet-stream', buffer: f.buffer });
    await page.getByRole('button', { name: '开始导入' }).click();
    await expect(page.getByRole('alert')).toContainText(f.text);
    await expect(page.getByRole('alert')).toContainText('没有导入任何账号');
  }
  const r = await admin.call('GET', `/api/accounts?q=${encodeURIComponent(p)}`);
  expect(r.json.total).toBe(0);
  await ctx.close();
});
