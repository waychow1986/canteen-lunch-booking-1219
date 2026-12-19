import type pg from 'pg';
import { conflict, invalidBody, notFound } from '../lib/errors.js';
import { compareDepartment, compareLoginId } from '../lib/collate.js';
import { generateTemporaryPassword, hashPassword } from '../lib/password.js';
import { deadlineOf, toBeijingIso } from '../lib/time.js';
import type { AccountRow, Role } from '../lib/types.js';
import { withTx } from '../db/pool.js';

export const INITIAL_ADMIN = { loginId: 'A001', name: '预置行政管理员', department: '行政部' };

export function accountDto(a: AccountRow, selfId?: string) {
  return {
    id: Number(a.id),
    loginId: a.login_id,
    name: a.name,
    department: a.department,
    role: a.role,
    status: a.status,
    disabledAt: a.disabled_at ? toBeijingIso(a.disabled_at) : null,
    createdAt: toBeijingIso(a.created_at),
    isSelf: selfId !== undefined && a.id === selfId,
  };
}

/** 库中还没有账号时建出预置行政管理员 A001（T-10）。 */
export async function seedInitialAdmin(pool: pg.Pool, password: string | undefined, now: Date): Promise<'seeded' | 'exists' | 'missing-secret'> {
  const n = await pool.query('select 1 from accounts limit 1');
  if (n.rowCount) return 'exists';
  if (!password) return 'missing-secret';
  const hash = await hashPassword(password);
  await pool.query(
    `insert into accounts (login_id, login_key, name, department, role, password_hash, must_change_password, created_at)
     values ($1, lower($1), $2, $3, 'admin', $4, true, $5) on conflict (login_key) do nothing`,
    [INITIAL_ADMIN.loginId, INITIAL_ADMIN.name, INITIAL_ADMIN.department, hash, now],
  );
  return 'seeded';
}

export async function findById(db: pg.Pool | pg.PoolClient, id: string, lock = ''): Promise<AccountRow> {
  const r = await db.query<AccountRow>(`select * from accounts where id = $1 ${lock}`, [id]);
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}

export async function createAccount(
  pool: pg.Pool,
  input: { loginId: string; name: string; role: Role; department: string | null },
  now: Date,
): Promise<{ account: AccountRow; temporaryPassword: string }> {
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  const r = await pool.query<AccountRow>(
    `insert into accounts (login_id, login_key, name, department, role, password_hash, must_change_password, created_at)
     values ($1, $2, $3, $4, $5, $6, true, $7) on conflict (login_key) do nothing returning *`,
    [input.loginId, input.loginId.toLowerCase(), input.name, input.role === 'canteen' ? null : input.department, input.role, hash, now],
  );
  if (!r.rows[0]) throw await duplicateError(pool, input.loginId);
  return { account: r.rows[0], temporaryPassword };
}

export async function duplicateError(pool: pg.Pool, loginId: string) {
  const e = await pool.query<AccountRow>('select * from accounts where login_key = $1', [loginId.toLowerCase()]);
  const x = e.rows[0];
  const who = x ? `（${x.name}${x.department ? '，' + x.department : ''}）` : '';
  return conflict('LOGIN_ID_EXISTS', `工号 ${x?.login_id ?? ''} 已存在${who}。`, x ? { loginId: x.login_id, name: x.name, department: x.department } : undefined);
}

export interface ListFilter {
  q?: string;
  role?: Role;
  department?: string;
  status?: 'active' | 'disabled';
}

export async function listAccounts(pool: pg.Pool, f: ListFilter): Promise<{ items: AccountRow[]; stats: { total: number; disabled: number } }> {
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.q) {
    args.push('%' + f.q.toLowerCase().replace(/[\\%_]/g, (m) => '\\' + m) + '%');
    where.push(`(login_key like $${args.length} or lower(name) like $${args.length})`);
  }
  if (f.role) { args.push(f.role); where.push(`role = $${args.length}`); }
  if (f.department) { args.push(f.department); where.push(`department = $${args.length}`); }
  if (f.status) { args.push(f.status); where.push(`status = $${args.length}`); }
  const r = await pool.query<AccountRow>(`select * from accounts ${where.length ? 'where ' + where.join(' and ') : ''}`, args);
  const s = await pool.query<{ total: string; disabled: string }>(
    `select count(*) as total, count(*) filter (where status = 'disabled') as disabled from accounts`,
  );
  return {
    items: r.rows.sort((a, b) => compareLoginId(a.login_id, b.login_id)),
    stats: { total: Number(s.rows[0].total), disabled: Number(s.rows[0].disabled) },
  };
}

export async function listDepartments(pool: pg.Pool): Promise<string[]> {
  const r = await pool.query<{ department: string }>('select distinct department from accounts where department is not null');
  return r.rows.map((x) => x.department).sort(compareDepartment);
}

/** 还没截止、订着 A/B 的订单日期（6.5）。 */
export async function pendingOrders(db: pg.Pool | pg.PoolClient, accountId: string, now: Date) {
  const r = await db.query<{ day: string; choice: 'A' | 'B' }>(
    `select day, choice from orders where account_id = $1 and choice in ('A','B') order by day`,
    [accountId],
  );
  return r.rows.filter((o) => deadlineOf(o.day).getTime() > now.getTime());
}

async function cancelPending(c: pg.PoolClient, accountId: string, now: Date): Promise<string[]> {
  const pend = await pendingOrders(c, accountId, now);
  if (!pend.length) return [];
  const days = pend.map((p) => p.day);
  await c.query(
    `update orders set choice = 'NONE', seen_name = null, seen_spicy = null, updated_at = $3 where account_id = $1 and day = any($2::date[])`,
    [accountId, days, now],
  );
  return days;
}

export async function patchAccount(
  pool: pg.Pool,
  self: AccountRow,
  id: string,
  patch: { name?: string; department?: string | null; role?: Role },
  now: Date,
): Promise<{ account: AccountRow; cancelledOrderDates: string[] }> {
  return withTx(pool, async (c) => {
    const a = await findById(c, id, 'for update');
    if (a.id === self.id && patch.role !== undefined && patch.role !== a.role) {
      throw conflict('CANNOT_CHANGE_OWN_ROLE', '不能修改自己的角色。');
    }
    if (a.status === 'disabled') throw conflict('ACCOUNT_DISABLED', '账号已停用，请先重新启用再编辑。');
    const role = patch.role ?? a.role;
    let department: string | null;
    if (role === 'canteen') department = null;
    else if (patch.department !== undefined && patch.department !== null) department = patch.department;
    else if (patch.department === null) throw invalidBody('department', 'REQUIRED', '员工、行政管理员必须填部门');
    else if (a.department === null) throw invalidBody('department', 'REQUIRED', '员工、行政管理员必须填部门');
    else department = a.department;
    const name = patch.name ?? a.name;
    let cancelled: string[] = [];
    if (role === 'canteen' && a.role !== 'canteen') cancelled = await cancelPending(c, a.id, now);
    const u = await c.query<AccountRow>('update accounts set name = $2, department = $3, role = $4 where id = $1 returning *', [
      a.id, name, department, role,
    ]);
    return { account: u.rows[0], cancelledOrderDates: cancelled };
  });
}

export async function disableAccount(pool: pg.Pool, self: AccountRow, id: string, now: Date) {
  return withTx(pool, async (c) => {
    const a = await findById(c, id, 'for update');
    if (a.id === self.id) throw conflict('CANNOT_DISABLE_SELF', '不能停用自己的账号。');
    if (a.status === 'disabled') throw conflict('ALREADY_DISABLED', '这个账号已经停用了。');
    const cancelled = await cancelPending(c, a.id, now);
    const u = await c.query<AccountRow>(`update accounts set status = 'disabled', disabled_at = $2 where id = $1 returning *`, [a.id, now]);
    await c.query('delete from sessions where account_id = $1', [a.id]);
    return { account: u.rows[0], cancelledOrderDates: cancelled };
  });
}

export async function enableAccount(pool: pg.Pool, id: string) {
  return withTx(pool, async (c) => {
    const a = await findById(c, id, 'for update');
    if (a.status !== 'disabled') throw conflict('NOT_DISABLED', '这个账号没有停用。');
    const u = await c.query<AccountRow>(
      `update accounts set status = 'active', disabled_at = null, failed_attempts = 0, locked_until = null where id = $1 returning *`,
      [a.id],
    );
    return u.rows[0];
  });
}

export async function resetPassword(pool: pg.Pool, id: string): Promise<{ account: AccountRow; temporaryPassword: string }> {
  await findById(pool, id);
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  const account = await withTx(pool, async (c) => {
    const u = await c.query<AccountRow>(
      `update accounts set password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = null where id = $1 returning *`,
      [id, hash],
    );
    await c.query('delete from sessions where account_id = $1', [id]);
    return u.rows[0];
  });
  return { account, temporaryPassword };
}
