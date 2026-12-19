# 系统现状：午餐预订系统

本文件只写仓库代码中已有的事实，每条注明出处（`路径:行号`）。分技术层与产品层。需求、规格与编码计划在 `.ai-delivery/features/` 下，本文件不重复它们，只在代码按人的决定实现、与规格文字不一致时注明。

## 一、技术层

### 1. 系统概览与模块

一个服务 `web`：同一个 Node.js 进程提供 JSON 接口（`/api/*`）、健康检查（`/healthz`）与 React 单页应用的静态文件，连接一个 PostgreSQL 数据库（依赖 `db`）。不对接其他系统。（`docs/deployment.json:4-14`，`server/app.ts:109-150`，`docs/dependencies.json:4-7`）

| 模块 | 路径 | 内容 | 出处 |
|---|---|---|---|
| 启动入口 | `server/main.ts` | 读配置 → 建连接池 → 执行迁移 → 预置行政管理员 → 建应用并监听 `0.0.0.0:PORT`；收到 SIGTERM/SIGINT 时关闭应用与连接池 | `server/main.ts:20-46` |
| 应用与路由注册 | `server/app.ts` | Fastify 实例、Cookie 与 multipart 插件、Origin 检查、统一错误处理、静态文件与页面回退、`/healthz`、注册 7 组路由 | `server/app.ts:56-153` |
| 配置 | `server/config.ts` | 只从环境变量读取数据库连接、机密与端口 | `server/config.ts:18-43` |
| 数据库 | `server/db/` | 连接池与事务（`pool.ts`）、迁移执行（`migrate.ts`）、建表 SQL（`migrations/001_init.sql`） | `server/db/pool.ts:10-36`，`server/db/migrate.ts:11-27` |
| 会话与角色检查 | `server/plugins/session.ts` | 会话 Cookie、按角色放行的 `guard` | `server/plugins/session.ts:8-56` |
| 测试时钟 | `server/plugins/test-clock.ts` | 只供测试的“当前时刻”覆盖（见第 8 节） | `server/plugins/test-clock.ts:13-26` |
| 接口 | `server/routes/` | `auth`、`menus`、`orders`、`counts`、`exports`、`accounts`、`imports` | `server/app.ts:13-19,144-150` |
| 业务逻辑与 SQL | `server/services/` | `accounts`、`menus`、`orders`、`dayview`（员工某天的视图）、`exports` | `server/services/*.ts` |
| 公用库 | `server/lib/` | 请求体校验 `body`、查询参数白名单 `query`、错误体 `errors`、日志 `log`、密码 `password`、北京时间 `time`、排序 `collate`、Excel 读写 `xlsx`、类型 `types` | `server/lib/*.ts` |
| 前端 | `web/` | React 单页应用：路由 `App.tsx`、接口封装 `api.ts`、会话与服务器时间 `session.tsx`、日期显示 `time.ts`、10 个页面 `pages/`、布局与对话框 `components/` | `web/src/App.tsx:62-74` |
| 集成测试 | `test/integration/` | 对真实 PostgreSQL，每次运行新建独立 schema `it_随机` 并在结束时删除 | `test/integration/helpers.ts:22-48` |
| 端到端用例 | `e2e/` | Playwright 用例、测试环境准备脚本 | `e2e/run.sh`，`e2e/scripts/setup-test-env.mjs` |
| 依赖探测 | `deploy/probes/db-probe.sh` | 对依赖 `db` 做连接、认证与 `SHOW server_version` 探测，结果只写 `reachable`、`authenticated`、`results` | `deploy/probes/db-probe.sh:8-19,130-147` |

### 2. 技术栈与版本

| 类别 | 内容与版本（`package.json` 中的范围） | 出处 |
|---|---|---|
| 运行时 | Node.js `>=22`；镜像 `node:22-bookworm-slim`；ES 模块（`"type": "module"`） | `package.json:5-8`，`Dockerfile:1,10` |
| 语言 | TypeScript `^6.0.3`（服务端 `module: NodeNext`、`target: ES2023`；前端 `moduleResolution: Bundler`、`jsx: react-jsx`），均为 `strict` | `package.json:42`，`tsconfig.json:2-11`，`tsconfig.web.json:2-11` |
| 服务端框架 | `fastify ^5.12.10`、`@fastify/cookie ^11.1.6`、`@fastify/multipart ^10.1.10`、`@fastify/static ^11.0.0` | `package.json:20-24` |
| 数据库驱动 | `pg ^8.23.1`；连接池上限 10；`date` 列按字符串返回 | `package.json:25`，`server/db/pool.ts:5,18` |
| Excel | `exceljs ^4.4.0`（名单解析、月度导出、初始密码清单、导入模板） | `package.json:23`，`server/lib/xlsx.ts:1-2` |
| 日志 | `pino ^10.4.0`（Fastify 内置日志与启动日志） | `package.json:26`，`server/main.ts:1,9` |
| 前端 | `react ^19.3.1`、`react-dom ^19.3.1`、`react-router-dom ^7.18.8`；构建 `vite ^8.4.4` + `@vitejs/plugin-react ^6.3.1`；不使用第三方日期库，日期显示用 `Intl.DateTimeFormat('zh-CN')` | `package.json:34,38-40,44`，`web/src/time.ts:1-5` |
| 静态检查 | `eslint ^10.17.0`、`typescript-eslint ^8.76.0`、`eslint-plugin-react-hooks ^7.1.1` | `package.json:35-36,43`，`eslint.config.js:6-20` |
| 测试 | `vitest ^5.1.2`（单元、集成）；端到端 `@playwright/test 1.65.1`、`exceljs 4.4.0`（`e2e/` 单独的 `package.json`） | `package.json:45`，`e2e/package.json:6-9` |
| 数据库 | PostgreSQL 14 及以上；平台容器镜像 `postgres:16-bookworm` | `docs/dependencies.json:7,54` |

### 3. 命令

| 用途 | 命令 | 说明 | 出处 |
|---|---|---|---|
| 安装 | `npm ci` | | `.ai-delivery/features/001-v1/runtime/deployment.json:2-4` |
| 静态检查 | `npm run lint`、`npm run typecheck` | `typecheck` 分别检查服务端与前端两套 tsconfig | `package.json:14-15` |
| 构建 | `npm run build` | 服务端编译到 `dist/server`，复制迁移 SQL 到 `dist/server/db/migrations`，前端构建到 `dist/web` | `package.json:12`，`vite.config.ts:5-7` |
| 启动 | `npm start`（`node dist/server/main.js`） | 启动时自动执行迁移 | `package.json:13`，`server/main.ts:31` |
| 本地开发 | `npm run dev`（`tsx watch`）、`npm run dev:web`（Vite，代理 `/api`、`/healthz` 到 `localhost:8080`） | | `package.json:10-11`，`vite.config.ts:8` |
| 单元测试 | `npm run test:unit` | `server/**/*.test.ts`、`web/src/**/*.test.ts` | `package.json:16`，`vitest.config.ts:4` |
| 集成测试 | `npm run test:integration` | `test/integration/**/*.int.test.ts`，需要 `AIDH_DEP_DB_*`；文件串行，超时 120 秒 | `package.json:17`，`vitest.integration.config.ts:4-9` |
| 测试环境准备 | `bash e2e/scripts/setup-test-env.sh` | 可重复执行、只建不清：把 `A001` 的密码设为 `AIDH_SECRET_E2E_ACCOUNT_PASSWORD`，建好 `QA-C01`（食堂管理员）与 `QA-E01`（员工，部门“核验部”） | `docs/deployment.json:16-18`，`e2e/scripts/setup-test-env.mjs:1-3,56-106` |
| 端到端用例 | `bash e2e/run.sh` | 需要 `AIDH_SERVICE_WEB_URL`（HTTPS 或本机 localhost）、`AIDH_SECRET_E2E_ACCOUNT_PASSWORD`、`AIDH_SECRET_TEST_HOOKS_TOKEN`；使用镜像预装的 Playwright 浏览器，不下载；4 个 worker 并行 | `e2e/run.sh:5-30`，`e2e/playwright.config.ts:3-8` |

### 4. 依赖、配置与部署

**环境变量**（应用只从注入的环境变量读取，不读仓库中的连接信息）：

| 变量 | 用途 | 缺省与校验 | 出处 |
|---|---|---|---|
| `AIDH_DEP_DB_ADDRESS` | 数据库“主机:端口” | 必填，不是“主机:端口”格式时启动失败 | `server/config.ts:19-23` |
| `AIDH_DEP_DB_DATABASE`、`AIDH_DEP_DB_USER`、`AIDH_DEP_DB_PASSWORD` | 数据库名、用户、口令 | 必填 | `server/config.ts:19-20,29-31` |
| `AIDH_DEP_DB_SSL_MODE` | `disable`（不加密）、`require`（加密不校验证书）、`verify-full`（加密并校验） | 缺省 `disable`；其他取值启动失败 | `server/config.ts:24-25`，`server/db/pool.ts:17` |
| `AIDH_SECRET_INITIAL_ADMIN_PASSWORD` | 库中还没有任何账号时，用它建出预置行政管理员 `A001` | 库中无账号且未设置时启动失败；已有账号后不再使用 | `server/config.ts:39`，`server/main.ts:32-36`，`server/services/accounts.ts:26-37` |
| `AIDH_SECRET_TEST_HOOKS_TOKEN` | 测试时钟令牌（只供测试，见第 8 节） | 未设置时测试时钟不生效 | `server/config.ts:40`，`server/plugins/test-clock.ts:15` |
| `AIDH_SERVICE_WEB_PUBLIC_URL` | 对外地址，其主机名加入 Origin 检查的允许列表 | 可选 | `server/main.ts:37`，`server/app.ts:75-76` |
| `PORT` | 监听端口 | 缺省 8080 | `server/config.ts:41`，`Dockerfile:12` |

启动时配置错误只记录环境变量名，不记录取值。（`server/main.ts:22-27`）

**外部依赖**：

| 名称 | 类型 | 要求 | 出处 |
|---|---|---|---|
| `db` | PostgreSQL | 应用用户需在目标库 `public` 模式有建表权限；dev 实例用于集成测试，还需在库上建 schema 的权限；dev、test 各一份真实实例；平台容器形态，数据目录 5 GiB | `docs/dependencies.json:4-91` |

声明的机密：`INITIAL_ADMIN_PASSWORD`（dev、test、正式环境都必需）、`TEST_HOOKS_TOKEN`（只在 test，`testOnly`）；测试身份 `E2E_ACCOUNT_PASSWORD`（至少 8 位并同时含字母和数字）。（`docs/dependencies.json:94-116`，`docs/deployment.json:19-24`）

**部署**：

| 项 | 内容 | 出处 |
|---|---|---|
| 镜像 | 两阶段构建；运行阶段 `NODE_ENV=production`、`UV_THREADPOOL_SIZE=8`，以用户 `10001` 运行，`EXPOSE 8080`；`.dockerignore` 排除 `e2e`、`test`、`.ai-delivery` | `Dockerfile:1-18`，`.dockerignore:1-6` |
| 服务 | `web`，端口 8080，健康检查 `/healthz`，对外暴露 | `docs/deployment.json:4-14` |
| 健康检查 | `GET /healthz` 执行 `select 1`（2 秒超时），成功 200 `{status:"ok"}`，失败 503 `{status:"unavailable"}` | `server/app.ts:135-142` |
| 错误日志规则 | 结构化日志字段 `level` 为 `error` 或 `fatal` 记为高严重度 | `docs/deployment.json:47-58` |
| 构建与测试访问的外部域名 | `registry.npmjs.org`、`registry-1.docker.io`、`auth.docker.io`、`production.cloudflare.docker.com` | `docs/deployment.json:25-46` |
| 迁移 | 启动时在事务内按文件名顺序执行未执行过的 `.sql`，用 advisory lock（`724519001`）防并发，记入 `schema_migrations`；并写入设置 `system_started_month`（首次迁移时的北京时间月份，之后不覆盖） | `server/db/migrate.ts:11-27` |

### 5. 接口

全部接口返回 JSON（导出与模板下载返回 `.xlsx`）。“角色”列为允许调用的角色；“任意”指任何已登录账号。首次登录或密码被重置、尚须设置新密码的账号，只能调用标“可”的接口，其他接口返回 403 `PASSWORD_CHANGE_REQUIRED`。（`server/plugins/session.ts:42-51`）

| 方法与路径 | 角色 | 须改密码时 | 查询参数 | 作用 | 出处 |
|---|---|---|---|---|---|
| `POST /api/auth/login` | 不需登录 | — | 无 | 用登录名与密码登录，成功时下发会话 Cookie，返回当前账号 | `server/routes/auth.ts:42-92` |
| `POST /api/auth/logout` | 不需登录 | — | 无 | 删除当前会话，清 Cookie，204 | `server/routes/auth.ts:94-100` |
| `GET /api/me` | 任意 | 可 | 无 | 当前账号、服务器时刻（北京时间）、今天、本周与下周的周一 | `server/routes/auth.ts:14-29,102-105` |
| `PUT /api/me/password` | 任意 | 可 | 无 | 修改自己的密码；须改密码时不要求当前密码 | `server/routes/auth.ts:107-136` |
| `GET /api/menus/week` | 食堂管理员 | | `start`（必填，周一） | 某周一到周五的菜单状态、菜名、辣标记、截止、已订 A/B 份数、撤掉时间与作废份数 | `server/routes/menus.ts:47-50`，`server/services/menus.ts:37-63` |
| `POST /api/menus/week/preview` | 食堂管理员 | | 无 | 保存前预览：哪些已放出、未截止的套餐被改了，各影响多少已订的人 | `server/routes/menus.ts:52-56`，`server/services/menus.ts:85-106` |
| `PUT /api/menus/week` | 食堂管理员 | | 无 | 保存一周菜单（保存即放出）；已过截止的日子逐天拒绝，其余照常保存 | `server/routes/menus.ts:58-62`，`server/services/menus.ts:108-156` |
| `POST /api/menus/:date/withdraw` | 食堂管理员 | | 无 | 撤掉某天已放出的菜单，返回作废的订单数 | `server/routes/menus.ts:64-70`，`server/services/menus.ts:158-177` |
| `GET /api/orders/weeks` | 员工、行政管理员 | | 无 | 可选的周：本周、下周，以及之后有已放出菜单的周 | `server/routes/orders.ts:14-17`，`server/services/orders.ts:10-20` |
| `GET /api/orders/week` | 员工、行政管理员 | | `start`（必填，周一，不早于本周） | 自己某周每天的菜单与选择 | `server/routes/orders.ts:19-24`，`server/services/orders.ts:22-34` |
| `PUT /api/orders/week` | 员工、行政管理员 | | 无 | 一次提交某周至多 5 天的选择（`A`/`B`/`NONE`）；已过截止或没有菜单的日子逐天拒绝，其余照常保存 | `server/routes/orders.ts:26-44`，`server/services/orders.ts:38-84` |
| `GET /api/counts` | 食堂管理员 | | `date`（必填，本周或下周的周一到周五） | 某天 A、B 份数、总份数、按部门的份数，是否已截止 | `server/routes/counts.ts:14-67` |
| `GET /api/exports/months` | 食堂管理员、行政管理员 | | 无 | 可选月份：从 `system_started_month` 到本月 | `server/routes/exports.ts:22-25`，`server/services/exports.ts:62-75` |
| `GET /api/exports/monthly/summary` | 食堂管理员、行政管理员 | | `month`（必填，`YYYY-MM`，在可选月份内） | 导出前的摘要：是否本月、计到哪天、开餐天数、列出人数、文件名 | `server/routes/exports.ts:27-41` |
| `GET /api/exports/monthly` | 食堂管理员、行政管理员 | | `month`（同上） | 下载月度订餐次数 `.xlsx`，`cache-control: no-store` | `server/routes/exports.ts:43-51` |
| `GET /api/accounts` | 行政管理员 | | `q`（≤50 字，按登录名或姓名模糊查）、`role`、`department`、`status`、`page`、`pageSize`（1–100，缺省 20） | 账号列表（按登录名排序）与总数、停用数 | `server/routes/accounts.ts:31-52`，`server/services/accounts.ts:75-93` |
| `GET /api/departments` | 行政管理员 | | 无 | 已有部门名（来自账号） | `server/routes/accounts.ts:54-57`，`server/services/accounts.ts:95-98` |
| `POST /api/accounts` | 行政管理员 | | 无 | 建账号，201，返回一次性的临时密码 | `server/routes/accounts.ts:59-69` |
| `PATCH /api/accounts/:id` | 行政管理员 | | 无 | 改姓名、部门、角色（不能改登录名），返回因改为食堂管理员而取消的订单日期 | `server/routes/accounts.ts:71-86` |
| `GET /api/accounts/:id/pending-orders` | 行政管理员 | | 无 | 该账号还没截止、订着 A/B 的日子（停用前提示用） | `server/routes/accounts.ts:88-93` |
| `POST /api/accounts/:id/disable` | 行政管理员 | | 无 | 停用账号，返回被取消的订单日期 | `server/routes/accounts.ts:95-100` |
| `POST /api/accounts/:id/enable` | 行政管理员 | | 无 | 重新启用 | `server/routes/accounts.ts:102-106` |
| `POST /api/accounts/:id/reset-password` | 行政管理员 | | 无 | 重置密码，返回一次性的临时密码 | `server/routes/accounts.ts:108-112` |
| `GET /api/imports/template` | 行政管理员 | | 无 | 下载导入模板 `员工名单模板.xlsx` | `server/routes/imports.ts:20-26` |
| `POST /api/imports` | 行政管理员 | | 无 | 上传名单（multipart，字段名 `file`）批量建员工账号，返回问题行与初始密码清单（Base64 的 `.xlsx`） | `server/routes/imports.ts:28-111` |
| `GET /healthz` | 不需登录 | — | — | 健康检查 | `server/app.ts:135-142` |

路由里 `:id` 不是正整数时返回 404。（`server/routes/accounts.ts:14-17`）`/api/` 下未知路径与非 GET/HEAD 的未知路径返回 404 `NOT_FOUND`；其他 GET 路径回单页应用的 `index.html`（`no-cache`），`/assets/` 下的文件长期缓存。（`server/app.ts:109-133`）

### 6. 数据模型

建表在 `server/db/migrations/001_init.sql`。

| 表 | 主要字段 | 约束与含义 | 出处 |
|---|---|---|---|
| `accounts` | `id`、`login_id`（原样保存的登录名）、`login_key`（小写，唯一）、`name`、`department`、`role`、`status`、`disabled_at`、`password_hash`、`must_change_password`、`failed_attempts`、`locked_until`、`created_at` | `role` ∈ `employee`/`canteen`/`admin`；`status` ∈ `active`/`disabled`；食堂管理员没有部门，员工与行政管理员必须有部门 | `001_init.sql:1-18` |
| `sessions` | `token_hash`（SHA-256，主键）、`account_id`、`created_at` | 会话令牌只存哈希；表中没有过期时间，会话在退出、改密码（其他会话）、重置密码、停用时删除 | `001_init.sql:20-25`，`server/plugins/session.ts:10-18`，`server/routes/auth.ts:97,132`，`server/services/accounts.ts:157,183` |
| `menu_days` | `day`（主键）、`status`、`a_name`、`b_name`、`a_spicy`、`b_spicy`、`generation`、`published_at`、`updated_at`、`withdrawn_at`、`voided_count` | 只能是周一到周五；`status` ∈ `published`（放出）/`closed`（不开餐）/`withdrawn`（撤掉）；`published` 当且仅当 A、B 菜名都有；撤掉后重新放出时 `generation` 加 1 | `001_init.sql:27-41`，`server/services/menus.ts:136-143` |
| `orders` | 主键 (`account_id`, `day`)、`choice`、`generation`、`seen_name`、`seen_spicy`、`updated_at` | `choice` ∈ `A`/`B`/`NONE`；`generation` 记下订时的菜单代次，与当前菜单代次不同的订单视为作废；`seen_name`、`seen_spicy` 记下订时所订套餐的菜名与辣标记，用于判断“菜单有调整” | `001_init.sql:43-53`，`server/services/orders.ts:65-71`，`server/services/dayview.ts:26-33` |
| `settings` | `key`、`value` | 现有一项 `system_started_month`（导出可选月份的起点） | `001_init.sql:55-58`，`server/db/migrate.ts:22-25` |
| `schema_migrations` | `name`、`applied_at` | 迁移记录，由迁移程序建 | `server/db/migrate.ts:15` |

“当天不开餐”在数据上有三种来源：这天没有 `menu_days` 行、`status = 'closed'`、`status = 'withdrawn'`。（`server/services/dayview.ts:43-49`）

### 7. 约定

| 约定 | 现状 | 出处 |
|---|---|---|
| 错误体 | `{ error: { code, message, param?, field?, reason?, details? } }`；不回显参数与字段的原值 | `server/lib/errors.ts:5-12,32-38`，`server/app.ts:83-107` |
| 查询参数 | 每个接口声明白名单；未识别的参数名、同名参数出现多次、空值、缺少必填，都返回 400 `INVALID_PARAMETER` 并给出 `param` 与 `reason`（`UNKNOWN_PARAMETER`/`DUPLICATE`/`EMPTY`/`MISSING`），取值格式或范围不对为 `INVALID_FORMAT`/`OUT_OF_RANGE`/`NOT_ALLOWED_VALUE`；没有查询参数的接口也拒绝任何参数 | `server/lib/query.ts:9-27`，`server/lib/errors.ts:1-3,32-34` |
| 请求体 | 字段不合要求返回 400 `INVALID_BODY`，给出 `field`（如 `choices[2].date`）与 `reason`；文本字段去掉前后空格后不能为空；请求体上限 1 MB（超出 413 `BODY_TOO_LARGE`），内容类型不对 415 | `server/lib/body.ts:1-62`，`server/app.ts:60,93-101` |
| 业务冲突 | 409，`code` 表示原因，如 `DEADLINE_PASSED`、`NOT_PUBLISHED`、`LOGIN_ID_EXISTS`、`CANNOT_DISABLE_SELF`、`CANNOT_CHANGE_OWN_ROLE`、`ALREADY_DISABLED`、`NOT_DISABLED`、`ACCOUNT_DISABLED` | `server/lib/errors.ts:43-44`，`server/services/menus.ts:162-164`，`server/services/accounts.ts:61-66,129-132,153-154,165` |
| 未登录与无权 | 401 `UNAUTHENTICATED`；角色不符 403 `FORBIDDEN`；前端遇 401 转登录页，遇 403 `PASSWORD_CHANGE_REQUIRED` 转设置密码页 | `server/lib/errors.ts:40-41`，`web/src/api.ts:39-50`，`web/src/App.tsx:45-54` |
| 改数据请求的来源检查 | `/api/` 下非 GET/HEAD 请求带 `Origin` 时，其主机须等于 `Host`、`X-Forwarded-Host` 或对外地址的主机，否则 403 `FORBIDDEN_ORIGIN`；不带 `Origin` 时不检查 | `server/app.ts:68-81` |
| 会话 Cookie | `lunch_session`，`HttpOnly`、`Secure`、`SameSite=Lax`、`Path=/`；令牌 32 字节随机数；因带 `Secure`，浏览器须经 HTTPS（或 localhost）访问 | `server/plugins/session.ts:8,14-26`，`e2e/run.sh:20-24` |
| 密码存储 | scrypt（N=16384，r=8，p=1，64 字节，16 字节随机盐）；登录名不存在时也做一次同样参数的校验，使耗时一致 | `server/lib/password.ts:3-25,44-49`，`server/routes/auth.ts:50-53` |
| 时间 | 所有日期与 9:30 截止按北京时间（固定 UTC+8）计算；某天截止时刻为当天 `01:30Z`；接口返回的时刻带 `+08:00` | `server/lib/time.ts:1-49` |
| 日期显示 | 前端用 `Intl.DateTimeFormat('zh-CN')`，时刻按 `Asia/Shanghai` 显示 | `web/src/time.ts:1-5` |
| 前端时间 | 前端按接口返回的 `now` 校准与服务器的时差，倒计时等按服务器时刻（含测试时钟）推算 | `web/src/session.tsx:24-31` |
| 排序 | 文本按 `Intl.Collator('zh-CN', { numeric: true })`；部门按拼音序，没有部门的排最后 | `server/lib/collate.ts:1-17` |
| 日志 | JSON 结构化，级别 `info`；请求只记方法、去掉查询串的路径、请求 ID，响应只记状态码；错误只记类型、错误码与调用帧，不记消息原文；去掉 Cookie、`X-Test-Token` 与 `Set-Cookie`；业务拒绝记 `info`（只含错误码），未预期错误记 `error` | `server/lib/log.ts:1-36`，`server/app.ts:83-107` |
| 未捕获异常 | 记 `fatal` 后退出进程 | `server/main.ts:11-18,48-51` |
| 并发 | 订餐、改菜单、撤菜单、停用与改账号在事务中对相关行加锁（`for update`/`for share`）；输错密码的计数用单条语句原子累加 | `server/services/orders.ts:41-48`，`server/services/menus.ts:111-112,159-160`，`server/services/accounts.ts:127-128,151-152`，`server/routes/auth.ts:59-73` |
| 导出文件中的手机号、邮箱 | 系统不收集手机号、邮箱，导出文件只有工号、姓名、部门、当月次数，没有需要脱敏的列；代码中没有脱敏函数 | `server/db/migrations/001_init.sql:1-16`，`server/lib/xlsx.ts:116-126` |

### 8. 只供测试的入口与开关

| 入口 | 行为 | 出处 |
|---|---|---|
| 测试时钟（请求头 `X-Test-Token` + `X-Test-Now`） | 只在服务设置了 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时生效：令牌相同（按哈希定时比较）时，这一次请求按 `X-Test-Now`（须带时区偏移的 ISO 8601 时刻）判断截止、锁定等；令牌不对 403 `TEST_TOKEN_INVALID`；时刻格式不对 400 `INVALID_PARAMETER`（`param` 为 `X-Test-Now`）；只带令牌不带时刻时按真实时间。未设置令牌时两个请求头都被忽略 | `server/plugins/test-clock.ts:13-26`，`server/app.ts:69` |
| 集成测试注入 | `buildApp` 可传入日志输出流，测试用它检查日志内容；`createPool` 可指定 `search_path` 到独立 schema | `server/app.ts:56-58`，`server/db/pool.ts:10-20`，`test/integration/helpers.ts:22-48` |
| 核验账号 | 测试环境准备命令建 `QA-C01`（食堂管理员）、`QA-E01`（员工，“核验部”），口令为 `E2E_ACCOUNT_PASSWORD` | `e2e/scripts/setup-test-env.mjs:72-106` |
| 端到端用例的数据 | 用例自建账号与菜单，登录名、部门带运行号前缀，日期落在 2030～2099 年随机挑的空闲周；结束时停用自建账号、撤掉测试周菜单 | `README.md:47`，`e2e/support/env.ts:16-21` |

### 9. 测试

| 层级 | 文件 | 出处 |
|---|---|---|
| 单元 | `server/lib/{collate,password,query,time,xlsx}.test.ts`、`server/services/dayview.test.ts` | `vitest.config.ts:4` |
| 集成（真实 PostgreSQL） | `test/integration/{accounts,auth,counts-exports,imports,logging,menus,orders,permissions,spa}.int.test.ts` | `vitest.integration.config.ts:5` |
| 端到端（Playwright，对部署好的服务） | `e2e/tests/{accounts,auth,counts,export,import,menu,mobile,order,permissions}.spec.ts` | `e2e/playwright.config.ts:3-4` |

冒烟集 `.ai-delivery/smoke/` 中没有用例。

## 二、产品层

### 1. 角色与权限

| 角色 | 代码中的值 | 能做的事 | 首页 | 出处 |
|---|---|---|---|---|
| 员工 | `employee` | 订餐、看自己的订单、改自己的密码 | `/order` | `server/routes/orders.ts:12`，`web/src/session.tsx:60-62` |
| 食堂管理员 | `canteen` | 菜单管理、份数统计、月度导出、改自己的密码；不能订餐（订餐接口与页面不对食堂管理员开放），没有部门 | `/canteen/menu` | `server/routes/menus.ts:45`，`server/routes/counts.ts:14`，`server/routes/exports.ts:11`，`001_init.sql:15` |
| 行政管理员 | `admin` | 账号管理、名单导入、月度导出、改自己的密码；也能像员工一样订餐，必须有部门 | `/order` | `server/routes/accounts.ts:29`，`server/routes/imports.ts:18`，`server/routes/exports.ts:11`，`server/routes/orders.ts:12` |

权限在服务端由每个接口的 `guard` 检查（见技术层第 5 节）；前端对无权的路由原地显示“无权限”页，不请求该页数据，导航只列出本角色可用的入口。（`server/plugins/session.ts:42-51`，`web/src/App.tsx:22-31`，`web/src/components/Layout.tsx:8-27`）

预置账号：库中还没有任何账号时，启动程序建出行政管理员 `A001`（姓名“预置行政管理员”，部门“行政部”），首次登录须设置新密码。（`server/services/accounts.ts:9,25-37`）

### 2. 页面

| 路径 | 页面 | 角色 | 主要内容 | 出处 |
|---|---|---|---|---|
| `/login` | 登录 | 不需登录 | 登录名 + 密码；登录后须改密码的转 `/password`，否则回到 `next` 指定的站内路径或本角色首页 | `web/src/pages/LoginPage.tsx:26-30` |
| `/password` | 修改密码 | 任意 | 首次登录或重置后只填新密码与确认；平时还要填当前密码 | `web/src/pages/PasswordPage.tsx:30` |
| `/order` | 订餐 | 员工、行政管理员 | 选周（本周、下周、之后有菜单的周），每天选 A、B 或“不吃”，一次保存；显示今天距 9:30 的剩余时间；已截止、不开餐的日子只读 | `web/src/pages/OrderPage.tsx:25-80,150-202` |
| `/my-orders` | 我的订餐 | 员工、行政管理员 | 本周与下周每天：A/B 与菜名、辣标记、“不吃”、“还没选（不选按不吃处理）”、“当天不开餐”、“菜单有调整”（附原菜名） | `web/src/pages/MyOrdersPage.tsx:16,55-71` |
| `/canteen/menu` | 菜单管理 | 食堂管理员 | 按周填 A、B 菜名与辣标记；改已放出的菜单前确认受影响人数；撤掉某天菜单；已截止的日子只读 | `web/src/pages/CanteenMenuPage.tsx:50,92,133,148,182-308` |
| `/canteen/counts` | 份数统计 | 食堂管理员 | 选本周或下周的某天（缺省今天，周六、周日缺省下周一），看 A、B、总份数与按部门的份数；未截止时注明数字可能变化 | `web/src/pages/CanteenCountsPage.tsx:22-24,36,79` |
| `/export` | 月度导出 | 食堂管理员、行政管理员 | 选月份（缺省上个月，没有上个月时为本月），看摘要后下载 Excel；导出本月时提示月底重新导出 | `web/src/pages/ExportPage.tsx:24-47,71` |
| `/admin/accounts` | 账号管理 | 行政管理员 | 按关键字、角色、部门、状态筛选；建账号、编辑、停用、重新启用、重置密码；临时密码只显示一次；自己的“停用”按钮不可用，自己的角色不可改 | `web/src/pages/AdminAccountsPage.tsx:47-53,153,185-256,341` |
| `/admin/import` | 名单导入 | 行政管理员 | 下载模板、上传 `.xlsx`、列出问题行、在本页下载初始密码清单（离开后不能再下载） | `web/src/pages/AdminImportPage.tsx:28,56-74,107-111` |
| `/` | 首页 | — | 未登录转 `/login`；须改密码转 `/password`；否则转本角色首页 | `web/src/App.tsx:33-38` |
| 其他路径 | 找不到页面 | 任意 | “找不到这个页面”，回到首页 | `web/src/App.tsx:73,78-87` |

手机适配：员工与行政管理员在手机宽度下有底部导航（订餐、我的订餐、密码）；样式在 760px 与 380px 以下有窄屏规则。（`web/src/components/Layout.tsx:40-72`，`web/src/styles.css:162,239,250`）

### 3. 业务规则

**截止**

| 规则 | 出处 |
|---|---|
| 某天的截止时刻是当天北京时间 9:30；9:30 整及以后算已截止 | `server/lib/time.ts:19-25` |
| 截止同时适用于员工的新订、改订、取消，以及食堂管理员对当天菜单的修改与撤销 | `server/services/orders.ts:53-59`，`server/services/menus.ts:115-118,161-163` |

**菜单**

| 规则 | 出处 |
|---|---|
| 菜单按周维护，只有周一到周五；某天要开餐须同时填 A、B 菜名，只填一个时整次保存被拒（400 `MENU_INCOMPLETE`）；两个都空表示不开餐 | `server/services/menus.ts:66-76`，`001_init.sql:39-40` |
| 保存即放出，不设草稿；放出时间不受限制 | `server/services/menus.ts:120-128` |
| 已放出、未截止的日子不能用“清空两个菜名”改成不开餐，须先撤掉（400 `WITHDRAW_REQUIRED`） | `server/services/menus.ts:77-82` |
| 一次保存多天、其中有已截止的日子：只拒绝已截止的日子，其他照常保存，返回 `saved` 与 `rejected` | `server/services/menus.ts:108-155` |
| 撤掉某天菜单：只能在当天 9:30 前、对已放出的日子；当天已订 A/B 的订单作废，记下作废份数；订了的员工看到“当天不开餐”；这天不再计入份数与次数，员工也不能再订 | `server/services/menus.ts:158-177`，`server/services/dayview.ts:46-49`，`server/routes/counts.ts:29-36`，`server/services/exports.ts:39` |
| 撤掉后、当天 9:30 前可以重新放出这天菜单；原订单不恢复，员工须重新订 | `server/services/menus.ts:136-143`，`server/services/dayview.ts:50` |
| 菜单有调整：员工所订套餐当前的菜名或辣标记，与员工提交时看到的不同，就在这天订单上显示“菜单有调整”和原菜名；员工重新提交这天后标记消失；改菜单前，食堂管理员看到每个被改套餐会影响多少已订的人 | `server/services/dayview.ts:25-33`，`server/services/orders.ts:65-71`，`server/services/menus.ts:85-106` |
| 节假日：没有单独的节假日设置；没有放菜单的日子员工不能订 | `server/services/orders.ts:61-64`，`server/services/dayview.ts:43-45` |

**订餐**

| 规则 | 出处 |
|---|---|
| 每天的选择是 `A`、`B` 或 `NONE`（不吃）；取消就是改成“不吃”，没有单独的“已取消”状态；没有选的日子按不吃处理，不计入份数与次数 | `001_init.sql:46`，`web/src/pages/OrderPage.tsx:200-202`，`server/routes/counts.ts:37-41` |
| 一次可提交某一周至多 5 天；已截止的日子返回 `DEADLINE_PASSED`（附当时的选择与菜名），没有菜单或已撤掉的日子返回 `NO_MENU`，其余照常保存；返回本周 A、B、不吃的天数与还没选的日子 | `server/services/orders.ts:38-84` |
| 员工只能查看本周及以后的订单，只能看和改自己的订单 | `server/routes/orders.ts:19-24,43`，`server/services/orders.ts:86-88` |
| 停用的账号与食堂管理员不能订餐（提交时在事务中重新检查） | `server/services/orders.ts:42-45` |

**份数统计**

| 规则 | 出处 |
|---|---|
| 只能查本周、下周的周一到周五 | `server/routes/counts.ts:18-20` |
| 份数 = 这天当前菜单代次下订着 A（或 B）的订单数；按订餐人当前所属部门分组；在用的员工、行政管理员的部门都列出（没有订的记 0）；各部门相加等于总份数 | `server/routes/counts.ts:37-65` |
| 这天没有菜单返回 `menu: 'none'`，撤掉返回 `menu: 'withdrawn'` 与撤掉时间，份数为 0 | `server/routes/counts.ts:29-36` |
| 9:30 前也能看，返回 `deadlinePassed: false`，页面注明尚未截止、数字可能变化 | `server/routes/counts.ts:26`，`web/src/pages/CanteenCountsPage.tsx:79` |

**月度导出**

| 规则 | 出处 |
|---|---|
| 可选月份从 `system_started_month` 到本月 | `server/services/exports.ts:62-75`，`server/routes/exports.ts:13-20` |
| 计数口径：这个月里某天菜单为已放出、订单属于当前菜单代次、选择为 A 或 B，且这天已过 9:30 截止，算 1 次；9:30 前改成不吃的、没选的、撤掉的日子不算；不记录是否到场，订了没来吃的照算 | `server/services/exports.ts:16-21,33-44` |
| 导出本月时只计到已过截止的最后一天（今天未到 9:30 时计到昨天），页面提示月底重新导出 | `server/lib/time.ts:66-70`，`server/services/exports.ts:17-21`，`web/src/pages/ExportPage.tsx:71` |
| 列出的人：在用的员工与行政管理员全部列出（没订的记 0，包括那个月之后才建的账号）；当月次数大于 0 的停用账号与食堂管理员也列出（月中被改成食堂管理员的人按产品负责人的决定 HT-0001 列出；规格 A-08、FR-063 的文字只列员工、行政管理员与停用账号，没有随之修改） | `server/services/exports.ts:23-27,45-50` |
| 文件：`.xlsx`，文件名 `订餐次数_YYYY年M月.xlsx`，工作表“订餐次数”，表头“工号、姓名、部门、当月次数”，每人一行，按部门（拼音序，没有部门的排最后）再按工号排序；没有合计行，不标注停用；工号列为文本格式 | `server/lib/xlsx.ts:116-126`，`server/services/exports.ts:29-31,77-80` |
| 导出文件不含手机号、邮箱（系统不收集） | `server/lib/xlsx.ts:120-122` |

**账号与登录**

| 规则 | 出处 |
|---|---|
| 登录名即工号（食堂管理员、行政管理员也用工号式登录名，同一字段）；登录时去掉前后空格、不区分大小写；登录名不能重复（不区分大小写），重复时 409 `LOGIN_ID_EXISTS` 并说明已有账号的姓名与部门 | `server/routes/auth.ts:45-48`，`001_init.sql:4`，`server/services/accounts.ts:52-66` |
| 登录名或密码不对：401“账号或密码不正确”；连续输错 5 次锁定 15 分钟（423 `ACCOUNT_LOCKED`，返回解锁时刻），锁定期间正确密码也不能登录；锁定到期后从 0 重新计数；登录成功清零 | `server/routes/auth.ts:11-12,31-37,54-88` |
| 停用的账号：密码正确时 403 `ACCOUNT_DISABLED`“该账号已停用，不能登录。如有疑问请联系行政部。”；密码不对时仍提示“账号或密码不正确” | `server/routes/auth.ts:57-78` |
| 建账号：行政管理员填登录名、姓名、角色；员工与行政管理员必须填部门（从已有部门选或输入新部门，不单独维护部门表），食堂管理员没有部门；系统生成 10 位临时密码（字母与数字，去掉易混字符），只在响应中返回一次；首次登录须设置新密码 | `server/routes/accounts.ts:59-69`，`server/services/accounts.ts:45-59,95-98`，`server/lib/password.ts:32-42` |
| 编辑账号：可改姓名、部门、角色，不能改登录名；不能改自己的角色；停用的账号须先重新启用再编辑；改成食堂管理员时部门清空，且未截止、订着 A/B 的订单改为不吃；改部门后份数按新部门统计 | `server/routes/accounts.ts:71-86`，`server/services/accounts.ts:120-148` |
| 停用：不能停用自己；停用时未截止、订着 A/B 的订单改为不吃（不再计入份数），已截止的记录保留（仍计入导出），该账号的所有会话删除；停用的账号可以重新启用，启用时清除锁定 | `server/services/accounts.ts:100-118,150-172` |
| 密码规则：至少 8 位，同时包含字母和数字；改密码时须填当前密码（须改密码时不需要）与两次新密码；改后该账号的其他会话失效，当前会话保留 | `server/lib/password.ts:27-30`，`server/routes/auth.ts:107-136` |
| 重置密码：行政管理员为任一账号生成新的临时密码（只显示一次），旧密码立即失效，清除锁定，删除该账号所有会话，对方登录后须先设置新密码 | `server/services/accounts.ts:174-187` |
| 会话没有过期时间，没有自动退出登录 | `001_init.sql:20-24`，`server/plugins/session.ts:28-39` |

**名单导入**

| 规则 | 出处 |
|---|---|
| 只收 `.xlsx`（按文件名与能否解析判断）；第一个工作表第一行须是“工号、姓名、部门”；完全空白的行忽略；一次最多 1000 行；上传上限 10 MB（服务端防滥用的技术保护，超出时提示“文件太大（超过 10 MB）”）；只收一个文件。文件不合要求时 400 `INVALID_FILE`，一行都不导入 | `server/lib/xlsx.ts:5-6,39-67`，`server/app.ts:36,66`，`server/routes/imports.ts:10-61` |
| 逐行校验：缺工号、姓名或部门的行，工号与系统中已有账号（含停用账号）相同的行，同一文件内工号重复的行（这几行都不导入，原因写“文件内工号重复（第 x、y 行）”）不导入；其余行正常建成员工账号 | `server/lib/xlsx.ts:73-110`，`server/routes/imports.ts:62-94` |
| 导入的账号角色都是员工，部门按文件中的部门名；每人生成临时密码，首次登录须改密码；结果返回总行数、新建数、问题行（行号、原值、原因），以及初始密码清单 `初始密码_N人.xlsx`（工号、姓名、初始密码，按工号排序） | `server/routes/imports.ts:71-110`，`server/lib/xlsx.ts:128-138` |
| 导入模板 `员工名单模板.xlsx`：工作表“员工名单”，只有表头，工号列为文本格式 | `server/lib/xlsx.ts:140-146`，`server/routes/imports.ts:20-26` |
