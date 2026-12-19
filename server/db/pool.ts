import pg from 'pg';
import type { DbConfig } from '../config.js';

// date 列按字符串返回（北京时间的日历日），不转成 Date。
pg.types.setTypeParser(1082, (v: string) => v);

export type Pool = pg.Pool;
export type Client = pg.PoolClient;

export function createPool(cfg: DbConfig, schema?: string): pg.Pool {
  return new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.sslMode === 'disable' ? false : cfg.sslMode === 'require' ? { rejectUnauthorized: false } : { rejectUnauthorized: true },
    max: 10,
    ...(schema ? { options: `-c search_path=${schema}` } : {}),
  });
}

export async function withTx<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
