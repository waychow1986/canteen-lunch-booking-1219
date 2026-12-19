import { invalidParam } from './errors.js';

export type QuerySpec = Record<string, { required: boolean }>;

/**
 * 查询参数白名单（T-08）：未识别的参数名、重复出现、空值、缺少必填都返回 400 并指明参数名，不回显取值。
 * 取值的格式与范围由调用方再检查。
 */
export function parseQuery<S extends QuerySpec>(url: string, spec: S): { [K in keyof S]?: string } {
  const i = url.indexOf('?');
  const params = new URLSearchParams(i < 0 ? '' : url.slice(i + 1));
  const out: Record<string, string> = {};
  const seen = new Set<string>();
  for (const [name, value] of params) {
    if (!Object.prototype.hasOwnProperty.call(spec, name)) {
      throw invalidParam(name.length > 40 ? name.slice(0, 40) + '…' : name, 'UNKNOWN_PARAMETER');
    }
    if (seen.has(name)) throw invalidParam(name, 'DUPLICATE');
    seen.add(name);
    if (value.trim() === '') throw invalidParam(name, 'EMPTY');
    out[name] = value;
  }
  for (const [name, s] of Object.entries(spec)) {
    if (s.required && !seen.has(name)) throw invalidParam(name, 'MISSING');
  }
  return out as { [K in keyof S]?: string };
}
