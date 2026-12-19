import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyError } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import type pg from 'pg';
import { ApiError } from './lib/errors.js';
import { loggerOptions, stripQuery, type DestinationStream } from './lib/log.js';
import { resolveNow } from './plugins/test-clock.js';
import type { AccountRow } from './lib/types.js';
import authRoutes from './routes/auth.js';
import menuRoutes from './routes/menus.js';
import orderRoutes from './routes/orders.js';
import countRoutes from './routes/counts.js';
import exportRoutes from './routes/exports.js';
import accountRoutes from './routes/accounts.js';
import importRoutes from './routes/imports.js';

export interface AppContext {
  pool: pg.Pool;
  testHooksToken?: string;
  publicUrl?: string;
}

declare module 'fastify' {
  interface FastifyInstance { ctx: AppContext }
  interface FastifyRequest {
    now: Date;
    account?: AccountRow | null;
    sessionHash?: Buffer | null;
  }
}

export const UPLOAD_LIMIT_BYTES = 10 * 1024 * 1024; // T-13

function webRoot(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const p of [path.join(here, '../web'), path.join(here, '../dist/web'), path.join(here, '../../dist/web')]) {
    if (existsSync(path.join(p, 'index.html')) && existsSync(path.join(p, 'assets'))) return p;
  }
  return null;
}

function originAllowed(origin: string, hosts: (string | undefined)[]): boolean {
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  return hosts.some((h) => h && h.toLowerCase() === host.toLowerCase());
}

export async function buildApp(ctx: AppContext, opts: { logStream?: DestinationStream } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(opts.logStream),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });
  app.decorate('ctx', ctx);
  app.decorateRequest('now', undefined as unknown as Date);

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: UPLOAD_LIMIT_BYTES, files: 1, fields: 5 } });

  app.addHook('onRequest', async (req) => {
    req.now = resolveNow(req, ctx.testHooksToken);
    // T-14：改数据的接口检查 Origin
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.url.startsWith('/api/')) {
      const origin = req.headers.origin;
      if (origin !== undefined) {
        const xfh = req.headers['x-forwarded-host'];
        const pub = ctx.publicUrl ? safeHost(ctx.publicUrl) : undefined;
        if (!originAllowed(origin, [req.headers.host, typeof xfh === 'string' ? xfh.split(',')[0].trim() : undefined, pub])) {
          throw new ApiError(403, { code: 'FORBIDDEN_ORIGIN', message: '请求来源不对' });
        }
      }
    }
  });

  app.setErrorHandler((err: FastifyError | ApiError, req, reply) => {
    if (err instanceof ApiError) {
      req.log.info({ code: err.body.code }, 'request rejected');
      return reply.status(err.status).send({ error: err.body });
    }
    const sc = (err as FastifyError).statusCode;
    if (sc && sc >= 400 && sc < 500) {
      const fcode = (err as FastifyError).code;
      let body: ApiError['body'];
      let status = 400;
      if (fcode === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || fcode === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
        status = 415;
        body = { code: 'UNSUPPORTED_MEDIA_TYPE', message: '请求的内容类型不对' };
      } else if (fcode === 'FST_ERR_CTP_BODY_TOO_LARGE') {
        status = 413;
        body = { code: 'BODY_TOO_LARGE', message: '请求内容太大' };
      } else {
        body = { code: 'INVALID_BODY', message: '请求内容格式不对' };
      }
      req.log.info({ code: body.code }, 'request rejected');
      return reply.status(status).send({ error: body });
    }
    req.log.error({ err }, 'unexpected error');
    return reply.status(500).send({ error: { code: 'INTERNAL_ERROR', message: '系统出错了，请稍后再试' } });
  });

  const root = webRoot();
  if (root) {
    await app.register(fastifyStatic, {
      root,
      wildcard: true,
      index: false,
      // 目录路径（/、/assets/ 等）不交给静态文件处理（否则回 403，被统一错误处理当成 400），
      // 转给下面的找不到处理：页面路径回 index.html，/assets/ 下回 404。
      allowedPath: (pathName) => !pathName.endsWith('/') && !isDirectory(path.join(root, decodeURIComponentSafe(pathName))),
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.header('cache-control', 'public, max-age=31536000, immutable');
        else res.header('cache-control', 'no-cache');
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    req.log.info({ method: req.method, path: stripQuery(req.url) }, 'route not found');
    const p = stripQuery(req.url);
    if (p.startsWith('/api/') || p === '/api' || p.startsWith('/assets/') || (req.method !== 'GET' && req.method !== 'HEAD')) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '找不到要访问的内容' } });
    }
    if (root) return reply.header('cache-control', 'no-cache').sendFile('index.html');
    return reply.type('text/html; charset=utf-8').send('<!doctype html><title>午餐预订</title><p>前端尚未构建</p>');
  });

  app.get('/healthz', async (_req, reply) => {
    try {
      await ctx.pool.query({ text: 'select 1', query_timeout: 2000 } as pg.QueryConfig);
      return { status: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'unavailable' });
    }
  });

  await app.register(authRoutes);
  await app.register(menuRoutes);
  await app.register(orderRoutes);
  await app.register(countRoutes);
  await app.register(exportRoutes);
  await app.register(accountRoutes);
  await app.register(importRoutes);

  return app;
}

function safeHost(u: string): string | undefined {
  try {
    return new URL(u).host;
  } catch {
    return undefined;
  }
}

function isDirectory(p: string): boolean {
  return statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
