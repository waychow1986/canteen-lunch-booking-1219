# canteen-lunch-booking-1219
AIDelivery Hub project: 公司食堂现在每天中午做多少份全靠估，上周三剩了四十多份，周五又不够，后面来的人没饭吃。我们想让大家提前订，食堂按订的数量做。

## 午餐预订系统

一个服务 `web`（Node.js 22 + TypeScript + Fastify，前端 React 单页应用），数据库 PostgreSQL。员工按周订餐（每天 9:30 截止），食堂管理员放菜单、看份数，行政管理员管理账号、导入名单，食堂与行政都能导出月度订餐次数。

### 目录

| 路径 | 内容 |
|---|---|
| `server/` | 服务端：`main.ts` 入口，`app.ts` 应用与路由注册，`routes/` 接口，`services/` 业务逻辑与 SQL，`db/migrations/` 建表 SQL |
| `web/` | 前端（Vite 构建到 `dist/web`，由服务端同源提供） |
| `test/integration/` | 集成测试（对着真实 PostgreSQL，每次运行建独立 schema 并删除） |
| `e2e/` | 端到端用例（Playwright）与测试环境准备脚本 |

### 环境变量

依赖与机密只从注入的环境变量读取：

- `AIDH_DEP_DB_ADDRESS`（主机:端口）、`AIDH_DEP_DB_DATABASE`、`AIDH_DEP_DB_USER`、`AIDH_DEP_DB_PASSWORD`、`AIDH_DEP_DB_SSL_MODE`（`disable` / `require` / `verify-full`，缺省 `disable`）
- `AIDH_SECRET_INITIAL_ADMIN_PASSWORD`：库中还没有账号时，用它建出预置行政管理员 `A001`（首次登录须改密码）
- `AIDH_SECRET_TEST_HOOKS_TOKEN`：只在测试环境设置；设置后，请求带 `X-Test-Token` 与 `X-Test-Now` 时按指定时刻处理（测试时钟）
- `PORT`：缺省 8080

### 常用命令

```bash
npm ci
npm run lint && npm run typecheck   # 静态检查
npm run build                       # 构建到 dist/
npm run test:unit                   # 单元测试
npm run test:integration            # 集成测试（需要 AIDH_DEP_DB_*）
npm start                           # 启动（启动时自动执行建表迁移）
```

本地开发：`npm run dev`（服务端）与 `npm run dev:web`（Vite 开发服务器，代理 `/api`）。

### 端到端用例

```bash
AIDH_SERVICE_WEB_URL=https://… AIDH_SECRET_E2E_ACCOUNT_PASSWORD=… AIDH_SECRET_TEST_HOOKS_TOKEN=… \
  bash e2e/scripts/setup-test-env.sh   # 准备 A001、QA-C01、QA-E01（可重复执行）
bash e2e/run.sh                        # 运行全部用例
```

用例自己建账号与菜单（登录名、部门带运行号前缀，日期落在 2030～2099 年随机挑的空闲周），结束时停用自建账号、撤掉测试周菜单。
