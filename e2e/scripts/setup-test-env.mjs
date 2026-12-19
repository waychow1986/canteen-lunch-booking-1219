// 测试环境准备（计划 7.5）：可重复执行、只建不清；不输出任何口令。
// 1. A001 用 E2E_ACCOUNT_PASSWORD 登录；不行时用 INITIAL_ADMIN_PASSWORD 登录并把密码设为 E2E_ACCOUNT_PASSWORD。
// 2. 建好 QA-C01（食堂管理员）与 QA-E01（员工，核验部），密码设为 E2E_ACCOUNT_PASSWORD。
const base = (process.env.AIDH_SERVICE_WEB_URL || '').replace(/\/+$/, '');
const pw = process.env.AIDH_SECRET_E2E_ACCOUNT_PASSWORD || '';
const initial = process.env.AIDH_SECRET_INITIAL_ADMIN_PASSWORD || '';

function fail(step, detail) {
  console.error(`准备测试环境失败：${step}${detail ? '（' + detail + '）' : ''}`);
  process.exit(1);
}

if (!base) fail('检查地址', '缺少 AIDH_SERVICE_WEB_URL');
const url = new URL(base);
if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
  fail('检查地址', '服务地址必须是 HTTPS（会话 Cookie 带 Secure），或本机 localhost');
}
if (!pw) fail('检查口令', '缺少 AIDH_SECRET_E2E_ACCOUNT_PASSWORD');

async function req(method, path, { cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* 204 等没有响应体 */ }
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
}

async function login(loginId, password) {
  const r = await req('POST', '/api/auth/login', { body: { loginId, password } });
  if (r.status !== 200) return { ok: false, status: r.status, code: r.json?.error?.code };
  const m = /lunch_session=([^;]+)/.exec(r.setCookie || '');
  return { ok: true, cookie: `lunch_session=${m[1]}`, account: r.json.account };
}

async function setPassword(cookie, current) {
  const r = await req('PUT', '/api/me/password', {
    cookie,
    body: current ? { currentPassword: current, newPassword: pw, confirmPassword: pw } : { newPassword: pw, confirmPassword: pw },
  });
  if (r.status !== 200) fail('设置密码', `HTTP ${r.status} ${r.json?.error?.code ?? ''}`);
}

async function waitHealthy() {
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(base + '/healthz');
      if (r.ok) return;
    } catch { /* 重试 */ }
    await new Promise((s) => setTimeout(s, 2000));
  }
  fail('等待服务就绪', '/healthz 60 秒内没有返回 200');
}

async function main() {
  await waitHealthy();
  // 1. A001
  let admin = await login('A001', pw);
  if (!admin.ok) {
    if (!initial) fail('A001 登录', '用 E2E 口令登录不成功，且没有 AIDH_SECRET_INITIAL_ADMIN_PASSWORD');
    const first = await login('A001', initial);
    if (!first.ok) fail('A001 登录', `HTTP ${first.status} ${first.code ?? ''}`);
    await setPassword(first.cookie, first.account.mustChangePassword ? null : initial);
    admin = await login('A001', pw);
    if (!admin.ok) fail('A001 用新密码登录', `HTTP ${admin.status}`);
  } else if (admin.account.mustChangePassword) {
    await setPassword(admin.cookie, null);
  }
  console.log('A001 就绪');

  // 2. 核验账号
  const wanted = [
    { loginId: 'QA-C01', name: '核验食堂', role: 'canteen' },
    { loginId: 'QA-E01', name: '核验员工', role: 'employee', department: '核验部' },
  ];
  for (const w of wanted) {
    const can = await login(w.loginId, pw);
    if (can.ok && !can.account.mustChangePassword) {
      console.log(`${w.loginId} 已存在，跳过`);
      continue;
    }
    const list = await req('GET', `/api/accounts?q=${encodeURIComponent(w.loginId)}`, { cookie: admin.cookie });
    if (list.status !== 200) fail(`查询 ${w.loginId}`, `HTTP ${list.status}`);
    const found = list.json.items.find((a) => a.loginId.toLowerCase() === w.loginId.toLowerCase());
    let tmp;
    if (!found) {
      const r = await req('POST', '/api/accounts', { cookie: admin.cookie, body: w });
      if (r.status !== 201) fail(`建 ${w.loginId}`, `HTTP ${r.status} ${r.json?.error?.code ?? ''}`);
      tmp = r.json.temporaryPassword;
    } else {
      if (found.status === 'disabled') {
        const en = await req('POST', `/api/accounts/${found.id}/enable`, { cookie: admin.cookie, body: {} });
        if (en.status !== 200) fail(`启用 ${w.loginId}`, `HTTP ${en.status}`);
      }
      const r = await req('POST', `/api/accounts/${found.id}/reset-password`, { cookie: admin.cookie, body: {} });
      if (r.status !== 200) fail(`重置 ${w.loginId}`, `HTTP ${r.status}`);
      tmp = r.json.temporaryPassword;
    }
    const s = await login(w.loginId, tmp);
    if (!s.ok) fail(`${w.loginId} 用临时密码登录`, `HTTP ${s.status}`);
    await setPassword(s.cookie, null);
    const check = await login(w.loginId, pw);
    if (!check.ok) fail(`${w.loginId} 用新密码登录`, `HTTP ${check.status}`);
    console.log(`${w.loginId} 就绪`);
  }
}

main().catch((e) => fail('未预期的错误', e?.name ?? 'Error'));
