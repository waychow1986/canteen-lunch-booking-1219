import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, type Me } from '../api';
import { homeOf, useSession } from '../session';

export function LoginPage() {
  const { me, setMe, loading } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && me) return <Navigate to={me.mustChangePassword ? '/password' : homeOf(me)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!loginId.trim() || !password) {
      setError('请填写工号 / 登录名和密码。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ account: Me }>('POST', '/api/auth/login', { loginId, password });
      setMe(r.account);
      const next = params.get('next');
      const target = r.account.mustChangePassword ? '/password' : next && next.startsWith('/') && !next.startsWith('//') ? next : homeOf(r.account);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : '网络不通，请稍后再试。');
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page narrow" style={{ paddingTop: 48 }}>
      <div style={{ textAlign: 'center', marginBottom: 18 }}>
        <div style={{ fontSize: 40 }} aria-hidden="true">🍱</div>
        <h1>午餐预订</h1>
        <p className="muted small">公司食堂 · 提前订餐</p>
      </div>
      <form className="card" style={{ padding: 20 }} onSubmit={submit} noValidate>
        {error && <div className="alert error" role="alert">{error}</div>}
        <label className="field"><span>工号 / 登录名</span>
          <input type="text" value={loginId} onChange={(e) => setLoginId(e.target.value)} placeholder="例如 10235" autoComplete="username" autoCapitalize="off" /></label>
        <label className="field"><span>密码</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入密码" autoComplete="current-password" /></label>
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
        <p className="small muted" style={{ margin: '12px 0 0', textAlign: 'center' }}>忘记密码？请联系行政部重置。</p>
      </form>
    </main>
  );
}
