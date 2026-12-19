import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type Role } from '../api';
import { useSession } from '../session';
import { md, ymd } from '../time';
import { Dialog } from '../components/Dialog';

interface Account {
  id: number;
  loginId: string;
  name: string;
  department: string | null;
  role: Role;
  status: 'active' | 'disabled';
  disabledAt: string | null;
  createdAt: string;
  isSelf: boolean;
}
interface ListResp { items: Account[]; total: number; page: number; pageSize: number; stats: { total: number; disabled: number } }

const ROLE_TEXT: Record<Role, string> = { employee: '员工', canteen: '食堂管理员', admin: '行政管理员' };
const PAGE_SIZE = 20;

interface Filters { q: string; role: string; department: string; status: string }

export function AdminAccountsPage() {
  const { toast, setMe, me } = useSession();
  const [filters, setFilters] = useState<Filters>({ q: '', role: '', department: '', status: '' });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResp | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ mode: 'new'; preset?: string } | { mode: 'edit'; account: Account } | null>(null);
  const [disabling, setDisabling] = useState<{ account: Account; orders: { date: string; choice: string }[] } | null>(null);
  const [resetting, setResetting] = useState<Account | null>(null);
  const [password, setPassword] = useState<{ title: string; label: '初始密码' | '临时密码'; kind: '账号已建好' | '密码已重置'; loginId: string; value: string } | null>(null);

  const load = useCallback(() => {
    const sp = new URLSearchParams();
    if (filters.q.trim()) sp.set('q', filters.q.trim());
    if (filters.role) sp.set('role', filters.role);
    if (filters.department) sp.set('department', filters.department);
    if (filters.status) sp.set('status', filters.status);
    sp.set('page', String(page));
    sp.set('pageSize', String(PAGE_SIZE));
    api<ListResp>('GET', `/api/accounts?${sp}`)
      .then((r) => { setData(r); setError(null); })
      .catch((e) => {
        if (e instanceof ApiError && e.body.param === 'page' && page > 1) setPage(1);
        else setError(e instanceof ApiError ? e.body.message : '加载失败');
      });
    api<{ departments: string[] }>('GET', '/api/departments').then((r) => setDepartments(r.departments)).catch(() => undefined);
  }, [filters, page]);

  useEffect(load, [load]);

  // 搜索框输入停顿 300 毫秒后再查
  useEffect(() => {
    const t = window.setTimeout(() => {
      setFilters((f) => (f.q === q ? f : { ...f, q }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const setFilter = (k: keyof Filters, v: string) => { setFilters({ ...filters, [k]: v }); setPage(1); };

  async function openDisable(a: Account) {
    try {
      const r = await api<{ orders: { date: string; choice: string }[] }>('GET', `/api/accounts/${a.id}/pending-orders`);
      setDisabling({ account: a, orders: r.orders });
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : '操作失败');
    }
  }

  async function act(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      toast(ok);
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : '操作失败，请稍后再试。');
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const noResult = data && data.total === 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>账号管理</h1>
          <p className="small muted">{data ? `共 ${data.stats.total} 个账号，其中已停用 ${data.stats.disabled} 个。` : ' '}</p>
        </div>
        <div className="row">
          <Link className="btn" to="/admin/import">批量导入名单</Link>
          <button type="button" className="btn primary" onClick={() => setEditing({ mode: 'new' })}><span aria-hidden="true">+ </span>新建账号</button>
        </div>
      </div>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="card flat">
        <div className="filters">
          <input type="search" placeholder="搜工号或姓名" aria-label="搜索工号或姓名" value={q} maxLength={50} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="角色" value={filters.role} onChange={(e) => setFilter('role', e.target.value)}>
            <option value="">全部角色</option><option value="employee">员工</option><option value="canteen">食堂管理员</option><option value="admin">行政管理员</option>
          </select>
          <select aria-label="部门" value={filters.department} onChange={(e) => setFilter('department', e.target.value)}>
            <option value="">全部部门</option>
            {departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <select aria-label="状态" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">在用 + 已停用</option><option value="active">在用</option><option value="disabled">已停用</option>
          </select>
        </div>
        {!data && !error && <div className="center-loading">加载中…</div>}
        {noResult && (
          <div className="empty">
            <div className="big" aria-hidden="true">🔍</div>
            <p>{filters.q.trim() ? `没有找到工号或姓名包含“${filters.q.trim()}”的账号。` : '没有符合条件的账号。'}</p>
            <button type="button" className="btn primary" onClick={() => setEditing({ mode: 'new', preset: /^[A-Za-z0-9-]+$/.test(filters.q.trim()) ? filters.q.trim() : undefined })}>
              {filters.q.trim() ? '新建这个账号' : '新建账号'}
            </button>
          </div>
        )}
        {data && !noResult && (
          <>
            <div className="table-wrap">
              <table aria-label="账号列表">
                <thead>
                  <tr><th>工号 / 登录名</th><th>姓名</th><th>部门</th><th>角色</th><th>状态</th><th className="hide-m">创建时间</th><th>操作</th></tr>
                </thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.id} className={a.status === 'disabled' ? 'dim' : ''} aria-label={`${a.loginId} ${a.name}`}>
                      <td>{a.loginId}</td>
                      <td>{a.name} {a.isSelf && <span className="small muted">（我）</span>}</td>
                      <td className={a.department ? '' : 'muted'}>{a.department ?? '—'}</td>
                      <td>{a.role === 'employee' ? '员工' : <span className="tag role">{ROLE_TEXT[a.role]}</span>}</td>
                      <td>
                        {a.status === 'active' ? <span className="tag ok">在用</span> : (
                          <><span className="tag off">已停用</span>{a.disabledAt && <div className="small">{ymd(a.disabledAt)}</div>}</>
                        )}
                      </td>
                      <td className="hide-m">{ymd(a.createdAt)}</td>
                      <td className="acts">
                        {a.status === 'active' ? (
                          <>
                            <button type="button" className="btn link" onClick={() => setEditing({ mode: 'edit', account: a })}>编辑</button>
                            <button type="button" className="btn link" onClick={() => setResetting(a)}>重置密码</button>
                            <button type="button" className="btn link danger-link" disabled={a.isSelf} title={a.isSelf ? '不能停用自己的账号' : undefined} onClick={() => openDisable(a)}>停用</button>
                          </>
                        ) : (
                          <button type="button" className="btn link" onClick={() => act(() => api('POST', `/api/accounts/${a.id}/enable`, {}), `已重新启用 ${a.loginId} ${a.name}，可以登录${a.role === 'canteen' ? '' : '并订餐'}`)}>重新启用</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span>第 {(data.page - 1) * PAGE_SIZE + 1}–{(data.page - 1) * PAGE_SIZE + data.items.length} 条，共 {data.total} 条</span>
              <span className="row">
                <button type="button" className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
                <span>{page} / {pages}</span>
                <button type="button" className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>下一页</button>
              </span>
            </div>
          </>
        )}
      </div>

      {editing && (
        <AccountForm
          mode={editing.mode}
          account={editing.mode === 'edit' ? editing.account : undefined}
          preset={editing.mode === 'new' ? editing.preset : undefined}
          departments={departments}
          onClose={() => setEditing(null)}
          onCreated={(a, pw) => {
            setEditing(null);
            setPassword({ title: `✅ 已建好账号 ${a.loginId} ${a.name}`, label: '初始密码', kind: '账号已建好', loginId: a.loginId, value: pw });
            load();
          }}
          onSaved={(a, cancelled) => {
            setEditing(null);
            toast(cancelled.length ? `已保存；${cancelled.map(md).join('、')} 的订餐已自动取消` : '已保存');
            if (a.isSelf && me) setMe({ ...me, name: a.name, department: a.department });
            load();
          }}
        />
      )}

      {disabling && (
        <Dialog label="停用账号" title={`停用 ${disabling.account.loginId} ${disabling.account.name}？`} onClose={() => setDisabling(null)}>
          <ul className="small" style={{ paddingLeft: 18 }}>
            <li>停用后不能再登录；</li>
            {disabling.orders.length > 0
              ? <li>还没过 9:30 截止的 <b>{disabling.orders.length} 天</b>订餐（{disabling.orders.map((o) => md(o.date)).join('、')}）会自动取消，不再计入份数；</li>
              : <li>这个账号没有还没截止的订餐；</li>}
            <li>已过截止的订餐次数保留，仍出现在月度导出里；</li>
            <li>以后可以重新启用。</li>
          </ul>
          <div className="row end">
            <button type="button" className="btn" onClick={() => setDisabling(null)}>取消</button>
            <button type="button" className="btn danger solid" onClick={() => {
              const a = disabling.account;
              setDisabling(null);
              act(() => api('POST', `/api/accounts/${a.id}/disable`, {}), `已停用 ${a.loginId} ${a.name}`);
            }}>停用</button>
          </div>
        </Dialog>
      )}

      {resetting && (
        <Dialog title={`为 ${resetting.loginId} ${resetting.name} 重置密码？`} label="重置密码" onClose={() => setResetting(null)}>
          <p>重置后旧密码立即失效，系统生成新的临时密码，只显示一次。对方用它登录后须先设置新密码。</p>
          <div className="row end">
            <button type="button" className="btn" onClick={() => setResetting(null)}>取消</button>
            <button type="button" className="btn primary" onClick={async () => {
              const a = resetting;
              setResetting(null);
              try {
                const r = await api<{ temporaryPassword: string }>('POST', `/api/accounts/${a.id}/reset-password`, {});
                setPassword({ title: `已为 ${a.loginId} ${a.name} 重置密码`, label: '临时密码', kind: '密码已重置', loginId: a.loginId, value: r.temporaryPassword });
              } catch (e) {
                setError(e instanceof ApiError ? e.body.message : '操作失败，请稍后再试。');
              }
            }}>重置密码</button>
          </div>
        </Dialog>
      )}

      {password && <PasswordDialog p={password} onClose={() => setPassword(null)} />}
    </>
  );
}

function PasswordDialog({ p, onClose }: { p: { title: string; label: string; kind: string; loginId: string; value: string }; onClose: () => void }) {
  const { toast } = useSession();
  async function copy() {
    try {
      await navigator.clipboard.writeText(p.value);
      toast('已复制');
    } catch {
      toast('复制失败，请手动选中密码复制');
    }
  }
  return (
    <Dialog title={p.title} label={p.kind} onClose={onClose}>
      <p>登录名：<b>{p.loginId}</b>{"\u3000"}{p.label === '初始密码' ? '初始密码：' : '新的临时密码：'}</p>
      <output className="pwd" aria-label={p.label}>{p.value}</output>
      <p className="small muted">密码只显示这一次，请转告本人。对方{p.label === '初始密码' ? '首次登录后须自己设置新密码' : '用它登录后须先设置新密码'}。</p>
      <div className="row end">
        <button type="button" className="btn" onClick={copy}>复制</button>
        <button type="button" className="btn primary" onClick={onClose}>完成</button>
      </div>
    </Dialog>
  );
}

function AccountForm({ mode, account, preset, departments, onClose, onCreated, onSaved }: {
  mode: 'new' | 'edit';
  account?: Account;
  preset?: string;
  departments: string[];
  onClose: () => void;
  onCreated: (a: Account, pw: string) => void;
  onSaved: (a: Account, cancelled: string[]) => void;
}) {
  const [role, setRole] = useState<Role>(account?.role ?? 'employee');
  const [loginId, setLoginId] = useState(account?.loginId ?? preset ?? '');
  const [name, setName] = useState(account?.name ?? '');
  const [department, setDepartment] = useState(account?.department ?? '');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const self = Boolean(account?.isSelf);
  const needDept = role !== 'canteen';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const m: Record<string, string> = {};
    if (mode === 'new' && !loginId.trim()) m.loginId = '请填写工号 / 登录名。';
    if (!name.trim()) m.name = '请填写姓名。';
    if (needDept && !department.trim()) m.department = '员工、行政管理员必须填部门。';
    setErrs(m);
    if (Object.keys(m).length) return;
    setBusy(true);
    try {
      if (mode === 'new') {
        const r = await api<{ account: Account; temporaryPassword: string }>('POST', '/api/accounts', {
          loginId, name, role, ...(needDept ? { department } : {}),
        });
        onCreated(r.account, r.temporaryPassword);
      } else {
        const r = await api<{ account: Account; cancelledOrderDates: string[] }>('PATCH', `/api/accounts/${account!.id}`, {
          name, ...(self ? {} : { role }), ...(needDept ? { department } : {}),
        });
        onSaved(r.account, r.cancelledOrderDates);
      }
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'LOGIN_ID_EXISTS') setErrs({ loginId: err.body.message });
      else if (err instanceof ApiError && err.body.field) setErrs({ [err.body.field]: err.body.message });
      else setErrs({ form: err instanceof ApiError ? err.body.message : '网络不通，没有保存，请稍后再试。' });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errs[k] && <div className="field-error" id={`err-${k}`} style={{ margin: '-8px 0 12px' }}>{errs[k]}</div>;
  const leavingEater = mode === 'edit' && account!.role !== 'canteen' && role === 'canteen';
  return (
    <Dialog title={mode === 'new' ? '新建账号' : `编辑账号 ${account!.loginId}`} label={mode === 'new' ? '新建账号' : '编辑账号'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {errs.form && <div className="alert error" role="alert">{errs.form}</div>}
        {mode === 'new' ? (
          <>
            <label className="field"><span>工号 / 登录名</span>
              <input type="text" value={loginId} className={errs.loginId ? 'error' : ''} placeholder="员工填工号，如 10301" onChange={(e) => setLoginId(e.target.value)} aria-describedby={errs.loginId ? 'err-loginId' : undefined} /></label>
            {err('loginId')}
            <p className="small muted" style={{ margin: '-6px 0 12px' }}>食堂管理员、行政管理员也填一个由行政分配的登录名，如 C003、A003。</p>
          </>
        ) : (
          <label className="field"><span>工号 / 登录名（不能改）</span><input type="text" value={loginId} disabled /></label>
        )}
        <label className="field"><span>姓名</span>
          <input type="text" value={name} className={errs.name ? 'error' : ''} onChange={(e) => setName(e.target.value)} aria-describedby={errs.name ? 'err-name' : undefined} /></label>
        {err('name')}
        <label className="field"><span>部门{needDept ? '（员工、行政管理员必填）' : '（食堂管理员不填）'}</span>
          <input type="text" role="combobox" list="dept-list" value={needDept ? department : ''} disabled={!needDept} className={errs.department ? 'error' : ''}
            placeholder={needDept ? '从已有部门选，或输入新部门' : '食堂管理员没有部门'} onChange={(e) => setDepartment(e.target.value)} />
          <datalist id="dept-list">{departments.map((d) => <option key={d} value={d} />)}</datalist></label>
        {err('department')}
        <label className="field"><span>角色</span>
          <select value={role} disabled={self} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="employee">员工</option><option value="canteen">食堂管理员</option><option value="admin">行政管理员</option>
          </select></label>
        {self && <p className="small muted">不能修改自己的角色。</p>}
        {leavingEater && <p className="small warn-text">改成食堂管理员后，这个人还没过 9:30 截止的订餐会自动取消。</p>}
        {mode === 'edit' && !leavingEater && <p className="small muted">改部门后，份数统计按新部门算。</p>}
        {mode === 'new' && <p className="small muted">初始密码由系统生成，保存后显示一次。</p>}
        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn primary" disabled={busy}>保存</button>
        </div>
      </form>
    </Dialog>
  );
}
