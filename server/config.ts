// 只从注入的环境变量读取依赖与机密（第 9.4 节），不读仓库中的任何连接信息。
export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: 'disable' | 'require' | 'verify-full';
}

export interface AppConfig {
  db: DbConfig;
  initialAdminPassword?: string;
  testHooksToken?: string;
  port: number;
}

export function readDbConfig(env: NodeJS.ProcessEnv = process.env): DbConfig {
  const missing = ['AIDH_DEP_DB_ADDRESS', 'AIDH_DEP_DB_DATABASE', 'AIDH_DEP_DB_USER', 'AIDH_DEP_DB_PASSWORD'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`缺少环境变量：${missing.join('、')}`);
  const address = env.AIDH_DEP_DB_ADDRESS!;
  const i = address.lastIndexOf(':');
  if (i <= 0) throw new Error('AIDH_DEP_DB_ADDRESS 不是“主机:端口”格式');
  const ssl = (env.AIDH_DEP_DB_SSL_MODE || 'disable').trim();
  if (ssl !== 'disable' && ssl !== 'require' && ssl !== 'verify-full') throw new Error('AIDH_DEP_DB_SSL_MODE 取值不对');
  return {
    host: address.slice(0, i),
    port: Number(address.slice(i + 1)),
    database: env.AIDH_DEP_DB_DATABASE!,
    user: env.AIDH_DEP_DB_USER!,
    password: env.AIDH_DEP_DB_PASSWORD!,
    sslMode: ssl,
  };
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    db: readDbConfig(env),
    initialAdminPassword: env.AIDH_SECRET_INITIAL_ADMIN_PASSWORD || undefined,
    testHooksToken: env.AIDH_SECRET_TEST_HOOKS_TOKEN || undefined,
    port: Number(env.PORT || 8080),
  };
}
