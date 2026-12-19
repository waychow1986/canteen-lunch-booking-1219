// 日志设置（T-09）：只记白名单字段；不记查询内容、请求头、请求体、错误消息原文。
import type { FastifyServerOptions } from 'fastify';

export interface DestinationStream { write(msg: string): void }

export function stripQuery(url: string | undefined): string {
  if (!url) return '';
  const i = url.indexOf('?');
  return i < 0 ? url : url.slice(0, i);
}

/** 错误只留类型、错误码与调用帧（去掉第一行“类型: 消息”）。 */
export function serializeError(err: unknown): { type: string; code?: string; stack?: string } {
  if (!err || typeof err !== 'object') return { type: typeof err };
  const e = err as { constructor?: { name?: string }; code?: unknown; stack?: unknown };
  const out: { type: string; code?: string; stack?: string } = { type: e.constructor?.name ?? 'Error' };
  if (typeof e.code === 'string' || typeof e.code === 'number') out.code = String(e.code);
  if (typeof e.stack === 'string') {
    out.stack = e.stack.split('\n').filter((l) => l.startsWith('    at ')).join('\n');
  }
  return out;
}

export function loggerOptions(stream?: DestinationStream): FastifyServerOptions['logger'] {
  return {
    level: 'info',
    ...(stream ? { stream } : {}),
    formatters: { level: (label: string) => ({ level: label }) },
    serializers: {
      req: (req: { method?: string; url?: string; id?: string }) => ({ method: req.method, path: stripQuery(req.url), reqId: req.id }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
      err: serializeError,
    },
    redact: { paths: ['req.headers.cookie', 'req.headers["x-test-token"]', 'res.headers["set-cookie"]'], remove: true },
  } as unknown as FastifyServerOptions['logger'];
}
