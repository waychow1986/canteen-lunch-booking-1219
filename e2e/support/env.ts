// 访问地址与测试身份只从环境变量读取（计划 7.5、7.6）。
import { randomBytes } from 'node:crypto';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`缺少环境变量 ${name}`);
  return v;
}

export const BASE_URL = required('AIDH_SERVICE_WEB_URL').replace(/\/+$/, '');
export const TEST_TOKEN = required('AIDH_SECRET_TEST_HOOKS_TOKEN');
export const PASSWORD = required('AIDH_SECRET_E2E_ACCOUNT_PASSWORD');

/** 运行号：本次运行建的账号、部门都带这个前缀 */
export const RUN = process.env.E2E_RUN_ID || Date.now().toString(36) + randomBytes(2).toString('hex');

export function clockHeaders(now?: string): Record<string, string> {
  return now ? { 'X-Test-Token': TEST_TOKEN, 'X-Test-Now': now } : {};
}
