#!/usr/bin/env bash
# 端到端用例（runtime/deployment.json 的 functionalTests）：对着 AIDH_SERVICE_WEB_URL 运行。
set -euo pipefail
cd "$(dirname "$0")"

: "${AIDH_SERVICE_WEB_URL:?缺少 AIDH_SERVICE_WEB_URL}"
: "${AIDH_SECRET_E2E_ACCOUNT_PASSWORD:?缺少 AIDH_SECRET_E2E_ACCOUNT_PASSWORD}"
: "${AIDH_SECRET_TEST_HOOKS_TOKEN:?缺少 AIDH_SECRET_TEST_HOOKS_TOKEN}"

host=$(node -e 'const u=new URL(process.argv[1]);console.log(u.protocol+"//"+u.hostname)' "$AIDH_SERVICE_WEB_URL")
case "$host" in
  https://*|http://localhost|http://127.0.0.1) ;;
  *) echo "服务地址必须是 HTTPS（会话 Cookie 带 Secure），或本机 localhost" >&2; exit 1 ;;
esac

npm ci --no-audit --no-fund

# 与镜像预装的 Playwright 版本对齐，使用已有的浏览器，不下载
preinstalled=""
if command -v playwright >/dev/null 2>&1; then
  preinstalled=$(playwright --version 2>/dev/null | awk '{print $2}')
fi
locked=$(node -p "require('./node_modules/@playwright/test/package.json').version")
if [ -n "$preinstalled" ] && [ "$preinstalled" != "$locked" ]; then
  echo "预装 Playwright $preinstalled 与锁定版本 $locked 不同，安装同版本"
  npm i --no-save --no-audit --no-fund "@playwright/test@$preinstalled"
fi
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

exec npx playwright test "$@"
