import { Link } from 'react-router-dom';
import { useSession } from '../session';

export function ForbiddenPage() {
  const { me } = useSession();
  const home = me?.role === 'canteen' ? { to: '/canteen/menu', label: '回到菜单管理' } : { to: '/order', label: '回到订餐' };
  return (
    <div className="card empty">
      <div className="big" aria-hidden="true">🔒</div>
      <p><b>你没有权限打开这个页面</b></p>
      <p className="small">如需使用，请联系行政部。</p>
      <Link className="btn primary" to={home.to}>{home.label}</Link>
    </div>
  );
}
