// 接口封装：统一错误体；401 转登录页，403 PASSWORD_CHANGE_REQUIRED 转设置新密码页（计划 4.1）。
export type Role = 'employee' | 'canteen' | 'admin';
export type Choice = 'A' | 'B' | 'NONE';

export interface Me {
  id: number;
  loginId: string;
  name: string;
  department: string | null;
  role: Role;
  mustChangePassword: boolean;
  now: string;
  today: string;
  thisWeekStart: string;
  nextWeekStart: string;
}

export interface ErrorBody {
  code: string;
  message: string;
  param?: string;
  field?: string;
  reason?: string;
  details?: unknown;
}

export class ApiError extends Error {
  constructor(public status: number, public body: ErrorBody) {
    super(body.message);
  }
}

type Listener = (kind: 'unauthenticated' | 'password-change') => void;
let listener: Listener | null = null;
export function onAuthProblem(l: Listener): void {
  listener = l;
}

async function handle(res: Response): Promise<Response> {
  if (res.ok) return res;
  let body: ErrorBody;
  try {
    body = (await res.json()).error;
  } catch {
    body = { code: 'HTTP_' + res.status, message: '系统出错了，请稍后再试' };
  }
  if (res.status === 401 && body.code === 'UNAUTHENTICATED') listener?.('unauthenticated');
  if (res.status === 403 && body.code === 'PASSWORD_CHANGE_REQUIRED') listener?.('password-change');
  throw new ApiError(res.status, body);
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await handle(
    await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function upload<T>(url: string, file: File): Promise<T> {
  const fd = new FormData();
  fd.append('file', file, file.name);
  const res = await handle(await fetch(url, { method: 'POST', body: fd, credentials: 'same-origin' }));
  return (await res.json()) as T;
}

export async function download(url: string, fileName: string): Promise<void> {
  const res = await handle(await fetch(url, { credentials: 'same-origin' }));
  saveBlob(await res.blob(), fileName);
}

export function saveBlob(blob: Blob, fileName: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

export function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
