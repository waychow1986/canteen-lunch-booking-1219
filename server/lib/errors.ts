export type Reason =
  | 'MISSING' | 'EMPTY' | 'INVALID_FORMAT' | 'OUT_OF_RANGE' | 'NOT_ALLOWED_VALUE'
  | 'DUPLICATE' | 'UNKNOWN_PARAMETER' | 'REQUIRED';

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
    super(body.code);
    this.name = 'ApiError';
  }
}

const REASON_TEXT: Record<Reason, string> = {
  MISSING: '缺少',
  EMPTY: '为空',
  INVALID_FORMAT: '格式不对',
  OUT_OF_RANGE: '超出允许的范围',
  NOT_ALLOWED_VALUE: '不在允许的取值里',
  DUPLICATE: '出现了不止一次',
  UNKNOWN_PARAMETER: '是不认识的参数',
  REQUIRED: '必须填写',
};

export function invalidParam(param: string, reason: Reason, message?: string): ApiError {
  return new ApiError(400, { code: 'INVALID_PARAMETER', message: message ?? `查询参数 ${param} ${REASON_TEXT[reason]}`, param, reason });
}

export function invalidBody(field: string, reason: Reason, message?: string): ApiError {
  return new ApiError(400, { code: 'INVALID_BODY', message: message ?? `字段 ${field} ${REASON_TEXT[reason]}`, field, reason });
}

export const unauthenticated = () => new ApiError(401, { code: 'UNAUTHENTICATED', message: '请先登录' });
export const forbidden = () => new ApiError(403, { code: 'FORBIDDEN', message: '你没有权限打开这个页面' });
export const notFound = () => new ApiError(404, { code: 'NOT_FOUND', message: '找不到要访问的内容' });
export const conflict = (code: string, message: string, details?: unknown) =>
  new ApiError(409, { code, message, ...(details !== undefined ? { details } : {}) });
