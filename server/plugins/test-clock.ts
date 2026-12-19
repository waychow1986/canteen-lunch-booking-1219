// 测试时钟（第 7.3 节）：只在服务有 TEST_HOOKS_TOKEN 时生效；只影响这一次请求。
import { timingSafeEqual, createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { ApiError, invalidParam } from '../lib/errors.js';
import { parseOffsetIso } from '../lib/time.js';

function sameSecret(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function resolveNow(req: FastifyRequest, token: string | undefined): Date {
  const real = new Date();
  if (!token) return real;
  const tok = req.headers['x-test-token'];
  const tn = req.headers['x-test-now'];
  if (tok === undefined && tn === undefined) return real;
  if (typeof tok !== 'string' || !sameSecret(tok, token)) {
    throw new ApiError(403, { code: 'TEST_TOKEN_INVALID', message: '测试令牌不对' });
  }
  if (tn === undefined) return real;
  const d = typeof tn === 'string' ? parseOffsetIso(tn) : null;
  if (!d) throw invalidParam('X-Test-Now', 'INVALID_FORMAT', '请求头 X-Test-Now 格式不对');
  return d;
}
