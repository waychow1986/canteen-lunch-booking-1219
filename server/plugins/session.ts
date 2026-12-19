// 会话与角色检查（T-06、FR-001、FR-003、FR-014）。
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { ApiError, forbidden, unauthenticated } from '../lib/errors.js';
import type { AccountRow, Role } from '../lib/types.js';

export const SESSION_COOKIE = 'lunch_session';

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export async function createSession(db: pg.Pool | pg.PoolClient, accountId: string, now: Date): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query('insert into sessions (token_hash, account_id, created_at) values ($1, $2, $3)', [hashToken(token), accountId, now]);
  return token;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
}

async function loadAccount(req: FastifyRequest): Promise<AccountRow | null> {
  if (req.account !== undefined) return req.account;
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return (req.account = null);
  const hash = hashToken(token);
  const r = await req.server.ctx.pool.query<AccountRow>(
    `select a.* from sessions s join accounts a on a.id = s.account_id where s.token_hash = $1 and a.status = 'active'`,
    [hash],
  );
  req.sessionHash = r.rows[0] ? hash : null;
  return (req.account = r.rows[0] ?? null);
}

/** preHandler：要求登录，并且角色在列表中。mustChangePassword 的账号只能调用 allowMustChange 的接口。 */
export function guard(roles: Role[] | 'any', opts: { allowMustChange?: boolean } = {}) {
  return async (req: FastifyRequest): Promise<void> => {
    const a = await loadAccount(req);
    if (!a) throw unauthenticated();
    if (a.must_change_password && !opts.allowMustChange) {
      throw new ApiError(403, { code: 'PASSWORD_CHANGE_REQUIRED', message: '请先设置新密码' });
    }
    if (roles !== 'any' && !roles.includes(a.role)) throw forbidden();
  };
}

export function currentAccount(req: FastifyRequest): AccountRow {
  if (!req.account) throw unauthenticated();
  return req.account;
}
