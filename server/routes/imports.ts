import type { FastifyInstance } from 'fastify';
import { ApiError } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { generateTemporaryPassword, hashPassword } from '../lib/password.js';
import { buildPasswordList, buildTemplate, MAX_ROWS, parseRoster, validateRosterRows, type FailedRow } from '../lib/xlsx.js';
import { guard } from '../plugins/session.js';
import { withTx } from '../db/pool.js';
import type { AccountRow } from '../lib/types.js';

function badFile(reason: string, message: string): ApiError {
  return new ApiError(400, { code: 'INVALID_FILE', reason, message: `${message}没有导入任何账号。`, details: { createdCount: 0 } });
}

const TOO_LARGE = () => badFile('FILE_TOO_LARGE', '文件太大（超过 10 MB）。');

export default async function importRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;
  const admin = { preHandler: guard(['admin']) };

  app.get('/api/imports/template', admin, async (req, reply) => {
    parseQuery(req.url, {});
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="template.xlsx"; filename*=UTF-8''${encodeURIComponent('员工名单模板.xlsx')}`)
      .send(await buildTemplate());
  });

  app.post('/api/imports', admin, async (req) => {
    parseQuery(req.url, {});
    if (!req.isMultipart()) {
      throw new ApiError(415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: '请用 multipart/form-data 上传文件' });
    }
    let fileName = '';
    let buf: Buffer | null = null;
    let files = 0;
    try {
      for await (const part of req.parts()) {
        if (part.type !== 'file') continue;
        files++;
        if (part.fieldname !== 'file' || files > 1) {
          await part.toBuffer().catch(() => undefined);
          throw badFile('NOT_XLSX', '请只上传一个 .xlsx 文件。');
        }
        fileName = part.filename ?? '';
        buf = await part.toBuffer();
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      const code = (e as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'FST_ERR_CTP_BODY_TOO_LARGE') throw TOO_LARGE();
      if (code === 'FST_FILES_LIMIT') throw badFile('NOT_XLSX', '请只上传一个 .xlsx 文件。');
      throw e;
    }
    if (!buf) throw badFile('NOT_XLSX', '没有收到文件。');

    const parsed = await parseRoster(buf, fileName);
    if (!parsed.ok) {
      if (parsed.reason === 'NOT_XLSX') throw badFile('NOT_XLSX', '只支持 .xlsx 文件。');
      if (parsed.reason === 'BAD_HEADER') throw badFile('BAD_HEADER', '第一行必须是表头：工号、姓名、部门。');
      throw badFile('TOO_MANY_ROWS', `一次最多 ${MAX_ROWS} 行，这个文件有 ${parsed.rowCount} 行。`);
    }
    const keys = parsed.rows.filter((r) => r.loginId).map((r) => r.loginId!.toLowerCase());
    const ex = await pool.query<Pick<AccountRow, 'login_id' | 'login_key' | 'name'>>(
      'select login_id, login_key, name from accounts where login_key = any($1::text[])',
      [keys],
    );
    const existing = new Map(ex.rows.map((a) => [a.login_key, { loginId: a.login_id, name: a.name }]));
    const { valid, failed } = validateRosterRows(parsed.rows, existing);

    // 事务之外先算好哈希，不长时间占用连接（TR-1）
    const prepared = await Promise.all(
      valid.map(async (v) => {
        const password = generateTemporaryPassword();
        return { ...v, password, hash: await hashPassword(password) };
      }),
    );
    const created: typeof prepared = [];
    const raced: FailedRow[] = [];
    await withTx(pool, async (c) => {
      for (const p of prepared) {
        const r = await c.query(
          `insert into accounts (login_id, login_key, name, department, role, password_hash, must_change_password, created_at)
           values ($1, $2, $3, $4, 'employee', $5, true, $6) on conflict (login_key) do nothing returning id`,
          [p.loginId, p.loginId.toLowerCase(), p.name, p.department, p.hash, req.now],
        );
        if (r.rowCount) created.push(p);
        else {
          raced.push({
            rowNumber: p.rowNumber, loginId: p.loginId, name: p.name, department: p.department,
            codes: ['DUPLICATE_EXISTING'], reason: `工号重复：系统中已有账号 ${p.loginId}`,
          });
        }
      }
    });
    const failedRows = [...failed, ...raced].sort((a, b) => a.rowNumber - b.rowNumber);
    const passwordList = created.length
      ? {
          fileName: `初始密码_${created.length}人.xlsx`,
          contentBase64: (await buildPasswordList(created.map((x) => ({ loginId: x.loginId, name: x.name, password: x.password })))).toString('base64'),
        }
      : null;
    return {
      totalRows: parsed.rows.length,
      createdCount: created.length,
      failedCount: failedRows.length,
      failedRows: failedRows.map((f) => ({
        rowNumber: f.rowNumber, loginId: f.loginId, name: f.name, department: f.department, codes: f.codes, reason: f.reason,
      })),
      passwordList,
    };
  });
}
