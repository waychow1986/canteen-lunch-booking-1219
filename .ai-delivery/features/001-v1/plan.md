# 编码计划：员工中午提前订餐（午餐预订系统）

## 0. 目标与依据

- 目标：从零建一个网页系统，实现规格 `spec.md`（已接受）的全部功能需求 FR-001～FR-084、业务规则 BR-001～BR-008、安全要求 SEC-001～SEC-007，通过意图 AC1～AC16 与规格 AC-101～AC-117，画面按已批准原型（`prototype/`，第 2 轮）与规格第 10 节观感检查点 LF-001～LF-018。
- 依据：意图第 4 版；规格；原型；人的答案 Q1～Q5、R1～R18；产品负责人对规格的退回意见（FR-079）；计划审查意见（第 1 轮，7 条，处理见第 14 节）；人对计划审查的回答（2026-12-19 04:09：SP-1 列出当月次数大于 0 的食堂管理员、SP-2 维持规格原文、10 MB 上传上限保留为技术保护；2026-12-19 04:40：SP-1 的决定记为 HT-0001，不退回规格，在计划里写明处理方式）；计划审查意见（第 2 轮，3 条，处理见第 14 节）。仓库只有 README，没有系统现状文件，没有已有约定需要沿用，下面的技术做法都是本次新定。
- 回退方式：本次是新系统首次上线，没有旧版本可回退。上线后出问题时：① 撤下服务 `web`（停止部署），用户无法再访问；② 数据库 `db` 中已建的账号、菜单、订单留在库里，不自动删除（重新上线修复版时继续使用；确定放弃时由技术负责人在依赖管理中删除该实例）；③ 撤不回：已经发给员工的临时密码、已经下载走的导出文件与初始密码清单，离开系统后撤不回。代码层面回退合并提交即可。

## 1. 自行决定的技术做法与理由

| 编号 | 决定 | 理由（指回的需求或约束） |
|---|---|---|
| T-01 | 一个服务 `web`：Node.js 22 + TypeScript；后端 Fastify 5，同一进程提供 `/api/*` JSON 接口和前端静态文件 | 项目宪章“优先选择满足已批准需求的最简单架构”；规模 300 人、3 种角色，一个进程足够；同源部署省掉跨域与第二个服务 |
| T-02 | 前端 React（单页应用）+ react-router + Vite 构建，样式从原型 `style.css` 移植，不引入 UI 组件库 | 原型有确认对话框、单选卡片、倒计时、复制按钮等交互（LF-003～LF-016）；按原型样式移植最能保证观感一致 |
| T-03 | 数据库 PostgreSQL 16（依赖 `db`，推荐平台容器）；数据访问用 `pg` 直接写 SQL，不用 ORM；迁移是 `server/db/migrations/*.sql`，应用启动时在事务内按文件名顺序执行，用 advisory lock 防止并发执行，已执行的记在表 `schema_migrations` | 需要持久保存账号与订单，服务容器没有持久存储；表少（6 张），手写 SQL 最简单 |
| T-04 | Excel 读写用 `exceljs`（服务端）；初始密码清单在导入接口里生成 .xlsx，以 base64 随导入结果返回，服务端不保存 | FR-062、FR-080～FR-084；A-10“只能在这次导入的结果页下载” |
| T-05 | 密码用 Node 自带 `crypto.scrypt`（N=16384, r=8, p=1, 16 字节盐，64 字节结果），存为 `scrypt$16384$8$1$<盐b64>$<结果b64>`；临时密码 10 位，从去掉易混字符（0 O 1 l I）的字母数字中用 `crypto.randomInt` 取，保证至少 1 个字母和 1 个数字；校验用 `crypto.timingSafeEqual`。进程启动时用随机口令生成一个假哈希 `DUMMY_HASH`（同样参数，只在内存），登录时账号不存在也对它校验一次，使“账号不存在”与“密码错误”耗时相同 | SEC-003；FR-011（不让人分辨账号不存在还是密码错误，含响应快慢，计划审查意见）；FR-014、FR-016；不引入原生模块。实测本 Pod 300 个并行 scrypt 约 2.8 秒（见第 11 节 H-03） |
| T-06 | 登录会话：随机 32 字节令牌放在 Cookie `lunch_session`（HttpOnly、Secure、SameSite=Lax、Path=/，不设 Max-Age），库里只存令牌的 SHA-256；每个请求都按会话查账号，账号停用、角色变化当次生效。Secure 依据：测试环境与独立核验的地址由平台给出 HTTPS（`runtime/candidate.md`：TLS 在网关终止）；本地 `http://localhost` 在 Chromium 中算安全上下文，Secure Cookie 照常保存（第 11 节 H-06） | A-04“停用立即生效”；SEC-002、SEC-003。规格把“长时间不操作自动退出”列为范围外，所以会话不设过期，只在退出、改密码、重置密码、停用时失效 |
| T-07 | 时间：服务器取当前时刻，按固定 UTC+8 换算北京时间（中国不实行夏令时），不引入日期库；某天截止时刻 = 该日 `09:30:00+08:00`，请求时刻 ≥ 截止时刻即已截止；前端显示一律用服务器给出的日期字符串与 `now`，显示格式用 `Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai'})` | BR-001、A-01“以系统时间为准，不看员工手机上的时间”；组织决策“前端显示日期时间用 Intl.DateTimeFormat” |
| T-08 | 接口入参用手写的校验函数（`server/lib/body.ts`、`server/lib/query.ts`，实现时由 `zod` 改为手写：错误体要逐字段给出本计划 4.1 的 `field`/`reason` 取值，手写更直接，少一个依赖）校验；查询参数一律白名单：未识别的参数名、重复出现的参数、取值不合要求都返回 400 并指明参数名，不回显原值 | 组织约定“查询参数不合要求时返回 400 并指明参数名”；SEC-001 |
| T-09 | 日志用 Fastify 自带的 pino，输出 JSON 行，`level` 写成文字（info/warn/error/fatal）。自定义序列化器，只记白名单字段：请求只记 `method`、`path`（请求地址去掉 `?` 及之后的全部查询内容；路径参数只有账号编号与日期，不含客户内容）、`reqId`，不记请求头、查询内容、远端地址；响应只记 `statusCode` 与 `responseTime`；**错误只记 `type`（构造函数名）、`code`（如 PostgreSQL 的 `23505`、Node 的 `ECONNREFUSED`、本服务的错误码）和 `stack` 中的调用帧（只保留以 `    at ` 开头的行，去掉第一行“类型: 消息”），不记错误消息原文**，也不记 PostgreSQL 错误的 `detail`、`where`、`parameters`（唯一约束冲突的 `detail` 里含工号原值）与 `cause`。为此不用 Fastify 自带的错误处理（它把 `err.message` 当日志消息）：`setErrorHandler` 自己写日志，5xx 记 `error`、消息固定为 `unexpected error`；4xx 记 `info`、消息固定为 `request rejected`，只带本服务错误码；`main.ts` 的进程级未捕获异常记 `fatal`、消息固定为 `uncaught exception`，用同一个错误序列化器。**也不用 Fastify 自带的“找不到路径”处理**（它另写一条 info 日志 `Route GET:<完整地址> not found`，地址含查询内容，自定义序列化器管不到）：`setNotFoundHandler` 自己处理——`/api/*` 及非 GET/HEAD 请求返回 404 `NOT_FOUND`，其余 GET/HEAD 回 `index.html`（单页应用）；只记一条 info，消息固定为 `route not found`，字段只有 `method` 与去掉查询内容的 `path`。另保留 redact `req.headers.cookie`、`req.headers["x-test-token"]`、`res.headers["set-cookie"]` 兜底。不记录任何请求体与响应体，业务代码不得把工号、姓名、部门、菜名、口令写进日志消息，日志消息一律是固定的英文短语。排查未预期错误靠 `type`、`code`、调用帧与 `reqId`，不靠消息原文（错误消息可能夹带客户内容，例如第三方库把取值拼进消息） | SEC-004、AC-116、项目宪章“绝不记录 secret 或客户内容”（计划审查意见：账号搜索 `q`、`department` 会随请求地址进日志；错误消息与 404 日志会带客户内容）；平台边界“凭据不得出现在日志中”；部署声明 `errorLogRules` 按此写法识别 |
| T-10 | 预置行政管理员登录名固定为 `A001`、姓名“预置行政管理员”、部门“行政部”：应用启动时如果 `accounts` 表为空，用机密 `INITIAL_ADMIN_PASSWORD` 建出它，`must_change_password = true`；表不为空时不再读这个机密 | FR-078、A-11；登录名沿用原型示例 A001；行政管理员之后可以改它的姓名与部门（FR-073） |
| T-11 | 部门、工号排序用 `Intl.Collator('zh-CN', {numeric: true})`（部门按中文拼音序，工号按数字大小） | FR-062、R7“按部门、再按工号排序”；份数统计、账号列表的部门顺序同此 |
| T-12 | “重新提交这一天的选择”的口径：订餐页保存时，把这一周还能改的日子（有菜单、未截止）中**员工已有选择（A、B 或不吃）的日子**一起提交；页面上仍是“还没选”的日子不放进提交，保存后仍是“还没选”（列在保存结果的“还没选”里，我的订餐里也显示还没选）。只有放进提交的日子按当前菜单刷新“已看到的菜名”，这些天的“菜单有调整”标记不再显示；不在提交里的日子不动。一周都还没选时也可以保存（提交 0 天），结果照常写明“还没选”的日子 | FR-032、AC3（细化）“保存后写明……还没选的日子”、FR-045、BR-003（“还没选”是独立状态）；FR-040、A-16；员工是在同一页面、看到调整标记后保存的（计划审查意见） |
| T-13 | 上传名单请求体上限 10 MB（超出时按“文件不对”处理，提示“文件太大（超过 10 MB）”，一行都不导入）；其余 JSON 请求体上限 1 MB（Fastify 默认） | 服务端必须有请求体上限（SEC-006 防滥用）；1000 行的名单 .xlsx 约几十 KB，10 MB 不会挡住正常文件。技术负责人 2026-12-19 04:09 决定保留，作为技术保护而非产品规则；列入第 13 节“比规格做窄的地方”与结果信封 `narrowings`，并在实现报告中写明 |
| T-14 | 防跨站请求：Cookie SameSite=Lax；改数据的接口只接受 `application/json`（导入只接受 `multipart/form-data`），并检查请求头 `Origin`（有就必须与本站同源，否则 403 `FORBIDDEN_ORIGIN`） | SEC-002；项目宪章“安全与隐私” |
| T-15 | 不做脱敏函数：本系统不收集手机号、邮箱（BR-007），导出只有工号、姓名、部门、次数四列（FR-062、FR-066），没有要脱敏的字段 | 组织约定“导出文件中的手机号、邮箱一律脱敏”在本次没有适用对象；不为它建指不回需求的机制。今后加入手机号或邮箱时再按约定建公用脱敏函数 |
| T-16 | 并发一致性：订单写入事务先 `SELECT … FROM accounts WHERE id = 本人 FOR SHARE`，确认仍是 `status = active` 且 `role ∈ {employee, admin}`，不是时整次不写入（停用 → 401 `UNAUTHENTICATED`；改成食堂管理员 → 403 `FORBIDDEN`）；停用、改角色先 `SELECT … FOR UPDATE` 锁账号行再连带取消订单。加锁顺序固定为“账号行 → 菜单行（按日期升序）→ 订单行”，撤掉菜单只锁菜单行，不会形成环 | AC10、A-04、A-06：停用或改角色之后不能再有该账号的 A/B 订单写入并计入份数（计划审查意见：提交已过登录检查、尚未写入时恰好被停用） |

## 2. 改哪些文件与顺序

全部是新建文件（仓库现在只有 README、AGENTS.md 与 `.ai-delivery/`）。编码按下面的顺序做，每一步做完按对应的验收标准在本地提交一次（`git commit`，提交说明写验收标准编号）。

### 2.1 文件清单

| 路径 | 内容 |
|---|---|
| `package.json`、`package-lock.json` | 一个包同时含服务端与前端；脚本 `dev`、`build`、`start`、`lint`、`typecheck`、`test:unit`、`test:integration`；`engines.node >= 22` |
| `tsconfig.json`、`tsconfig.server.json`、`tsconfig.web.json`、`eslint.config.js`、`vite.config.ts`、`vitest.config.ts`、`vitest.integration.config.ts` | 构建、静态检查与测试配置 |
| `Dockerfile`、`.dockerignore` | 两阶段构建：`node:22-bookworm-slim` 中 `npm ci` + `npm run build`；运行阶段只带 `dist/` 与生产依赖，`USER 10001`，`EXPOSE 8080`，`CMD ["node","dist/server/main.js"]` |
| `server/main.ts` | 读环境变量、建连接池、执行迁移、预置 A001、启动监听 `0.0.0.0:8080`；捕获 `uncaughtException`/`unhandledRejection` 记 fatal 后退出 |
| `server/app.ts` | `buildApp(config)`：注册插件、鉴权钩子、测试时钟钩子、错误处理（`setErrorHandler`）、找不到路径的处理（`setNotFoundHandler`：`/api/*` 回 404，未匹配的非 `/api` GET 回 `index.html`）、各路由与静态文件（T-09）；集成测试用它在进程内建应用 |
| `server/lib/log.ts` | 日志序列化器（请求、响应、错误）与 redact 配置（T-09），`app.ts` 与 `main.ts` 共用 |
| `server/config.ts` | 从 `AIDH_DEP_DB_*`、`AIDH_SECRET_INITIAL_ADMIN_PASSWORD`、`AIDH_SECRET_TEST_HOOKS_TOKEN` 读配置（第 9 节） |
| `server/db/pool.ts`、`server/db/migrate.ts`、`server/db/migrations/001_init.sql` | 连接池（`AIDH_DEP_DB_SSL_MODE` 映射到 `pg` 的 ssl 选项）、迁移执行器、建表 SQL（第 3 节） |
| `server/lib/time.ts` | 北京时间换算、某天截止时刻、本周/下周周一、月份范围（T-07） |
| `server/lib/password.ts` | scrypt 哈希与校验、密码规则检查、临时密码生成（T-05、FR-016） |
| `server/lib/collate.ts` | 部门、工号排序（T-11） |
| `server/lib/errors.ts`、`server/lib/query.ts` | 统一错误体（4.1）、查询参数白名单校验（T-08） |
| `server/lib/xlsx.ts` | 名单解析（FR-080～FR-082）、导出文件与初始密码清单、模板生成（exceljs） |
| `server/plugins/session.ts`、`server/plugins/test-clock.ts` | 会话与角色检查（FR-001、FR-003、FR-014）；测试时钟（第 7 节） |
| `server/routes/auth.ts` | 登录、退出、当前用户、改密码（4.2） |
| `server/routes/menus.ts` | 菜单管理（4.3） |
| `server/routes/orders.ts` | 订餐与我的订餐（4.4） |
| `server/routes/counts.ts` | 份数统计（4.5） |
| `server/routes/exports.ts` | 月度导出（4.6） |
| `server/routes/accounts.ts` | 账号管理（4.7） |
| `server/routes/imports.ts` | 名单导入（4.8） |
| `server/services/*.ts` | 各路由的业务逻辑与 SQL（订单视图计算、计数口径、停用连带取消等，第 6 节）。实现时登录与密码、份数统计的逻辑较短，直接写在 `routes/auth.ts`、`routes/counts.ts` 里；请求体校验放在 `server/lib/body.ts` |
| `server/**/*.test.ts` | 单元测试（纯函数：时间、密码规则、名单行校验、排序、订单视图计算） |
| `test/integration/*.int.test.ts`、`test/integration/helpers.ts` | 集成测试：真实 `db` 的 dev 实例，每次运行建独立 schema（第 8 节） |
| `web/index.html`、`web/src/main.tsx`、`web/src/App.tsx`、`web/src/api.ts`、`web/src/time.ts`、`web/src/styles.css` | 前端入口、路由与角色守卫、接口封装、日期显示、样式 |
| `web/src/components/*` | 顶栏、横向导航、手机底部导航、对话框、提示条、密码显示框（LF-002、LF-008、LF-014） |
| `web/src/pages/LoginPage.tsx`、`PasswordPage.tsx`、`ForbiddenPage.tsx` | 登录、改密码 / 首次设置密码、无权限（LF-001、LF-016、LF-017） |
| `web/src/pages/OrderPage.tsx`、`MyOrdersPage.tsx` | 订餐、我的订餐（LF-003～LF-007） |
| `web/src/pages/CanteenMenuPage.tsx`、`CanteenCountsPage.tsx` | 菜单管理、份数统计（LF-009～LF-011） |
| `web/src/pages/ExportPage.tsx` | 月度导出（LF-012） |
| `web/src/pages/AdminAccountsPage.tsx`、`AdminImportPage.tsx` | 账号管理、名单导入（LF-013～LF-015） |
| `e2e/package.json`、`e2e/package-lock.json`、`e2e/playwright.config.ts`、`e2e/run.sh` | 端到端用例工程（只依赖 `@playwright/test` 与 `exceljs`） |
| `e2e/support/*.ts` | 取地址与测试身份、测试时钟头、按接口造数（建账号并改好密码、放菜单）、挑选空闲的测试周 |
| `e2e/tests/*.spec.ts` | 端到端用例（第 7.6 节） |
| `e2e/scripts/setup-test-env.sh`、`e2e/scripts/setup-test-env.mjs` | 测试环境准备命令：设置 A001 密码，建 QA-C01、QA-E01（第 7.5 节） |
| `docs/dependencies.json`、`deploy/probes/db-probe.sh` | 依赖声明与探测脚本（本次计划已写出） |
| `docs/deployment.json` | 部署声明（本次计划已写出） |
| `.ai-delivery/features/001-v1/runtime/deployment.json` | 开发者命令（本次计划已写出） |
| `README.md` | 追加：本地启动、环境变量、测试命令 |
| `.gitignore` | `node_modules/`、`dist/`、`e2e/node_modules/`、`e2e/test-results/`、`e2e/playwright-report/` |

### 2.2 顺序（每步对应的验收标准）

1. 工程骨架：配置文件、`Dockerfile`、`server/main.ts`、`app.ts`、`config.ts`、迁移与建表、`/healthz`、统一错误体、查询参数校验、日志设置（T-09：请求只记方法与去掉查询内容的路径；自定义 `setErrorHandler`，错误只记类型、错误码与调用帧，不记消息原文与 `detail`；自定义 `setNotFoundHandler`，`/api/*` 回 404、其余 GET 回 `index.html`，日志只记去掉查询内容的路径）、前端空壳与样式、`.gitignore`。确认 `npm run lint/typecheck/build/test:unit` 能跑通。
2. 登录与密码：`password.ts`、会话插件、测试时钟插件、`routes/auth.ts`、预置 A001、登录页、改密码页、首次设置密码的拦截、退出、无权限页与角色守卫。→ AC9（登录部分）、AC12（改自己的密码）、AC-101、AC-102、AC-103、AC-114。
3. 账号管理：`routes/accounts.ts`、部门列表、账号管理页（列表、搜索筛选分页、新建、编辑、停用确认、重新启用、重置密码）。→ AC9、AC10（登录部分）、AC12（重置）、AC-110、AC-111、AC-112、AC-113（登录部分）、AC-117、AC13/AC16（账号管理的权限）。
4. 菜单管理：`routes/menus.ts`、菜单管理页（按周、保存并放出、改菜确认、撤掉确认、截止只读）。→ AC1、AC-104、AC15（食堂一侧）。
5. 订餐与我的订餐：`routes/orders.ts`、订餐页、我的订餐页、手机底部导航。→ AC2、AC3、AC4、AC5、AC6、AC11、AC13、AC15（员工一侧）、AC-115；回补 AC10、AC-113 的订单部分（停用连带取消）。
6. 份数统计：`routes/counts.ts`、份数页。→ AC7、AC10（份数部分）。
7. 月度导出：`routes/exports.ts`、导出页。→ AC8、AC10（导出部分）、AC-105、AC-106、AC-107、AC16。
8. 名单导入：`routes/imports.ts`、模板下载、导入页、初始密码清单。→ AC14、AC-108、AC-109。
9. 端到端用例与测试环境准备脚本（第 7.5、7.6 节），在本地对 `localhost` 全部跑通；375 像素截图自查（AC11、LF-018）；README。

## 3. 数据模型（`server/db/migrations/001_init.sql`）

日期列用 `date`（北京时间的日历日），时刻列用 `timestamptz`。所有“当前时刻”取自请求时刻（测试环境可由测试时钟指定，第 7.3 节），不用数据库的 `now()`。

### 3.1 `accounts` 账号

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `bigserial` 主键 | |
| `login_id` | `text not null` | 工号 / 登录名，按输入去掉前后空格后保存，建好后不能改（BR-006） |
| `login_key` | `text not null unique` | `lower(trim(login_id))`，判断重复与登录查找都用它（A-13）；已停用的也占用 |
| `name` | `text not null` | 姓名，去掉前后空格后不能为空（A-15） |
| `department` | `text null` | 部门，员工与行政管理员必填，食堂管理员为空（BR-005）；`check ((role = 'canteen') = (department is null))` |
| `role` | `text not null` | `employee` / `canteen` / `admin` |
| `status` | `text not null default 'active'` | `active` / `disabled` |
| `disabled_at` | `timestamptz null` | 停用时刻；重新启用时清空 |
| `password_hash` | `text not null` | T-05 格式 |
| `must_change_password` | `boolean not null` | 新建、导入、重置后为 true；设置新密码后为 false（FR-014） |
| `failed_attempts` | `int not null default 0` | 连续输错次数（FR-013、A-18） |
| `locked_until` | `timestamptz null` | 锁定到期时刻 |
| `created_at` | `timestamptz not null` | 创建时刻（账号列表“创建时间”） |

不收集手机号、邮箱（BR-007）。索引：`(status)`、`(department)`。

### 3.2 `sessions` 登录会话

| 字段 | 类型 | 说明 |
|---|---|---|
| `token_hash` | `bytea` 主键 | 会话令牌的 SHA-256 |
| `account_id` | `bigint not null references accounts(id)` | |
| `created_at` | `timestamptz not null` | |

退出时删本会话；改自己的密码时删该账号的其他会话；重置密码、停用时删该账号的全部会话。

### 3.3 `menu_days` 每天的菜单

没有行 = 这天“未放”。

| 字段 | 类型 | 说明 |
|---|---|---|
| `day` | `date` 主键 | 只能是周一到周五（BR-002） |
| `status` | `text not null` | `published`（已放，可订）/ `closed`（保存时 A、B 都留空：不开餐）/ `withdrawn`（已撤掉） |
| `a_name`、`b_name` | `text null` | 菜名；`published` 时都不为空，其余为空 |
| `a_spicy`、`b_spicy` | `boolean not null default false` | 辣标记 |
| `generation` | `int not null default 1` | 撤掉后重新放出时加 1；订单只认同一代的菜单（FR-026、A-17） |
| `published_at`、`updated_at` | `timestamptz null` | |
| `withdrawn_at` | `timestamptz null` | 撤掉时刻（FR-028、FR-055） |
| `voided_count` | `int not null default 0` | 撤掉时作废的订单数（订着 A 或 B 的人数，FR-028） |

### 3.4 `orders` 每人每天的选择

没有行 = “还没选”。取消就是 `NONE`（BR-003、R16）。

| 字段 | 类型 | 说明 |
|---|---|---|
| `account_id` | `bigint references accounts(id)` | 主键之一 |
| `day` | `date` | 主键之一 |
| `choice` | `text not null` | `A` / `B` / `NONE` |
| `generation` | `int not null` | 提交时这天菜单的 `generation` |
| `seen_name` | `text null` | 提交时所选套餐的菜名（选 A/B 时有值），用于“菜单有调整”和“原为……”（FR-040、A-16） |
| `seen_spicy` | `boolean null` | 提交时所选套餐的辣标记 |
| `updated_at` | `timestamptz not null` | |

索引：`(day)`。

### 3.5 `settings` 系统设置

| 字段 | 类型 | 说明 |
|---|---|---|
| `key` | `text` 主键 | 只有 `system_started_month`（值 `YYYY-MM`：第一次迁移时的北京时间月份，月度导出可选月份的起点，FR-067、A-09） |
| `value` | `text not null` | |

### 3.6 `schema_migrations`

`name text primary key, applied_at timestamptz not null`（T-03）。

## 4. 接口契约

接口契约写在本节（项目没有系统现状文件）；实现完成后由第 12 步写进系统现状。只有一个服务 `web`，没有服务之间的接口。

### 4.1 通用约定

- 路径前缀 `/api`；请求与响应是 UTF-8 JSON（下载与上传除外）；日期 `YYYY-MM-DD`（北京时间的日历日）；时刻是带 `+08:00` 偏移的 ISO 8601（例 `2026-12-24T09:30:00+08:00`）；月份 `YYYY-MM`。
- 鉴权：登录后靠 Cookie `lunch_session`。除 `POST /api/auth/login`、`GET /healthz` 外都要登录。
- 角色：`employee` 员工、`canteen` 食堂管理员、`admin` 行政管理员。每个接口写明允许的角色；其他角色一律 403 `FORBIDDEN`，不返回任何数据（FR-003、SEC-002）。
- 必须先设置新密码的账号（`mustChangePassword = true`）：只能调用 `GET /api/me`、`PUT /api/me/password`、`POST /api/auth/logout`，其余返回 403 `PASSWORD_CHANGE_REQUIRED`（FR-014、AC-102）。
- 错误体：`{"error": {"code": string, "message": string, "param"?: string, "field"?: string, "reason"?: string, "details"?: object | array}}`。`message` 是给人看的中文说明；不回显用户提交的原值（组织约定）。
- 公共错误码：

| HTTP | code | 何时 |
|---|---|---|
| 400 | `INVALID_PARAMETER` | 查询参数不合要求；`param` 为参数名，`reason` 为 `MISSING`（缺少）/ `EMPTY`（空值）/ `INVALID_FORMAT`（格式不对）/ `OUT_OF_RANGE`（超出范围）/ `NOT_ALLOWED_VALUE`（不在允许的取值里）/ `DUPLICATE`（同一参数出现不止一次）/ `UNKNOWN_PARAMETER`（未识别的参数名） |
| 400 | `INVALID_BODY` | 请求体字段不合要求；`field` 为字段路径（如 `choices[2].choice`），`reason` 同上取值另加 `REQUIRED`（必填项为空或只有空格） |
| 401 | `UNAUTHENTICATED` | 没有登录或会话已失效（含账号已停用，A-04） |
| 403 | `FORBIDDEN` | 角色无权使用 |
| 403 | `PASSWORD_CHANGE_REQUIRED` | 见上 |
| 403 | `FORBIDDEN_ORIGIN` | `Origin` 不是本站（T-14） |
| 403 | `TEST_TOKEN_INVALID` | 测试时钟已开启但 `X-Test-Token` 不对（第 7.3 节） |
| 404 | `NOT_FOUND` | 资源不存在（如账号编号不存在） |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 内容类型不对 |
| 500 | `INTERNAL_ERROR` | 未预期的错误（记 error 日志） |

- 未识别的查询参数名：本服务所有接口一律拒绝（400 `INVALID_PARAMETER`，`reason = UNKNOWN_PARAMETER`）。
- 前端收到 401 时转到登录页（FR-001）；收到 403 `FORBIDDEN` 时显示无权限页；收到 403 `PASSWORD_CHANGE_REQUIRED` 时转到设置新密码页。

### 4.2 登录与密码

**`GET /healthz`**（不鉴权）：执行 `select 1`（2 秒超时）。成功 200 `{"status":"ok"}`；数据库不可用 503 `{"status":"unavailable"}`。

**`POST /api/auth/login`**（不鉴权）
- 请求：`{"loginId": string, "password": string}`；都必填。
- 判定顺序（FR-011～FR-013、A-18）：按 `login_key` 找账号 → 找不到：对 `DUMMY_HASH` 做一次 scrypt 校验（结果丢弃，T-05），再返回 401 `INVALID_CREDENTIALS` → 锁定未到期：423 `ACCOUNT_LOCKED`（不计次，不看密码）→ 锁定已到期：清零次数与锁定 → 密码不对：次数加 1，到 5 次时 `locked_until = 当前 + 15 分钟`，返回 401 `INVALID_CREDENTIALS`（第 5 次也返回 401，第 6 次起返回 423）→ 密码对但账号停用：403 `ACCOUNT_DISABLED` → 成功：次数清零，建会话，`Set-Cookie`。
- 200：`{"account": Me}`（`Me` 见下）。
- 错误：400 `INVALID_BODY`；401 `INVALID_CREDENTIALS`（“账号或密码不正确”）；403 `ACCOUNT_DISABLED`（“该账号已停用，不能登录。如有疑问请联系行政部”）；423 `ACCOUNT_LOCKED`（“连续输错 5 次，账号已锁定，请 15 分钟后再试，或联系行政部重置密码”，`details: {"lockedUntil": 时刻}`）。

**`POST /api/auth/logout`**：删本会话并清 Cookie。204。

**`GET /api/me`**（任何已登录角色）：200 `Me`：
```
{
  "id": number, "loginId": string, "name": string, "department": string | null,
  "role": "employee" | "canteen" | "admin",
  "mustChangePassword": boolean,
  "now": 时刻,            // 服务器当前时刻（测试环境可能是测试时钟），前端倒计时以它为准
  "today": 日期,          // 北京时间的今天
  "thisWeekStart": 日期,  // 本周周一（A-12：周六、周日为刚过去这一周的周一）
  "nextWeekStart": 日期
}
```

**`PUT /api/me/password`**（任何已登录角色）
- 请求：`{"currentPassword"?: string, "newPassword": string, "confirmPassword": string}`。`mustChangePassword = true` 时不需要 `currentPassword`（LF-016），否则必填。
- 校验（全部检查，一次返回全部问题）：`currentPassword` 不对 → `CURRENT_PASSWORD_WRONG`；`newPassword` 不足 8 位或缺字母或缺数字 → `PASSWORD_POLICY`（FR-016）；两次不一致 → `PASSWORD_MISMATCH`。当前密码输错不计入登录锁定。
- 200：`{"account": Me}`；`must_change_password` 置 false；删除该账号的其他会话。
- 400：`{"error": {"code": "PASSWORD_INVALID", "message": ..., "details": [{"field": "currentPassword" | "newPassword" | "confirmPassword", "reason": "CURRENT_PASSWORD_WRONG" | "PASSWORD_POLICY" | "PASSWORD_MISMATCH" | "REQUIRED"}]}}`。

### 4.3 菜单（食堂管理员 `canteen`）

**`GET /api/menus/week?start=YYYY-MM-DD`**
- 参数 `start`：必填，必须是周一；任何周都可以看（FR-020 上一周 / 下一周）。不是周一 → 400 `INVALID_PARAMETER`，`reason = OUT_OF_RANGE`。
- 200：
```
{
  "weekStart": 日期, "weekEnd": 日期(周五), "now": 时刻,
  "published": boolean,   // 这一周是否已有任何一天保存过（决定按钮写“保存并放出”还是“保存修改”，LF-009）
  "days": [ {
    "date": 日期, "weekday": 1..5,
    "status": "unpublished" | "published" | "closed" | "withdrawn",
    "deadline": 时刻, "deadlinePassed": boolean,
    "a": {"name": string, "spicy": boolean} | null,
    "b": {"name": string, "spicy": boolean} | null,
    "orderedCounts": {"A": number, "B": number} | null,   // published 时：当前订着 A、B 的人数（FR-028）
    "withdrawnAt": 时刻 | null, "voidedCount": number | null
  } ]  // 恰好 5 项，周一到周五
}
```

**`POST /api/menus/week/preview`**：请求同下面的 `PUT`，不改数据，给确认框用（FR-024、LF-010）。200：
```
{ "changes": [ {"date": 日期, "package": "A" | "B",
               "oldName": string, "newName": string, "oldSpicy": boolean, "newSpicy": boolean,
               "affectedCount": number } ] }   // 修改后会看到“菜单有调整”的人数
```
只列已放出且有改动的套餐。校验错误与 `PUT` 相同。

**`PUT /api/menus/week`**
- 请求：`{"weekStart": 日期, "days": [{"date": 日期, "a": {"name": string, "spicy": boolean}, "b": {"name": string, "spicy": boolean}}]}`；`days` 只含这次要保存的日子（1～5 项，日期在这一周的周一到周五内、不重复）。菜名去掉前后空格后判断是否为空（A-15）。
- 整次校验（不通过则一天都不保存）：只填了一个菜名 → 400 `MENU_INCOMPLETE`，`details: [{"date": 日期, "missing": "A" | "B"}]`（FR-021、AC-104）；某天当前是 `published` 而 A、B 都留空 → 400 `WITHDRAW_REQUIRED`，`details: [{"date": 日期}]`（A-02：前端先弹撤掉确认，再调撤掉接口）；格式错误 → 400 `INVALID_BODY`。
- 逐天处理：这天已过截止 → 不保存，进 `rejected`（A-03、FR-027）；两个都填 → 状态变 `published`（原来是 `withdrawn` 时 `generation + 1`，FR-026）；两个都空且原来未放 / `closed` → `closed`；原来 `withdrawn` 且两个都空 → 不变。
- 200：`{"saved": [日期], "rejected": [{"date": 日期, "reason": "DEADLINE_PASSED"}], "week": 同 GET 的响应}`。
- 前端：`rejected` 不为空时，在页面顶部提示“X 月 X 日已过截止时间 9:30，当天菜单不能再修改或撤销，修改没有保存”（FR-027）。

**`POST /api/menus/{date}/withdraw`**（FR-025）
- 这天必须是 `published` 且未截止。作废：这天 `status = withdrawn`、记 `withdrawn_at`、`voided_count` = 这天同代订单中 `choice in (A,B)` 的人数；订单行不改（员工侧靠 `generation` 与状态判断“当天不开餐”）。
- 200：`{"date": 日期, "withdrawnAt": 时刻, "voidedCount": number}`。
- 错误：400 `INVALID_PARAMETER`（`param = date`）；409 `DEADLINE_PASSED`（“X 月 X 日已过截止时间 9:30，当天菜单不能再修改或撤销”）；409 `NOT_PUBLISHED`（这天没有已放出的菜单）。

### 4.4 订餐与我的订餐（员工 `employee`、行政管理员 `admin`；只操作本人，接口里没有账号参数，AC-115、FR-004）

`DayView`（订餐页与我的订餐共用，公开观察点见第 7.4 节）：
```
{
  "date": 日期, "weekday": 1..5, "isToday": boolean,
  "deadline": 时刻, "deadlinePassed": boolean,
  "menu": "open" | "none" | "withdrawn",       // open：已放可订；none：没放或保存为不开餐；withdrawn：已撤掉（当天不开餐）
  "a": {"name": string, "spicy": boolean} | null,  // menu = open 时有值
  "b": {"name": string, "spicy": boolean} | null,
  "myChoice": "A" | "B" | "NONE" | null,        // null = 还没选；截止后即截止时的选择；menu ≠ open 时为 null
  "adjusted": {"package": "A" | "B", "originalName": string, "originalSpicy": boolean} | null,  // 菜单有调整（FR-040）
  "voidedChoice": "A" | "B" | null              // menu = withdrawn 且本人原来订着同一代的 A/B（FR-039）
}
```

**`GET /api/orders/weeks`**：200 `{"weeks": [{"weekStart": 日期, "weekEnd": 日期, "kind": "this" | "next" | "later"}]}`。本周、下周总在；更后面的周只在其中有 `published` 的日子时出现（FR-030）。

**`GET /api/orders/week?start=YYYY-MM-DD`**
- `start`：必填，周一，且不早于本周周一；否则 400 `INVALID_PARAMETER`（`param = start`，`INVALID_FORMAT` 或 `OUT_OF_RANGE`）。
- 200：`{"weekStart": 日期, "weekEnd": 日期, "now": 时刻, "menuReleased": boolean, "days": [DayView ×5]}`。`menuReleased` = 这一周任何一天有菜单记录（已放、不开餐或已撤掉）；为 false 时前端显示“下周菜单还没放出”（FR-038）。

**`PUT /api/orders/week`**
- 请求：`{"weekStart": 日期, "choices": [{"date": 日期, "choice": "A" | "B" | "NONE"}]}`；0～5 项，日期在这一周内且不重复；格式错误 400 `INVALID_BODY`。`choices` 里没有“还没选”这个取值：前端只放员工已有选择的日子（T-12），没放进来的日子不改动（仍是还没选或原来的选择），也不刷新它的 `seen_*`。
- 事务与加锁：一次提交一个事务，先锁本人账号行（`FOR SHARE`）并确认仍是在用的员工或行政管理员，否则整次不写入并返回 401 `UNAUTHENTICATED`（已停用）或 403 `FORBIDDEN`（已改成食堂管理员）；再按日期升序锁这些天的菜单行（T-16、6.1）。
- 逐天处理（FR-036、R17、A-07）：已过截止 → 不保存，`reason = DEADLINE_PASSED`；这天 `menu ≠ open` → 不保存，`reason = NO_MENU`；否则写入（`generation` = 菜单当前代，选 A/B 时记下当前菜名与辣标记为 `seen_*`，选 NONE 时清空），同样的提交重复做结果不变（SEC-006）。
- 200：
```
{
  "saved": [日期],
  "rejected": [{"date": 日期, "reason": "DEADLINE_PASSED" | "NO_MENU",
                "currentChoice": "A" | "B" | "NONE" | null, "currentDishName": string | null}],
  "summary": {"A": number, "B": number, "NONE": number, "unselected": [日期]},   // 这一周 menu = open 的日子按保存后的状态统计；unselected = 保存后 myChoice = null 的日子
  "week": 同 GET 的响应
}
```
- 前端：`rejected` 中 `DEADLINE_PASSED` 提示“X 月 X 日（周X）已过截止时间 9:30，这天的修改没有保存，仍为 A 土豆烧排骨饭”；`NO_MENU` 提示“X 月 X 日（周X）不开餐，这天没有保存”。

### 4.5 份数统计（食堂管理员 `canteen`）

**`GET /api/counts?date=YYYY-MM-DD`**
- `date`：必填，必须是本周或下周的周一到周五（R10）；否则 400 `INVALID_PARAMETER`（`param = date`）。前端默认今天；今天是周六、周日时默认下周一。
- 200：
```
{
  "date": 日期, "now": 时刻, "deadline": 时刻, "deadlinePassed": boolean,
  "menu": "open" | "none" | "withdrawn", "withdrawnAt": 时刻 | null,
  "a": {"name": string, "spicy": boolean, "count": number} | null,
  "b": {"name": string, "spicy": boolean, "count": number} | null,
  "total": number,
  "departments": [{"department": string, "A": number, "B": number, "total": number}],
  "selectableDates": [日期 ×10]   // 本周、下周的周一到周五
}
```
- 份数 = 这天同代订单中 `choice = A`（或 B）的行数（第 6.3 节）。`departments` 列出当前有在用员工或行政管理员的全部部门（没有份数的记 0），另加有份数但已没有在用账号的部门；部门名为空的（截止后改成食堂管理员的人）记在“（无部门）”。按 T-11 排序。各部门 `total` 相加等于 `total`（AC7）。

### 4.6 月度导出（食堂管理员 `canteen`、行政管理员 `admin`）

**`GET /api/exports/months`**：200 `{"currentMonth": 月份, "months": [月份]}`，从 `settings.system_started_month` 到当月，新的在前（FR-067、A-09）。

**`GET /api/exports/monthly/summary?month=YYYY-MM`**
- `month`：必填，格式 `YYYY-MM`，且在可选范围内；否则 400 `INVALID_PARAMETER`（`param = month`，`INVALID_FORMAT` 或 `OUT_OF_RANGE`），AC-107。
- 200：`{"month": 月份, "isCurrentMonth": boolean, "countedUntil": 日期, "openDays": number, "accountCount": number, "fileName": string}`。`openDays` = 这个月 `published` 且已过截止的日子数（FR-060、FR-064）；`accountCount` = 将导出的人数；`countedUntil` = 当月时为今天（今天截止前不计今天），以前的月份为月末。

**`GET /api/exports/monthly?month=YYYY-MM`**
- 参数同上，错误同上（不合要求时不生成文件）。
- 200：`Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`；`Content-Disposition: attachment; filename="export.xlsx"; filename*=UTF-8''<URL 编码的 订餐次数_YYYY年M月.xlsx>`（FR-065）。
- 文件：一个工作表“订餐次数”；第 1 行表头 `工号 | 姓名 | 部门 | 当月次数`；之后每人一行，工号按文本写入，次数为数字；按部门、再按工号排序（T-11）；没有合计行，不标停用（FR-062）。
- 列出的人与次数：第 6.4 节。部门为空的行（当月次数大于 0 的食堂管理员）“部门”单元格留空，排在所有有部门的行之后，再按工号排序。

### 4.7 账号管理（行政管理员 `admin`）

`Account`：`{"id": number, "loginId": string, "name": string, "department": string | null, "role": "employee" | "canteen" | "admin", "status": "active" | "disabled", "disabledAt": 时刻 | null, "createdAt": 时刻, "isSelf": boolean}`。任何接口都不返回密码哈希（SEC-003）。

**`GET /api/accounts?q=&role=&department=&status=&page=&pageSize=`**
- 参数（都可省略）：`q` 去掉前后空格后 1～50 个字符，按工号（不分大小写）或姓名包含匹配；`role` ∈ `employee`/`canteen`/`admin`；`department` 非空；`status` ∈ `active`/`disabled`；`page` 正整数，缺省 1，不能超过总页数（没有结果时只能是 1）；`pageSize` 1～100 的整数，缺省 20。任一不合要求 → 400 `INVALID_PARAMETER` 指明参数。
- 200：`{"items": [Account], "total": number, "page": number, "pageSize": number, "stats": {"total": number, "disabled": number}}`；`total` 是筛选后的条数，`stats` 是全部账号（LF-013）。按工号排序（T-11）。

**`GET /api/departments`**：200 `{"departments": [string]}`，全部账号（含已停用）用过的部门名，T-11 排序（R5）。

**`POST /api/accounts`**
- 请求：`{"loginId": string, "name": string, "role": "employee" | "canteen" | "admin", "department"?: string}`。去掉前后空格后：`loginId`、`name` 必填；`role` 为 employee/admin 时 `department` 必填；canteen 时部门一律存为空。
- 201：`{"account": Account, "temporaryPassword": string}`（只在这次响应中出现，FR-070、SEC-003）。
- 错误：400 `INVALID_BODY`（`field` 指出缺的项，`reason = REQUIRED`）；409 `LOGIN_ID_EXISTS`，`details: {"loginId", "name", "department"}`（已有账号的信息，含已停用，FR-071），提示“工号 X 已存在（姓名，部门）”。

**`PATCH /api/accounts/{id}`**
- 请求：`{"name"?: string, "department"?: string | null, "role"?: ...}`；带 `loginId` → 400 `INVALID_BODY`（`field = loginId`，`reason = NOT_ALLOWED_VALUE`，“工号不能改”，R14）。
- 规则：自己的账号改成别的角色 → 409 `CANNOT_CHANGE_OWN_ROLE`（FR-079、AC-117）；已停用的账号 → 409 `ACCOUNT_DISABLED`；改成 canteen → 部门清空，并取消这个人还没截止的订单（A-06）；从 canteen 改成 employee/admin → 必须给部门（A-06），否则 400 `INVALID_BODY`（`field = department`，`REQUIRED`）。
- 200：`{"account": Account, "cancelledOrderDates": [日期]}`。

**`GET /api/accounts/{id}/pending-orders`**：200 `{"orders": [{"date": 日期, "choice": "A" | "B"}]}`：这个人还没过截止、订着 A 或 B 的日子（停用确认框列出，FR-074）。

**`POST /api/accounts/{id}/disable`**：停用并把还没截止的 A/B 订单改成 NONE，删除该账号全部会话（FR-074、A-04）。200 `{"account": Account, "cancelledOrderDates": [日期]}`。错误：409 `CANNOT_DISABLE_SELF`（FR-075、AC-110）；409 `ALREADY_DISABLED`。

**`POST /api/accounts/{id}/enable`**：重新启用，清空 `disabled_at`、失败次数与锁定；取消了的订单不恢复（FR-076、A-05）。200 `{"account": Account}`。错误：409 `NOT_DISABLED`。

**`POST /api/accounts/{id}/reset-password`**：生成新临时密码，`must_change_password = true`，清零失败次数与锁定，删除该账号全部会话（FR-077、AC-101）。200 `{"temporaryPassword": string}`。

### 4.8 名单导入（行政管理员 `admin`）

**`GET /api/imports/template`**：下载 `员工名单模板.xlsx`，只有表头一行 `工号 | 姓名 | 部门`（FR-080）。

**`POST /api/imports`**（`multipart/form-data`，字段 `file`，恰好一个文件）
- 文件级检查，任何一项不过都一行不导入（FR-081、AC-108）：400 `INVALID_FILE`，`reason` 与提示：
  - `NOT_XLSX`：扩展名不是 `.xlsx` 或无法按 .xlsx 打开 → “只支持 .xlsx 文件”；
  - `BAD_HEADER`：第一个工作表第 1 行 A～C 列（去掉前后空格）不是“工号、姓名、部门” → “第一行必须是表头：工号、姓名、部门”；其后的列忽略；
  - `TOO_MANY_ROWS`：数据行（不含表头、不含完全空白的行，A-14）超过 1000 → “一次最多 1000 行，这个文件有 N 行”；
  - `FILE_TOO_LARGE`：超过 10 MB（T-13）。
  - 错误体统一附 `"details": {"createdCount": 0}`，前端写明“没有导入任何账号”。
- 逐行检查（FR-082）：单元格是数字时按整数文本读（如 10236）；去掉前后空格后为空的算缺。原因（可同时有多项，`reason` 用“；”连接）：
  - `MISSING_FIELD`：“缺少工号”/“缺少姓名”/“缺少部门”（多项时“缺少姓名、部门”）；
  - `DUPLICATE_EXISTING`：“工号重复：系统中已有账号 X（姓名）”（含已停用，A-13 不分大小写）；
  - `DUPLICATE_IN_FILE`：“文件内工号重复（第 x、y 行）”，这几行都不导入（R9）。
- 通过的行先在事务之外生成临时密码并算好 scrypt 哈希（1000 行约 10 秒，TR-1），再开一个事务逐行 `INSERT … ON CONFLICT (login_key) DO NOTHING` 建成员工账号（`must_change_password = true`、临时密码各不相同），事务里不做哈希计算，不长时间占用连接；插入时因并发撞号（没有插入的行）按 `DUPLICATE_EXISTING` 列入问题行，其临时密码丢弃、不进初始密码清单。
- 200：
```
{
  "totalRows": number, "createdCount": number, "failedCount": number,
  "failedRows": [{"rowNumber": number,  // Excel 行号（含表头，第一条数据是第 2 行）
                  "loginId": string | null, "name": string | null, "department": string | null,
                  "codes": ["MISSING_FIELD" | "DUPLICATE_EXISTING" | "DUPLICATE_IN_FILE"], "reason": string}],
  "passwordList": {"fileName": "初始密码_N人.xlsx", "contentBase64": string} | null   // createdCount = 0 时为 null
}
```
- 初始密码清单 .xlsx：工作表“初始密码”，表头 `工号 | 姓名 | 初始密码`，按工号排序（FR-084）。服务端不保存，离开结果页后不能再下载（A-10）。

## 5. 页面、路由与无障碍名称

### 5.1 前端路由与角色

| 路由 | 页面 | 角色 | 原型 |
|---|---|---|---|
| `/login` | 登录 | 未登录 | login.html |
| `/password` | 修改密码 / 请先设置新密码 | 全部 | password.html |
| `/order?week=YYYY-MM-DD` | 订餐（缺省本周） | employee、admin | order.html |
| `/my-orders` | 我的订餐 | employee、admin | my-orders.html |
| `/canteen/menu?week=YYYY-MM-DD` | 菜单管理（缺省下周） | canteen | canteen-menu.html |
| `/canteen/counts?date=YYYY-MM-DD` | 份数统计 | canteen | canteen-counts.html |
| `/export` | 月度导出 | canteen、admin | export.html |
| `/admin/accounts` | 账号管理 | admin | admin-accounts.html |
| `/admin/import` | 名单导入 | admin | admin-import.html |

- 登录后的首页：employee、admin → `/order`；canteen → `/canteen/menu`。`mustChangePassword = true` 时任何路由都转到 `/password`（AC-102）。
- 无权的路由在原地显示无权限页内容（LF-017），不请求该页的数据；接口另有 403 兜底（FR-003）。
- 导航只列出本角色能用的项（FR-002、LF-008）；员工与行政管理员在宽度 < 768 像素时显示底部导航“订餐 / 我的订餐 / 密码”（LF-002、FR-042）；行政管理员在手机宽度下顶部导航横向可折行，不产生横向滚动。
- 375 像素宽度：员工各页（登录、订餐、我的订餐、密码）不出现横向滚动（AC11、LF-018）；订餐页保存按钮固定在底部导航上方。

### 5.2 关键控件的无障碍角色与可见名称

端到端用例与独立核验按下面的角色与名称定位（Playwright `getByRole`）。名称中的 `{…}` 是变量。

| 页面 | 控件 | 角色 | 可见名称 / 可访问名称 |
|---|---|---|---|
| 公共 | 顶栏退出 | button | 退出 |
| 公共 | 主导航 | navigation | 主导航（链接：订餐、我的订餐、菜单管理、份数统计、月度导出、账号管理、名单导入、修改密码，按角色出现） |
| 公共 | 手机底部导航 | navigation | 底部导航（链接：订餐、我的订餐、密码） |
| 公共 | 出错提示 / 成功提示 | alert / status | 提示文字 |
| 公共 | 对话框 | dialog | 对话框标题 |
| 登录 | 登录名 / 密码 / 按钮 | textbox / textbox(password) / button | 工号 / 登录名；密码；登录 |
| 密码 | 三个输入框、按钮 | textbox(password) / button | 当前密码；新密码；再次输入新密码；保存新密码 |
| 密码 | 页面标题 | heading | 修改密码 或 请先设置新密码 |
| 订餐 | 周切换 | button（`aria-pressed`） | 本周 {M/D}–{M/D}；下周 {M/D}–{M/D}；更后面的周写 {M/D}–{M/D} |
| 订餐 | 每天的卡片 | group | {M}月{D}日 周{X} |
| 订餐 | 卡片内选项 | radio | 套餐 A {菜名}；套餐 B {菜名}；不吃（辣的套餐名称后加“ 辣”） |
| 订餐 | 卡片内状态 | 文本 | 不开餐；当天不开餐；🔒 已截止；菜单有调整；今天 9:30 截止 |
| 订餐 | 保存 | button | 保存本周选择 / 保存下周选择 / 保存这一周选择 |
| 我的订餐 | 两块 | region | 本周；下周 |
| 我的订餐 | 每天一行 | listitem | 以“{M}月{D}日 周{X}”或“今天”开头 |
| 我的订餐 | 去改订 | link | 去改订 |
| 菜单管理 | 翻周 | button | ‹ 上一周；下一周 › |
| 菜单管理 | 每天的卡片 | group | {M}月{D}日 周{X} |
| 菜单管理 | 菜名、辣 | textbox / checkbox | 套餐 A 菜名；套餐 B 菜名；套餐 A 辣；套餐 B 辣 |
| 菜单管理 | 状态标签 | 文本 | 未放；已放；不开餐；已撤掉；已截止 |
| 菜单管理 | 按钮 | button | 保存并放出 / 保存修改；放弃修改；撤掉这天菜单 |
| 菜单管理 | 确认框 | dialog | 保存菜单修改（按钮：保存、取消）；撤掉整天菜单（按钮：确认撤掉、取消） |
| 份数统计 | 日期 | combobox | 日期 |
| 份数统计 | 三块数字 | region | 合计；套餐 A；套餐 B（区域内数字为份数） |
| 份数统计 | 部门表 | table | 按部门（列：部门、A、B、合计；最后一行“合计”） |
| 月度导出 | 月份、按钮 | combobox / button | 月份；导出 Excel |
| 账号管理 | 顶部按钮 | link / button | 批量导入名单；新建账号 |
| 账号管理 | 筛选 | searchbox / combobox | 搜索工号或姓名；角色；部门；状态 |
| 账号管理 | 列表 | table | 账号列表（每行的行名含工号） |
| 账号管理 | 行内按钮 | button | 编辑；重置密码；停用；重新启用 |
| 账号管理 | 新建 / 编辑框 | dialog | 新建账号 / 编辑账号；字段：工号 / 登录名（textbox）、姓名（textbox）、部门（combobox，可输入新部门）、角色（combobox）；按钮：保存、取消 |
| 账号管理 | 密码显示框 | dialog | 账号已建好 / 密码已重置；密码文字的可访问名称“初始密码”或“临时密码”；按钮：复制、完成 |
| 账号管理 | 停用确认 | dialog | 停用账号（按钮：停用、取消） |
| 名单导入 | 文件、按钮 | 文件输入（label“选择名单文件”）/ button | 选择名单文件；开始导入；下载模板 |
| 名单导入 | 结果 | region / table / button | 导入结果；未导入的行；下载初始密码清单；再导入一个文件 |

## 6. 关键规则的实现口径

### 6.1 截止与“今天”（BR-001、A-01、A-12）

- `now` = 请求时刻（测试环境可由测试时钟指定）。北京时间的今天 = `now + 8 小时` 的 UTC 日期。某天截止时刻 = `该日 01:30:00Z`（即 09:30:00+08:00）；`now ≥ 截止时刻` 即已截止。
- 本周周一 = 今天所在 ISO 周（周一～周日）的周一；周六、周日时即刚过去这一周的周一。下周周一 = 本周周一 + 7 天。
- 订单与菜单的每次修改都在一个事务里先 `SELECT … FOR UPDATE` 锁住这天的 `menu_days` 行（没有行时锁不到，按“未放”处理），再判断截止与状态，保证撤掉菜单与员工提交不会交错（FR-039、A-07）。订单提交在锁菜单行之前先给本人账号行加共享锁并确认账号仍可订餐（T-16）；一次锁多天时按日期升序。

### 6.2 员工这天看到什么（`DayView`，FR-031～FR-041、FR-045）

设菜单行 `m`、本人订单行 `o`：
- `m` 不存在或 `m.status = closed` → `menu = none`，`myChoice = null`。
- `m.status = withdrawn` → `menu = withdrawn`，`myChoice = null`；`o` 存在、`o.generation = m.generation` 且 `o.choice ∈ {A,B}` 时 `voidedChoice = o.choice`。
- `m.status = published` → `menu = open`；`o` 不存在或 `o.generation < m.generation`（撤掉后重放，A-17）→ `myChoice = null`；否则 `myChoice = o.choice`。
- `adjusted`：`myChoice ∈ {A,B}` 且当前这一套餐的（菜名, 辣）与 `o.seen_name, o.seen_spicy` 不同 → `{package, originalName: seen_name, originalSpicy: seen_spicy}`；否则 null。只有订了被改的那一套餐的人有标记（FR-040）。员工保存时这天的 `seen_*` 按当前菜单刷新，标记消失（T-12）。
- 菜单改名确认框的人数 `affectedCount` 按同一规则，用改后的值计算。

### 6.3 份数（FR-051～FR-055、AC7、AC10）

`count(A) = 这天 orders 中 generation = m.generation 且 choice = 'A' 的行数`（`m.status = published` 时；否则份数为 0、页面显示不开餐）。不按账号状态过滤：停用与改成食堂管理员时，未截止的订单已改成 NONE（FR-074、A-06）；已截止的保持原样，所以截止后的份数不再变化（FR-052）。部门取账号当前的 `department`（FR-054）。

### 6.4 月度次数与列出的人（FR-061～FR-064、AC8、AC10）

- 某人当月次数 = 当月中满足以下全部条件的日子数：`m.status = published`、`o.generation = m.generation`、`o.choice ∈ {A,B}`、这天已截止（`now ≥ 截止时刻`）。撤掉的日子 `status = withdrawn` 不计（AC15）；“不吃”“没选”不计；不看是否到场（BR-008）。
- 列出的人：`role ∈ {employee, admin}` 且 `status = active` 的全部账号（次数可为 0），加上当月次数 > 0 的其他账号——`status = disabled` 的（A-08），以及 `role = canteen` 的（月中由员工或行政管理员改成食堂管理员的人；产品负责人 2026-12-19 04:09 对 SP-1 的决定：订餐次数用来扣餐补，不能漏扣）。当月次数为 0 的食堂管理员不列出。部门取账号当前的部门（停用账号即停用时的部门；食堂管理员为空）。
- **与规格原文的差异及处理（决定 HT-0001）**：规格 A-08 写“食堂管理员不订餐，不列出”，FR-063 与 AC8（细化）只列员工、行政管理员与停用账号，都没有写进上面这条“当月次数大于 0 的食堂管理员也列出”。产品负责人 2026-12-19 04:40 决定不退回规格，按决定 HT-0001 实现。处理方式：① 实现、集成测试与端到端用例 `export.spec.ts` 都按 HT-0001 写；② **验收与独立核验以 HT-0001 为准**：导出里出现当月次数大于 0 的食堂管理员是预期行为，不是缺陷；规格 A-08“不列出”只对当月次数为 0 的食堂管理员仍然成立；③ 实现报告的自定事项中列出这一条并注明依据 HT-0001，便于核验与验收对照；④ 第 12 步“写进系统现状”按 HT-0001 写导出的人员口径（员工、行政管理员全部列出；停用账号与食堂管理员当月次数大于 0 时列出）。规格文字不改（规格不在本步骤可改范围内）。
- 不按账号创建时间排除：导出以前的月份时，那个月之后才建的在用员工和行政管理员也列出、次数为 0（产品负责人 2026-12-19 04:09 对 SP-2 的决定：维持规格原文）。
- AC8 的例子：3 天截止时订着 A/B（含 1 天没来吃）+ 1 天截止前改成不吃 + 2 天选不吃 → 3。

### 6.5 停用、改角色连带取消（FR-074、A-04、A-06）

“还没截止的订单” = 本人 `orders` 中 `day` 的截止时刻 > `now` 且 `choice ∈ {A,B}` 的行（不限菜单状态）。停用或改成食堂管理员时，事务里先 `SELECT … FOR UPDATE` 锁这个账号行（与订单提交的共享锁互斥，T-16），再改状态或角色，并在同一事务里把这些行改成 `NONE`、清空 `seen_*`，返回这些日期。这样正在进行的订单提交要么在停用之前写完（随后被连带取消），要么在停用之后读到账号已停用而整次不写入。重新启用不恢复（A-05）。

### 6.6 菜单保存与撤掉（FR-021～FR-028、A-02、A-03、R18）

见 4.3 节。前端在“保存修改”前调用 preview 弹“保存菜单修改”确认框（列出“哪天、哪个套餐：原菜名 → 新菜名”和人数）；某天已放出、两个菜名都被清空时，前端先弹“撤掉整天菜单”确认框，确认后调用撤掉接口，再保存其余日子。“撤掉这天菜单”链接直接弹同一确认框。

## 7. 可测性约定

### 7.1 接口契约的位置

本计划第 4 节（实现完成后由第 12 步写进 `.ai-delivery/system-current.md`）。服务 `web` 的对外地址：测试环境与核验中是 `AIDH_SERVICE_WEB_URL`；健康检查 `GET /healthz`。

### 7.2 无障碍角色与可见名称

本计划 5.2 节。

### 7.3 只在测试环境开放的造数入口：测试时钟

- 用途：9:30 截止前后、锁定 15 分钟到期、当月未结束等状态依赖时刻，真实时间下要等很久或不可控（AC4、AC7、AC10、AC15、AC-101、AC-105）。
- 做法：请求同时带 `X-Test-Token: <AIDH_SECRET_TEST_HOOKS_TOKEN 的值>` 与 `X-Test-Now: <带偏移的 ISO 8601 时刻>` 时，这一次请求的 `now` 取 `X-Test-Now`。只影响这一次请求，不改全局状态，所以并发的用例互不干扰。页面上的 `now`（倒计时、默认日期）也取自接口返回的 `now`，所以 Playwright 在浏览器上下文设 `extraHTTPHeaders` 即可让整个页面处在指定时刻。
- 开关：服务没有 `AIDH_SECRET_TEST_HOOKS_TOKEN`（依赖声明中标 `testOnly`，只在测试环境注入；模拟运行环境与正式环境不带）时，应用完全忽略这两个请求头。有这个值而 `X-Test-Token` 不对时返回 403 `TEST_TOKEN_INVALID`；`X-Test-Now` 格式不对返回 400 `INVALID_PARAMETER`（`param = X-Test-Now`）。用例在开头调 `GET /api/me` 断言 `now` 等于设定值，确认时钟生效。
- 理由：这不是新的端点，只是在测试环境给已有接口指定“当前时刻”；没有它就无法在测试环境可重复地验证 9:30 前后的行为。

### 7.4 公开观察点（产品有意改变行为的状态）

| 状态 | 从哪里读 | 取值 |
|---|---|---|
| 是否须先设置新密码 | `GET /api/me` 的 `mustChangePassword` | true / false |
| 登录被拒的原因 | `POST /api/auth/login` 的 HTTP 状态与 `error.code` | 401 `INVALID_CREDENTIALS`；403 `ACCOUNT_DISABLED`；423 `ACCOUNT_LOCKED`（`details.lockedUntil`） |
| 账号状态 | `GET /api/accounts` 的 `status`、`disabledAt` | `active` / `disabled` |
| 员工某天的菜单与选择 | `GET /api/orders/week` 的 `DayView` | `menu`：open / none / withdrawn；`deadlinePassed`；`myChoice`：A / B / NONE / null；`adjusted`：对象或 null；`voidedChoice`：A / B / null |
| 订餐提交中被拒的日子 | `PUT /api/orders/week` 的 `rejected[].reason` | `DEADLINE_PASSED` / `NO_MENU` |
| 食堂看到的某天菜单状态 | `GET /api/menus/week` 的 `days[].status`、`deadlinePassed`、`orderedCounts`、`voidedCount` | unpublished / published / closed / withdrawn |
| 菜单提交中被拒的日子 | `PUT /api/menus/week` 的 `rejected[].reason`；撤掉接口 409 `DEADLINE_PASSED` | `DEADLINE_PASSED` |
| 份数 | `GET /api/counts` | `deadlinePassed`、`a.count`、`b.count`、`total`、`departments[]` |
| 导出范围 | `GET /api/exports/monthly/summary` | `isCurrentMonth`、`countedUntil`、`openDays`、`accountCount` |

### 7.5 测试身份、核验账号与测试环境准备

- 测试身份（部署声明 `testIdentities`）：`E2E_ACCOUNT_PASSWORD`，注入为 `AIDH_SECRET_E2E_ACCOUNT_PASSWORD`，只给准备命令、端到端用例与独立核验，不注入服务。
- 准备命令 `bash e2e/scripts/setup-test-env.sh`（`testEnvironmentSetupCommands`，可重复执行、只建不清）：用 `AIDH_SERVICE_WEB_URL` 访问应用，
  1. 用 `A001` + `E2E_ACCOUNT_PASSWORD` 登录；不成功时用 `A001` + `AIDH_SECRET_INITIAL_ADMIN_PASSWORD`（应用机密的 test 值）登录，并把密码设为 `E2E_ACCOUNT_PASSWORD`；
  2. 账号 `QA-C01`（食堂管理员，姓名“核验食堂”）与 `QA-E01`（员工，姓名“核验员工”，部门“核验部”）不存在时建出来，用返回的临时密码登录并把密码设为 `E2E_ACCOUNT_PASSWORD`；已存在且能用 `E2E_ACCOUNT_PASSWORD` 登录时跳过；已存在但登录不了（被锁或被改）时由 A001 重置密码再设一次；
  3. 不输出任何口令；失败时以非零退出并写明哪一步失败。
- 核验用的登录名：行政管理员 `A001`、食堂管理员 `QA-C01`、员工 `QA-E01`，口令都是 `E2E_ACCOUNT_PASSWORD`。核验需要更多账号（例如两个员工比较、停用、锁定）时，用 `A001` 在账号管理里新建，按页面上显示的临时密码登录。

### 7.6 造数与清理、端到端用例怎么运行

- 造数一律走公开接口：`A001` 建账号（响应里拿临时密码 → 登录 → 设新密码）、`QA-C01` 或用例自建的食堂管理员放菜单、员工提交订单；时刻用 7.3 节的测试时钟。
- 隔离：每次运行生成运行号 `RUN = <时间戳36进制><4位随机>`；建的账号登录名以 `e2e-{RUN}-` 开头，部门名以 `E2E-{RUN}-` 开头；每个用例随机挑 2030～2099 年中的一周作为“测试周”，先 `GET /api/menus/week` 确认 5 天都是 `unpublished` 才用（否则换一周），所有日期、`X-Test-Now` 都落在这一周及其前后，避免与同时运行的用例和冒烟共用日期。
- 清理：没有删除账号、删除订单的产品功能，也不为测试新增。用例结束时（`afterAll`）把自己建的账号停用；测试周的菜单在截止前撤掉。残留数据只在测试环境，带运行号前缀，不影响其他用例。
- 运行：`bash e2e/run.sh`（第 8 节）。`run.sh` 在 `e2e/` 下 `npm ci`；读取镜像里预装的 Playwright 版本，与 `e2e/package.json` 锁定的 `@playwright/test` 版本不同时，安装同版本（`npm i --no-save @playwright/test@<预装版本>`），浏览器用镜像里 `PLAYWRIGHT_BROWSERS_PATH` 已有的 Chromium，不下载浏览器；然后 `npx playwright test`（4 个 worker，失败保留截图与 trace 到 `e2e/test-results/`）。访问地址取 `AIDH_SERVICE_WEB_URL`，缺失时退出并报错；不关闭 TLS 证书校验。
- 用例文件与覆盖（每个文件独立可跑，用例互不依赖）：

| 文件 | 覆盖 |
|---|---|
| `auth.spec.ts` | AC9、AC12、AC-101、AC-102、AC-103、AC-114、AC10（登录部分） |
| `permissions.spec.ts` | AC13、AC16、AC-115（员工直接打开管理路由看到无权限；接口返回 403；员工 X 看不到 Y 的订单） |
| `menu.spec.ts` | AC1、AC-104、AC15（撤掉、截止后不能改、重新放出）、FR-024 确认框人数 |
| `order.spec.ts` | AC2、AC3（含只选部分日子保存：没选的日子在保存结果与我的订餐里仍是“还没选”）、AC4（含一次提交中某天已截止）、AC5、AC6（含只重新提交另一天时，被调整那天的标记仍在）、AC15（员工一侧） |
| `mobile.spec.ts` | AC11：375×812 视口下登录、看菜单、订一周、改订、取消，每步断言 `document.documentElement.scrollWidth ≤ 375` |
| `counts.spec.ts` | AC7（含按部门相加等于合计）、AC10（停用后未截止订单不计份数） |
| `export.spec.ts` | AC8（含例子：3 次）、AC10（停用前已截止的次数仍在）、月中改成食堂管理员且当月次数大于 0 的人仍列出（SP-1 决定）、AC-105、AC-106、AC-107；下载文件用 exceljs 解析断言 |
| `accounts.spec.ts` | AC-110、AC-111、AC-112、AC-113、AC-117 |
| `import.spec.ts` | AC14（10 行中 2 行有问题 → 建 8 个并列出 2 行）、AC-108、AC-109；名单文件由用例用 exceljs 现场生成 |

- 只能由开发者测试证明的：AC-116（日志不含口令与客户内容）由集成测试断言：捕获 pino 输出，执行登录（含账号不存在、密码错误）、改密码、建账号（含工号重复 409）、重置密码、按姓名搜索账号（`GET /api/accounts?q=<中文姓名>`）、按部门筛选（`department=<部门名>`）、名单导入、月度导出，以及下面几次人为触发的错误与找不到路径之后，检查日志里没有这些口令、工号、姓名、部门名（原文与 URL 编码两种形式都查），也没有 `?` 之后的查询内容：
  - 两次 500：集成测试在自己建的应用实例上（`buildApp` 之后、`ready` 之前，只在测试代码里注册，产品代码没有这个路由）加一个路由，① 抛出消息里含工号与姓名的普通 `Error`（如 `new Error("E9001 张三 boom")`）；② 抛出模拟唯一约束冲突的 PostgreSQL 错误对象（`code = "23505"`，`detail` 含工号原值）。断言：各有一条 `level = error`、`msg = "unexpected error"` 的日志，`err.type`、`err.code`（②为 `23505`）、`err.stack`（调用帧）存在，`err` 中没有 `message`、`detail` 字段，整条日志里没有工号与姓名；响应体是 500 `INTERNAL_ERROR`，同样不含这些值。
  - 两次找不到路径：`GET /api/no-such-path?q=<中文姓名>&department=<部门名>`（断言 404 `NOT_FOUND`）与 `GET /no-such-page?q=<中文姓名>`（断言返回 `index.html`）；断言日志里只有 `msg = "route not found"` 与不含查询内容的 `path`，没有 `Route GET:` 开头的消息。
  - 一次 4xx：工号重复建账号（409），断言日志 `msg = "request rejected"`，只带错误码。

  独立核验可另读测试环境日志作参考。

## 8. 开发者命令（`.ai-delivery/features/001-v1/runtime/deployment.json`）

| 类别 | 命令 | 内容 | 全量运行一次的大致用时 |
|---|---|---|---|
| `developerSetupCommands` | `npm ci` | 安装依赖 | 约 1 分钟 |
| `staticAnalysis` | `npm run lint`；`npm run typecheck` | ESLint（typescript-eslint、react-hooks）；`tsc --noEmit`（`tsconfig.json`：服务端与测试代码；`tsconfig.web.json`：前端） | 约 40 秒 |
| `build` | `npm run build` | `tsc -p tsconfig.server.json` 输出 `dist/server`；`vite build` 输出 `dist/web` | 约 30 秒 |
| `developerTests` | `npm run test:unit` | vitest 单元测试（`server/**/*.test.ts`、`web/src/**/*.test.ts(x)`）：截止与周计算、密码规则与临时密码、名单行校验与文件内重复、排序、`DayView` 计算、计数口径、查询参数校验 | 约 15 秒 |
| `integrationTests` | `npm run test:integration` | vitest + Fastify `inject`，对着 `db` 的 dev 实例（`AIDH_DEP_DB_*`）：每次运行建独立 schema `it_<随机>`、执行迁移、结束时删除；覆盖第 4 节每个接口的成功与错误码、权限矩阵（3 角色 × 全部接口）、测试时钟、AC-116 日志检查、登录时账号不存在与密码错误的耗时差（各 20 次取中位数，差值小于较大者的 50%）、停用与订单提交并发（两个连接交错执行，断言停用后份数里没有该账号）；dev 实例的数据库用户需要建 schema 的权限（9.1） | 约 2 分钟 |
| `functionalTests` | `bash e2e/run.sh` | 第 7.6 节的 Playwright 端到端用例，由平台在测试环境部署后执行 | 约 8 分钟（含 `npm ci` 约 30 秒） |

- 集成测试不需要也不设计“无数据库”模式；缺少 `AIDH_DEP_DB_*` 时直接失败并说明缺哪个变量。
- 编码会话本地自测：`npm run dev`（服务端 `tsx watch` + Vite 开发服务器代理 `/api`），或 `npm run build && npm start` 后用 Playwright 对 `http://localhost:8080` 跑 `e2e`（本地运行时自行给应用和用例设同一个临时的 `AIDH_SECRET_TEST_HOOKS_TOKEN`）。

## 9. 依赖与部署声明

### 9.1 外部依赖（`docs/dependencies.json`，本次已写出）

| 依赖 | 推荐 | 接入字段（注入为 `AIDH_DEP_DB_*`） | 探测脚本 |
|---|---|---|---|
| `db`：PostgreSQL 16 | `container`（`postgres:16-bookworm`，以 UID/GID 999 运行，数据目录 `PGDATA` 设在挂载路径下的子目录 `pgdata`，5 GiB；口令由平台生成 `DB_PASSWORD`） | `ADDRESS`（目标，“主机:端口”）、`DATABASE`、`USER`、`PASSWORD`（机密）、`SSL_MODE`（disable / require / verify-full） | `deploy/probes/db-probe.sh`：python3 标准库实现 PostgreSQL 启动与认证（明文、MD5、SCRAM-SHA-256，可选 TLS），认证后执行 `SHOW server_version`；没有具名约束，`results` 为空 |

- `realInstance`：dev、test 都是真实实例（项目宪章“外部 integration 必须针对真实测试服务”）。
- 没有其他外部服务；不对接任何公司系统（意图“不做的事”）。
- 应用只实现 `AIDH_DEP_DB_AUTH_MODE = credential`（用户名 + 口令）。
- 权限：应用（dev、test、正式）只需要目标数据库 `public` 模式的建表权限；集成测试每次运行建独立 schema `it_<随机>` 并在结束时删除，所以 **dev 实例**的数据库用户还需要在该数据库上建 schema 的权限（`CREATE ON DATABASE`）。推荐的平台容器中用户就是库的所有者，天然具备；改选共享实例或客户提供时须给 dev 用户这项权限。已写进依赖声明 `purpose` 与 `sharing.description`（计划审查意见）。

### 9.2 应用自身的值（`docs/dependencies.json` 的 `secrets`）

| 名称 | 注入为 | 环境 | 说明 |
|---|---|---|---|
| `INITIAL_ADMIN_PASSWORD` | `AIDH_SECRET_INITIAL_ADMIN_PASSWORD` | dev、test；`requiredInProduction` | 预置 A001 的初始密码（T-10、A-11）。库里已有账号时不读 |
| `TEST_HOOKS_TOKEN` | `AIDH_SECRET_TEST_HOOKS_TOKEN` | test；`testOnly` | 测试时钟的令牌（7.3 节） |

### 9.3 部署声明（`docs/deployment.json`，本次已写出）

- 服务 `web`：构建上下文 `.`、构建文件 `Dockerfile`，端口 8080，`healthPath = /healthz`，对外。镜像以 `USER 10001` 运行。
- `testEnvironmentSetupCommands`：`bash e2e/scripts/setup-test-env.sh`（7.5 节）。
- `testIdentities`：`E2E_ACCOUNT_PASSWORD`（7.5 节）。
- `externalDomains`：`registry.npmjs.org`（build、install、test）；`registry-1.docker.io`、`auth.docker.io`、`production.cloudflare.docker.com`（build，拉基础镜像 `node:22-bookworm-slim`）。
- `operations.errorLogRules`：`app-error-log`（`structured`，字段 `level` 取值 `error`、`fatal`，消息字段 `msg`，`high`）。应用只在 5xx（`msg = "unexpected error"`）与进程级未捕获异常（`msg = "uncaught exception"`）时写这两个级别；找不到路径、4xx 只记 info（T-09）。
- `fullEndToEndCommands`：本次不写。本次是第一次交付，全量端到端与本次的 `functionalTests` 完全相同，两处都写会在同一测试环境同时跑两遍；以后的交付在加新用例时把本次用例登记为全量命令。

### 9.4 应用读取的环境变量

`AIDH_DEP_DB_ADDRESS`、`AIDH_DEP_DB_DATABASE`、`AIDH_DEP_DB_USER`、`AIDH_DEP_DB_PASSWORD`、`AIDH_DEP_DB_SSL_MODE`（缺省按 `disable`）、`AIDH_SECRET_INITIAL_ADMIN_PASSWORD`（库里没有账号时必填，缺少时启动失败并记 fatal，不打印值）、`AIDH_SECRET_TEST_HOOKS_TOKEN`（可无）、`PORT`（缺省 8080）。不读仓库里的任何连接信息，也不写死地址。

## 10. 风险

### 10.1 规格本身的问题

- SP-1 月中改成食堂管理员的人不出现在导出里（已决定）：规格 A-08 写“食堂管理员不订餐，不列出”，FR-063 只列员工与行政管理员，这个人当月已截止的次数会漏扣餐补。产品负责人 2026-12-19 04:09 决定：食堂管理员账号当月次数大于 0 时也列一行。计划按此决定实现（6.4 节）。**与规格原文不一致之处**：FR-063、A-08、AC8（细化）中“列出的人”的写法未改。产品负责人 2026-12-19 04:40 决定不退回规格（决定 HT-0001）；处理方式见 6.4 节：验收与核验以 HT-0001 为准，实现报告列为自定事项并注明依据，第 12 步把导出的人员口径按决定写进系统现状。
- SP-2 导出以前的月份会列出那个月之后才建的在用账号（已决定）：产品负责人 2026-12-19 04:09 决定维持规格原文，不按创建时间排除，次数记 0。规格无需改动。
- 其他：无。规格与意图、原型、人的答案逐条对照，没有发现矛盾或做不到的条目。

### 10.2 技术风险

| 编号 | 风险 | 应对 |
|---|---|---|
| TR-1 | 名单导入 1000 行时要做 1000 次 scrypt：本 Pod 实测 300 次约 2.8 秒（4 个线程），1000 次约 10 秒；测试环境的 CPU 配额现在取不到（环境事实“暂时取不到：quota”），可能更慢，若网关有请求时限可能超时 | 导入时把 libuv 线程池设为 8（`UV_THREADPOOL_SIZE=8`，写在 Dockerfile）；端到端用例用 10 行文件；集成测试测 1000 行的用时。若测试环境中 1000 行超过 60 秒，后备：临时密码改用 N=4096 的 scrypt 参数（临时密码是 10 位随机串，强度足够；用户设新密码时改回 N=16384），在实现报告中写明 |
| TR-2 | 平台执行端到端命令的镜像中 Playwright 版本与锁定版本不同 | `run.sh` 按预装版本安装同版本的 `@playwright/test`（7.6 节），不下载浏览器 |
| TR-3 | 本 Pod 的 Node 是 v26，镜像用 Node 22 | 代码只用 Node 22 已有的 API；`engines` 写 `>=22`；镜像内构建时再跑一次 `tsc` |
| TR-4 | 测试环境的数据只增不减（没有删除功能） | 带运行号前缀，停用自建账号；导出、份数页面的数据量在测试环境会逐渐变大，但不影响用例断言（只断言自己部门、自己账号的行） |
| TR-5 | 会话不过期（规格把自动退出列为范围外） | 退出、改密码、重置、停用都会让会话失效；Cookie 不设 Max-Age，关闭浏览器即失效 |
| TR-6 | Docker Hub 拉取基础镜像受域名放行或限流影响 | 已在 `externalDomains` 声明；构建失败时以平台反馈为准，必要时由技术负责人指定镜像源（不在本计划内自行更换） |

### 10.3 拆分建议

建议不拆，作为一个交付实现：功能虽多（9 个页面、约 25 个接口），但都在一个服务、一张数据模型上，彼此依赖紧（订单依赖菜单与账号，份数与导出依赖订单），拆开反而要为前一个交付做临时入口。2.2 节已按验收标准分 9 步、逐步提交，便于中途查看。

如技术负责人认为一次完成不了，可拆成两个交付，先后进行：

1. 交付一（核心订餐）：骨架、登录与密码、账号管理（单个新建、编辑、停用 / 启用、重置）、菜单管理、订餐、我的订餐、份数统计 → AC1～AC7、AC9～AC13、AC15、AC16 与相应的 AC-1xx。
2. 交付二（月底与批量）：月度导出、名单导入 → AC8、AC14、AC-105～AC-109。

## 11. 待验证假设与后备做法

| 编号 | 假设 | 验证方式 | 不成立时的后备 |
|---|---|---|---|
| H-01 | `postgres:16-bookworm` 以 UID/GID 999、`PGDATA` 在挂载路径的子目录时能正常初始化并启动 | 第 6 步平台创建实例并跑探测脚本 | 改用 `bitnami/postgresql`（默认非 root 1001）等镜像，修改依赖声明后重新批准 |
| H-02 | 探测脚本的 SCRAM-SHA-256 实现能通过 PostgreSQL 16 的认证 | 本 Pod 没有 PostgreSQL，只验证了连不上时写 `reachable: false`、对方提前断开时写 `authenticated: false`；第 6 步平台探测时验证 | 若认证失败，按平台反馈修正脚本（只改探测脚本） |
| H-03 | 名单导入 1000 行在测试环境 60 秒内完成 | 集成测试与端到端测用时 | TR-1 的后备 |
| H-04 | 平台执行端到端命令时允许访问 `registry.npmjs.org` | 第 8 步准备测试环境 | 已在 `externalDomains` 声明，等待平台管理员确认放行 |
| H-05 | 测试环境的网关把 `X-Test-Token`、`X-Test-Now` 请求头原样转发给服务 | 准备测试环境后用例开头断言 `GET /api/me` 的 `now` | 若被网关去掉，改用 Cookie（`test_now`、`test_token`）承载同样的值，同样只在服务有令牌时生效 |
| H-06 | 端到端用例、准备命令与独立核验访问的服务地址 `AIDH_SERVICE_WEB_URL` 是 HTTPS，浏览器会保存带 Secure 的会话 Cookie（`runtime/candidate.md`、`runtime/independent-test.md` 都写明对外服务得到 HTTPS 地址；本地自测用 `http://localhost`，Chromium 把 localhost 当安全上下文） | `e2e/run.sh` 与准备命令开头检查地址以 `https://` 开头（或主机是 localhost / 127.0.0.1），否则报错退出并写明原因；登录后的用例开头断言 `GET /api/me` 返回 200 | 地址是非 localhost 的 http 时：增加配置 `AIDH_CONFIG_COOKIE_SECURE`（缺省 `true`），只有显式设为 `false` 时才去掉 Secure，并在依赖声明 `secrets` 中声明为非机密配置、只在该环境设置；正式环境始终保留 Secure。不按请求头 `X-Forwarded-Proto` 判断（可被伪造） |

## 12. 需要决定的事项

无新的事项。SP-1、SP-2 与 10 MB 上限已由人回答（第 10.1、13 节）；SP-1 的决定与规格 FR-063、A-08 原文不一致，产品负责人 2026-12-19 04:40 已决定不退回规格，处理方式见 6.4 节。

## 13. 比规格做窄的地方

- 名单导入（FR-080、FR-081）：上传文件超过 10 MB 时一行都不导入，提示“文件太大（超过 10 MB）”（4.8 节 `FILE_TOO_LARGE`、T-13）。规格没有大小上限，“上传名单文件的大小上限”是范围外的产品规则；这里是服务端防滥用的技术保护，1000 行的 .xlsx 只有几十 KB，正常使用不受影响。技术负责人 2026-12-19 04:09 决定保留；同时写进结果信封 `narrowings` 与实现报告。

## 14. 计划审查意见的处理

### 14.1 第 1 轮

7 条意见全部采纳，没有不同意的。

| 意见 | 处理 | 位置 |
|---|---|---|
| 日志会记下请求地址里的查询内容（阻断） | 请求日志只记方法与去掉查询内容的路径，不记请求头；错误不记 PostgreSQL 的 `detail` 等字段；AC-116 的日志检查加入按姓名搜索、按部门筛选、工号重复与一次 500 | T-09、2.2 第 1 步、7.6、第 8 节 |
| 整周提交时“还没选”的日子 | 没有选择的日子不放进提交，保存后仍是还没选；只有提交里的日子刷新“菜单有调整”；允许提交 0 天 | T-12、4.4、7.6 `order.spec.ts` |
| 停用与订单提交并发 | 订单事务先对本人账号行加共享锁并确认可订餐；停用、改角色先加排他锁；固定加锁顺序；集成测试覆盖并发 | T-16、4.4、6.1、6.5、第 8 节 |
| Secure Cookie 要求 HTTPS 地址 | 列为待验证假设 H-06，附检查与后备 | T-06、第 11 节 |
| 依赖声明“只用 public”与集成测试建 schema 矛盾 | 保留集成测试独立 schema（并发运行互不干扰），依赖声明写明 dev 实例需要建 schema 的权限 | 9.1、`docs/dependencies.json` |
| 登录耗时能区分账号是否存在 | 账号不存在时也对假哈希校验一次；集成测试比较耗时 | T-05、4.2、第 8 节 |
| 10 MB 上限未列入做窄；导入在事务里算哈希 | 列入第 13 节（人已决定保留）；哈希改在事务之前算好 | T-13、第 13 节、4.8 |

### 14.2 第 2 轮

3 条意见全部采纳，没有不同意的。

| 意见 | 处理 | 位置 |
|---|---|---|
| AC-116 的日志检查要求没有工号，但 T-09 记错误消息 | 两种建议都采用：未预期的错误只记 `type`、`code` 与调用帧，不记消息原文（`stack` 去掉第一行）；用自定义 `setErrorHandler` 代替 Fastify 自带的错误日志（它把消息当日志消息）。日志检查同时注入消息含工号的普通错误，以及 `detail` 含工号的模拟唯一约束冲突，断言两者都不进日志 | T-09、2.1 `server/lib/log.ts`、2.2 第 1 步、7.6、9.3 |
| Fastify 自带的 404 日志消息带完整地址 | 第 1 步用 `setNotFoundHandler` 自己处理找不到路径，日志消息固定为 `route not found`，只记去掉查询内容的路径；日志检查加两次带查询内容的 404（`/api/*` 与页面路径） | T-09、2.1 `server/app.ts`、2.2 第 1 步、7.6 |
| 规格 FR-063、A-08、AC8（细化）没有写进 SP-1 的决定 | 按产品负责人 04:40 的决定不退回规格；在 6.4 节写明处理方式：验收与核验以 HT-0001 为准，实现报告列为自定事项，第 12 步写进系统现状 | 0、6.4、10.1、12 |
