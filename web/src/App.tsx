import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { onAuthProblem, type Role } from './api';
import { homeOf, useSession } from './session';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { PasswordPage } from './pages/PasswordPage';
import { ForbiddenPage } from './pages/ForbiddenPage';
import { OrderPage } from './pages/OrderPage';
import { MyOrdersPage } from './pages/MyOrdersPage';
import { CanteenMenuPage } from './pages/CanteenMenuPage';
import { CanteenCountsPage } from './pages/CanteenCountsPage';
import { ExportPage } from './pages/ExportPage';
import { AdminAccountsPage } from './pages/AdminAccountsPage';
import { AdminImportPage } from './pages/AdminImportPage';

const TITLES: Record<string, string> = {
  '/login': '登录', '/password': '修改密码', '/order': '订餐', '/my-orders': '我的订餐', '/canteen/menu': '菜单管理',
  '/canteen/counts': '份数统计', '/export': '月度导出', '/admin/accounts': '账号管理', '/admin/import': '名单导入',
};

/** 登录、首次设置密码与角色检查；无权的路由原地显示无权限页，不请求该页数据（计划 5.1）。 */
function Guard({ roles, wide, children }: { roles: Role[] | 'any'; wide?: boolean; children: ReactNode }) {
  const { me, loading } = useSession();
  const loc = useLocation();
  if (loading) return <div className="center-loading">加载中…</div>;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (me.mustChangePassword && loc.pathname !== '/password') return <Navigate to="/password" replace />;
  if (roles !== 'any' && !roles.includes(me.role)) return <Layout><ForbiddenPage /></Layout>;
  return <Layout wide={wide}>{children}</Layout>;
}

function Home() {
  const { me, loading } = useSession();
  if (loading) return <div className="center-loading">加载中…</div>;
  if (!me) return <Navigate to="/login" replace />;
  return <Navigate to={me.mustChangePassword ? '/password' : homeOf(me)} replace />;
}

export function App() {
  const { setMe } = useSession();
  const navigate = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    onAuthProblem((kind) => {
      if (kind === 'unauthenticated') {
        setMe(null);
        navigate('/login', { replace: true });
      } else {
        navigate('/password', { replace: true });
      }
    });
  }, [navigate, setMe]);

  useEffect(() => {
    const t = TITLES[loc.pathname];
    document.title = t ? `${t} · 午餐预订` : '午餐预订';
  }, [loc.pathname]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/password" element={<Guard roles="any"><PasswordPage /></Guard>} />
      <Route path="/order" element={<Guard roles={['employee', 'admin']}><OrderPage /></Guard>} />
      <Route path="/my-orders" element={<Guard roles={['employee', 'admin']}><MyOrdersPage /></Guard>} />
      <Route path="/canteen/menu" element={<Guard roles={['canteen']} wide><CanteenMenuPage /></Guard>} />
      <Route path="/canteen/counts" element={<Guard roles={['canteen']} wide><CanteenCountsPage /></Guard>} />
      <Route path="/export" element={<Guard roles={['canteen', 'admin']}><ExportPage /></Guard>} />
      <Route path="/admin/accounts" element={<Guard roles={['admin']} wide><AdminAccountsPage /></Guard>} />
      <Route path="/admin/import" element={<Guard roles={['admin']}><AdminImportPage /></Guard>} />
      <Route path="/" element={<Home />} />
      <Route path="*" element={<Guard roles="any"><NotFound /></Guard>} />
    </Routes>
  );
}

function NotFound() {
  const { me } = useSession();
  return (
    <div className="card empty">
      <div className="big" aria-hidden="true">🧭</div>
      <p><b>找不到这个页面</b></p>
      <a className="btn primary" href={me ? homeOf(me) : '/login'}>回到首页</a>
    </div>
  );
}
