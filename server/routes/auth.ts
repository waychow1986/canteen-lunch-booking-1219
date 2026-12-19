import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError } from '../lib/errors.js';
import { parseQuery } from '../lib/query.js';
import { checkPasswordPolicy, getDummyHash, hashPassword, verifyPassword } from '../lib/password.js';
import { addDays, beijingToday, toBeijingIso, weekStartOf } from '../lib/time.js';
import type { AccountRow } from '../lib/types.js';
import { clearSessionCookie, createSession, currentAccount, guard, setSessionCookie } from '../plugins/session.js';
import { withTx } from '../db/pool.js';
import { bodyObject, optionalString, requiredRawString } from '../lib/body.js';

export const LOCK_THRESHOLD = 5;
export const LOCK_MINUTES = 15;

export function meOf(a: AccountRow, now: Date) {
  const today = beijingToday(now);
  const ws = weekStartOf(today);
  return {
    id: Number(a.id),
    loginId: a.login_id,
    name: a.name,
    department: a.department,
    role: a.role,
    mustChangePassword: a.must_change_password,
    now: toBeijingIso(now),
    today,
    thisWeekStart: ws,
    nextWeekStart: addDays(ws, 7),
  };
}

const INVALID = () => new ApiError(401, { code: 'INVALID_CREDENTIALS', message: '账号或密码不正确，请重新输入。' });

const LOCKED = (until: Date) => new ApiError(423, {
  code: 'ACCOUNT_LOCKED',
  message: '连续输错 5 次，账号已锁定，请 15 分钟后再试，或联系行政部重置密码。',
  details: { lockedUntil: toBeijingIso(until) },
});

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  const pool = app.ctx.pool;

  app.post('/api/auth/login', async (req, reply) => {
    parseQuery(req.url, {});
    const b = bodyObject(req.body);
    const loginId = requiredRawString(b, 'loginId').trim();
    const password = requiredRawString(b, 'password');
    const now = req.now;
    const r = await pool.query<AccountRow>('select * from accounts where login_key = $1', [loginId.toLowerCase()]);
    const a = r.rows[0];
    if (!a) {
      await verifyPassword(password, await getDummyHash());
      throw INVALID();
    }
    if (a.locked_until && a.locked_until.getTime() > now.getTime()) {
      throw LOCKED(a.locked_until);
    }
    const ok = await verifyPassword(password, a.password_hash);
    if (!ok) {
      // 原子累加（ai-review）：并发输错时以行锁串行，按最新的行计算，不会把次数写回成旧值。
      // 仍在锁定中的不变；锁定已到期的从 0 重新计数；到 5 次时锁定 15 分钟、次数清零。
      await pool.query(
        `with cur as (
           select id, locked_until, case when locked_until is not null then 0 else failed_attempts end + 1 as attempts
             from accounts where id = $1 for update
         )
         update accounts a set
           failed_attempts = case when cur.locked_until > $2 then a.failed_attempts
                                  when cur.attempts >= $3 then 0 else cur.attempts end,
           locked_until = case when cur.locked_until > $2 then a.locked_until
                               when cur.attempts >= $3 then $4::timestamptz else null end
           from cur where a.id = cur.id`,
        [a.id, now, LOCK_THRESHOLD, new Date(now.getTime() + LOCK_MINUTES * 60000)],
      );
      throw INVALID();
    }
    if (a.status === 'disabled') {
      throw new ApiError(403, { code: 'ACCOUNT_DISABLED', message: '该账号已停用，不能登录。如有疑问请联系行政部。' });
    }
    // 读出账号之后、校验密码期间被并发的输错请求锁定的，按锁定处理
    const cleared = await pool.query<{ locked_until: Date | null }>(
      `update accounts set failed_attempts = 0, locked_until = null
        where id = $1 and (locked_until is null or locked_until <= $2)`,
      [a.id, now],
    );
    if (cleared.rowCount === 0) {
      const l = await pool.query<{ locked_until: Date }>('select locked_until from accounts where id = $1', [a.id]);
      throw LOCKED(l.rows[0].locked_until);
    }
    const token = await createSession(pool, a.id, now);
    setSessionCookie(reply, token);
    return { account: meOf({ ...a, failed_attempts: 0, locked_until: null }, now) };
  });

  app.post('/api/auth/logout', async (req: FastifyRequest, reply) => {
    parseQuery(req.url, {});
    await guard('any', { allowMustChange: true })(req).catch(() => undefined);
    if (req.sessionHash) await pool.query('delete from sessions where token_hash = $1', [req.sessionHash]);
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.get('/api/me', { preHandler: guard('any', { allowMustChange: true }) }, async (req) => {
    parseQuery(req.url, {});
    return meOf(currentAccount(req), req.now);
  });

  app.put('/api/me/password', { preHandler: guard('any', { allowMustChange: true }) }, async (req) => {
    parseQuery(req.url, {});
    const a = currentAccount(req);
    const b = bodyObject(req.body);
    const currentPassword = optionalString(b, 'currentPassword');
    const newPassword = optionalString(b, 'newPassword') ?? '';
    const confirmPassword = optionalString(b, 'confirmPassword') ?? '';
    const details: { field: string; reason: string }[] = [];
    if (!a.must_change_password) {
      if (!currentPassword) details.push({ field: 'currentPassword', reason: 'REQUIRED' });
      else if (!(await verifyPassword(currentPassword, a.password_hash))) details.push({ field: 'currentPassword', reason: 'CURRENT_PASSWORD_WRONG' });
    }
    if (!newPassword) details.push({ field: 'newPassword', reason: 'REQUIRED' });
    else if (!checkPasswordPolicy(newPassword)) details.push({ field: 'newPassword', reason: 'PASSWORD_POLICY' });
    if (!confirmPassword) details.push({ field: 'confirmPassword', reason: 'REQUIRED' });
    else if (newPassword !== confirmPassword) details.push({ field: 'confirmPassword', reason: 'PASSWORD_MISMATCH' });
    if (details.length) {
      throw new ApiError(400, { code: 'PASSWORD_INVALID', message: '密码没有保存，请按提示修改。', details });
    }
    const hash = await hashPassword(newPassword);
    const updated = await withTx(pool, async (c) => {
      const u = await c.query<AccountRow>(
        'update accounts set password_hash = $2, must_change_password = false, failed_attempts = 0, locked_until = null where id = $1 returning *',
        [a.id, hash],
      );
      await c.query('delete from sessions where account_id = $1 and token_hash <> $2', [a.id, req.sessionHash]);
      return u.rows[0];
    });
    return { account: meOf(updated, req.now) };
  });
}
