import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type pg from 'pg';
import { withTx } from './pool.js';
import { beijingToday, monthOf } from '../lib/time.js';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** 在事务内按文件名顺序执行未执行过的迁移；advisory lock 防止并发执行（T-03）。 */
export async function migrate(pool: pg.Pool, now: Date = new Date()): Promise<void> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  await withTx(pool, async (c) => {
    await c.query('select pg_advisory_xact_lock(724519001)');
    await c.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null)');
    const done = new Set((await c.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      await c.query(await readFile(path.join(MIGRATIONS_DIR, f), 'utf8'));
      await c.query('insert into schema_migrations (name, applied_at) values ($1, $2)', [f, now]);
    }
    await c.query(
      `insert into settings (key, value) values ('system_started_month', $1) on conflict (key) do nothing`,
      [monthOf(beijingToday(now))],
    );
  });
}
