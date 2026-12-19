import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { api, type Role } from '../api';
import { useSession } from '../session';

interface NavItem { to: string; label: string; roles: Role[] }

const NAV: NavItem[] = [
  { to: '/order', label: '订餐', roles: ['employee', 'admin'] },
  { to: '/my-orders', label: '我的订餐', roles: ['employee', 'admin'] },
  { to: '/canteen/menu', label: '菜单管理', roles: ['canteen'] },
  { to: '/canteen/counts', label: '份数统计', roles: ['canteen'] },
  { to: '/admin/accounts', label: '账号管理', roles: ['admin'] },
  { to: '/admin/import', label: '名单导入', roles: ['admin'] },
  { to: '/export', label: '月度导出', roles: ['canteen', 'admin'] },
  { to: '/password', label: '修改密码', roles: ['employee', 'canteen', 'admin'] },
];

const TABBAR = ['/order', '/my-orders', '/password'];

export function Layout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { me, setMe } = useSession();
  const navigate = useNavigate();
  if (!me) return <>{children}</>;
  const eater = me.role === 'employee' || me.role === 'admin';
  const limited = me.mustChangePassword;
  const items = limited ? [] : NAV.filter((n) => n.roles.includes(me.role));
  const sub = me.role === 'canteen' ? '食堂管理' : me.role === 'admin' ? '行政管理' : null;
  const who = me.role === 'canteen' ? '食堂管理员' : me.department ?? '';

  async function logout() {
    try {
      await api('POST', '/api/auth/logout', {});
    } finally {
      setMe(null);
      navigate('/login', { replace: true });
    }
  }

  // 员工在手机上用底部导航，顶部导航隐藏；行政与食堂在手机上顶部导航折行显示
  const navClass = me.role === 'employee' ? 'topnav desk' : 'topnav wrap';
  return (
    <div className={eater && !limited ? 'app mobile-app' : 'app'}>
      <header className={me.role === 'employee' ? 'topbar' : 'topbar tall'}>
        <div className="brand">🍱 午餐预订{sub && <small>{sub}</small>}</div>
        {items.length > 0 ? (
          <nav className={navClass} aria-label="主导航">
            {items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                // 手机宽度下底部导航已有的几项不在顶部重复
                className={({ isActive }) => [isActive ? 'active' : '', eater && TABBAR.includes(n.to) ? 'dup-m' : ''].join(' ').trim()}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        ) : <div className="grow" />}
        <div className="user">
          <span className="uname">{me.loginId} {me.name}{who ? ` · ${who}` : ''}</span>
          <button type="button" className="user-logout" onClick={logout}>退出</button>
        </div>
      </header>
      <main className={wide ? 'page' : 'page narrow'}>{children}</main>
      {eater && !limited && (
        <nav className="tabbar" aria-label="底部导航">
          <NavLink to="/order" className={({ isActive }) => (isActive ? 'active' : '')}><span className="ico" aria-hidden="true">🍱</span>订餐</NavLink>
          <NavLink to="/my-orders" className={({ isActive }) => (isActive ? 'active' : '')}><span className="ico" aria-hidden="true">📋</span>我的订餐</NavLink>
          <NavLink to="/password" className={({ isActive }) => (isActive ? 'active' : '')}><span className="ico" aria-hidden="true">🔑</span>密码</NavLink>
        </nav>
      )}
    </div>
  );
}
