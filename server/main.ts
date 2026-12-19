import pino from 'pino';
import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { migrate } from './db/migrate.js';
import { buildApp } from './app.js';
import { loggerOptions, serializeError } from './lib/log.js';
import { seedInitialAdmin } from './services/accounts.js';

const bootLog = pino(loggerOptions() as pino.LoggerOptions);

process.on('uncaughtException', (err) => {
  bootLog.fatal({ err: serializeError(err) }, 'uncaught exception');
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  bootLog.fatal({ err: serializeError(err) }, 'uncaught exception');
  process.exit(1);
});

async function main(): Promise<void> {
  let cfg: ReturnType<typeof readConfig>;
  try {
    cfg = readConfig();
  } catch (e) {
    // 消息只含环境变量名，不含取值
    bootLog.fatal({ configError: (e as Error).message }, 'configuration error');
    process.exit(1);
  }
  const pool = createPool(cfg.db);
  pool.on('error', (err) => bootLog.error({ err: serializeError(err) }, 'unexpected error'));
  await migrate(pool);
  const seeded = await seedInitialAdmin(pool, cfg.initialAdminPassword, new Date());
  if (seeded === 'missing-secret') {
    bootLog.fatal('initial admin password is not configured');
    process.exit(1);
  }
  const app = await buildApp({ pool, testHooksToken: cfg.testHooksToken, publicUrl: process.env.AIDH_SERVICE_WEB_PUBLIC_URL });
  const shutdown = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await app.listen({ host: '0.0.0.0', port: cfg.port });
}

main().catch((err) => {
  bootLog.fatal({ err: serializeError(err) }, 'uncaught exception');
  process.exit(1);
});
