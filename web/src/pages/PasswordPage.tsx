import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, type Me } from '../api';
import { homeOf, useSession } from '../session';

type Field = 'currentPassword' | 'newPassword' | 'confirmPassword';
const REASON: Record<string, string> = {
  REQUIRED: '请填写这一项。',
  CURRENT_PASSWORD_WRONG: '当前密码不对。',
  PASSWORD_POLICY: '至少 8 位，且同时包含字母和数字。',
  PASSWORD_MISMATCH: '两次输入的新密码不一致。',
};

export function PasswordPage() {
  const { me, setMe } = useSession();
  const navigate = useNavigate();
  const first = Boolean(me?.mustChangePassword);
  const [vals, setVals] = useState<Record<Field, string>>({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errs, setErrs] = useState<Partial<Record<Field, string>>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [general, setGeneral] = useState<string | null>(null);
  if (!me) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setGeneral(null);
    try {
      const r = await api<{ account: Me }>('PUT', '/api/me/password', first ? { newPassword: vals.newPassword, confirmPassword: vals.confirmPassword } : vals);
      setErrs({});
      setMe(r.account);
      if (first) navigate(homeOf(r.account), { replace: true });
      else setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'PASSWORD_INVALID') {
        const m: Partial<Record<Field, string>> = {};
        for (const d of err.body.details as { field: Field; reason: string }[]) m[d.field] = REASON[d.reason] ?? '填写有误。';
        setErrs(m);
      } else setGeneral(err instanceof ApiError ? err.body.message : '网络不通，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }

  const input = (f: Field, label: string, auto: string) => (
    <>
      <label className="field" style={errs[f] ? { marginBottom: 0 } : undefined}><span>{label}</span>
        <input type="password" value={vals[f]} autoComplete={auto} className={errs[f] ? 'error' : ''} aria-invalid={Boolean(errs[f])}
          aria-describedby={errs[f] ? `err-${f}` : undefined}
          onChange={(e) => setVals({ ...vals, [f]: e.target.value })} />
      </label>
      {errs[f] && <div className="field-error" id={`err-${f}`} style={{ marginBottom: 12 }}>{errs[f]}</div>}
    </>
  );

  return (
    <>
      {first ? (
        <>
          <h1>请先设置新密码</h1>
          <div className="alert info">你正在使用行政部给的临时密码登录。设置新密码后才能继续使用。</div>
        </>
      ) : <h1 style={{ marginBottom: 12 }}>修改密码</h1>}
      {done ? (
        <>
          <div className="alert ok" role="status">密码已修改。下次登录请使用新密码。</div>
          <button type="button" className="btn block" onClick={() => navigate(homeOf(me))}>返回</button>
        </>
      ) : (
        <form className="card" onSubmit={submit} noValidate>
          {general && <div className="alert error" role="alert">{general}</div>}
          {!first && input('currentPassword', '当前密码', 'current-password')}
          {input('newPassword', '新密码', 'new-password')}
          {input('confirmPassword', '再次输入新密码', 'new-password')}
          <p className="small muted">密码至少 8 位，同时包含字母和数字。</p>
          <button className="btn primary block" type="submit" disabled={busy}>保存新密码</button>
        </form>
      )}
    </>
  );
}
