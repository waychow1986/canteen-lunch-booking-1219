// 请求体字段校验：不合要求时 400 INVALID_BODY，指明字段路径与原因，不回显取值。
import { invalidBody } from './errors.js';
import { isValidDate } from './time.js';

export type Obj = Record<string, unknown>;

export function bodyObject(body: unknown, field = '(body)'): Obj {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalidBody(field, 'INVALID_FORMAT', '请求内容格式不对');
  return body as Obj;
}

/** 必须是非空字符串（不去空格，用于密码）。 */
export function requiredRawString(b: Obj, key: string, path = key): string {
  const v = b[key];
  if (v === undefined || v === null || v === '') throw invalidBody(path, 'REQUIRED');
  if (typeof v !== 'string') throw invalidBody(path, 'INVALID_FORMAT');
  return v;
}

/** 去掉前后空格后不能为空（A-15）。 */
export function requiredTrimmed(b: Obj, key: string, path = key, message?: string): string {
  const v = b[key];
  if (v !== undefined && v !== null && typeof v !== 'string') throw invalidBody(path, 'INVALID_FORMAT');
  const t = typeof v === 'string' ? v.trim() : '';
  if (!t) throw invalidBody(path, 'REQUIRED', message);
  return t;
}

export function optionalString(b: Obj, key: string, path = key): string | undefined {
  const v = b[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw invalidBody(path, 'INVALID_FORMAT');
  return v;
}

export function optionalBoolean(b: Obj, key: string, path = key): boolean {
  const v = b[key];
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') throw invalidBody(path, 'INVALID_FORMAT');
  return v;
}

export function requiredDate(b: Obj, key: string, path = key): string {
  const v = b[key];
  if (v === undefined || v === null || v === '') throw invalidBody(path, 'REQUIRED');
  if (typeof v !== 'string' || !isValidDate(v)) throw invalidBody(path, 'INVALID_FORMAT');
  return v;
}

export function requiredArray(b: Obj, key: string, path = key): unknown[] {
  const v = b[key];
  if (v === undefined || v === null) throw invalidBody(path, 'REQUIRED');
  if (!Array.isArray(v)) throw invalidBody(path, 'INVALID_FORMAT');
  return v;
}

export function enumValue<T extends string>(b: Obj, key: string, allowed: readonly T[], path = key): T {
  const v = b[key];
  if (v === undefined || v === null || v === '') throw invalidBody(path, 'REQUIRED');
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw invalidBody(path, 'NOT_ALLOWED_VALUE');
  return v as T;
}
