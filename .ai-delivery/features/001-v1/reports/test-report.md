# 测试报告：员工中午提前订餐（午餐预订系统）· 第 9 步独立核验 · 第 3 轮（按评审意见重验受影响条目）

## 第 3 轮重验范围

- 测试环境：`AIDH_SERVICE_WEB_URL`（服务 `web`，candidateSha 9b748d64a23b），2026-12-19，健康检查 200；测试时钟按计划 7.3 节。
- 输入：`recheck.round = 3`、`basis = affected`、`items = null`，`findings` 为 AI 评审的 3 条意见；实现报告“修复说明”评审 1～3。
- 判断受影响条目（只重验这些，`results` 只写这些，其余由平台沿用上一轮结论）：
  - 评审 1（并发输错不锁定，改了登录接口的计次、清零与锁定判断）：AC-101（锁定，补并发输错：恰好 5 个、4 个、20 个同时输错）、AC9（登录）、AC12（改密与重置后登录）、AC-102（临时密码登录后须改密）、AC-103（改密接口也加了参数检查，见评审 3）。
  - 评审 2（实现报告写明只补测试、没改代码）：拿不准时一并重验，按意见里的场景重验 AC15（订了 A、B 的日子 9:30 前撤掉且不重新放出，截止后份数为 0、当月导出次数不含这天）。
  - 评审 3（14 个接口开头加了查询参数检查，涉及登录、退出、改密、菜单预览/保存/撤掉、订餐保存、账号新建/修改/停用/重新启用/重置、名单上传）：用到这些接口的条目都可能受影响，重验 AC1、AC3、AC6（预览确认框）、AC10、AC-110、AC-111、AC-113、AC-117、AC14、AC13、AC16、AC-115（`PUT /api/orders/week?accountId=…`）、AC-107（同一约定的月份参数）。
  - 不重验：AC2、AC4、AC5、AC7、AC8、AC11、AC-104～AC-106、AC-108、AC-109、AC-112、AC-114、AC-116、LF-001～LF-018——这一轮没有改它们用到的页面或计算（AC4 的截止判断、AC7/AC8 的计数口径未改；评审 3 只在接口开头加检查，前端不带查询参数），上一轮结论沿用。
- 做法同第 1 轮：Playwright（Chromium）临时脚本在仓库外 `/tmp/qa3`，用完即弃；账号用 A001 现场新建，登录名前缀 `qa9r3-<运行号>-`；测试周在 2040～2099 年中随机挑 5 天都未放菜单、且整周在同一个月的一周。口令与临时密码在证据中一律替换为 `***`。证据文件以 `r3-` 开头。

## 第 3 轮逐条结论

运行号 `qa9r3-2z228`。

### AC-101 连续输错 5 次锁定（含并发输错）— 第 3 轮：达标（met）

- 预期（FR-013、SEC-006、R3、A-18）：测试时钟 T0 = 2063-04-11 10:00:00。顺序输错 5 次都提示“账号或密码不正确”（401），第 6 次正确密码被拒并提示锁定（423，`lockedUntil` = 10:15:00）；10:14:59 仍锁定，10:15:00 起正确密码能登录。并发：同一时刻同时发 N 个错密码请求，N ≥ 5 时之后用正确密码登录被拒（锁定），N = 4 时之后能登录（4 次不锁）。锁定期间行政重置后，临时密码立即能登录且须先改密。
- 实际：顺序 1～5 次 401 `INVALID_CREDENTIALS`；第 6 次正确密码 423 `ACCOUNT_LOCKED`，`lockedUntil` 2063-04-11T10:15:00+08:00；10:14:59 仍 423；10:15:00 200。界面上锁定账号用正确密码登录，红框提示“连续输错 5 次，账号已锁定，请 15 分钟后再试，或联系行政部重置密码。”，停在登录页。并发（每种一个新账号）：5 个同时输错 ×3 次 → 之后正确密码都 423；6 个 → 423；20 个 ×2 次（各请求 17～18 个 401、2～3 个 423）→ 之后都 423；4 个 ×2 次 → 之后正确密码 200（边界下侧不锁）。锁定中的 `lr` 由 A001 重置后，在原锁定期内（10:00:01）用临时密码 200、`mustChangePassword = true`，旧密码 401。
- 证据：`evidence/steps/r3-auth.txt`；`evidence/screens/r3-lock-01-locked-correct-password-1440.png`。

### AC9 建账号与登录 — 第 3 轮：达标（met）

- 预期：A001 在账号管理新建员工（工号、姓名、部门）与食堂管理员后，对话框显示一次初始密码；对方用它在同一个“工号 / 登录名”框登录、先设置新密码，之后员工进 `/order`、食堂管理员进 `/canteen/menu`；错密码、不存在的账号都提示“账号或密码不正确”。
- 实际：新建 `qa9r3-2z228-e1`（员工，QA9R3部）、`qa9r3-2z228-c1`（食堂管理员）都弹出“✅ 已建好账号…初始密码…密码只显示这一次，请转告本人”；两人用初始密码登录先到“请先设置新密码”，设置后员工到 `/order`、食堂管理员到 `/canteen/menu`。错密码与不存在的账号都在登录页提示“账号或密码不正确，请重新输入。”。
- 证据：`evidence/steps/r3-auth.txt`；`evidence/screens/r3-auth-01-create-employee-dialog-1440.png`、`r3-auth-02-create-canteen-dialog-1440.png`、`r3-auth-03-first-login-must-change-390.png`、`r3-auth-06-after-set-order-390.png`、`r3-auth-07-canteen-after-first-login-1440.png`、`r3-auth-08-wrong-password-1440.png`、`r3-auth-09-no-account-1440.png`（截图前把密码文字替换为示例文字）。

### AC12 修改自己的密码、行政重置密码 — 第 3 轮：达标（met）

- 预期：当前密码不对不保存；改成功后新密码能登、旧密码不能登；A001 重置后旧密码立即失效、原会话失效，临时密码只显示一次，用它登录须先设置新密码。
- 实际：e1 在“修改密码”填错当前密码 → “当前密码不对。”，未保存；填对 → “密码已修改。下次登录请使用新密码。”；接口旧密码 401、新密码 200；界面旧密码停在登录页、新密码进订餐页。A001 点“重置密码”弹确认框“为 qa9r3-2z228-e1 三轮员工甲 重置密码？…”（已申报的自定事项），确认后显示“新的临时密码”与“只显示这一次”；旧密码随即 401，e1 原会话 `GET /api/me` 401；临时密码登录转到“请先设置新密码”，设置后进订餐页。
- 证据：`evidence/steps/r3-auth.txt`；`evidence/screens/r3-auth-10-change-pw-current-wrong-390.png`、`r3-auth-11-change-pw-ok-390.png`、`r3-auth-12-reset-confirm-1440.png`、`r3-auth-13-reset-done-1440.png`、`r3-auth-14-after-reset-must-change-390.png`。

### AC-102 临时密码登录后须先设置新密码 — 第 3 轮：达标（met）

- 预期：临时密码登录后只显示“请先设置新密码”（没有“当前密码”框），打开其他页面都回到这里，设置后才能使用。
- 实际：e1 用初始密码登录后标题“请先设置新密码”，“当前密码”框 0 个；打开 `/order`、`/my-orders`、`/admin/accounts` 都回到 `/password`；设置后进入 `/order`。重置后的临时密码同样（见 AC12）。
- 证据：`evidence/steps/r3-auth.txt`；`evidence/screens/r3-auth-03-first-login-must-change-390.png`、`r3-auth-14-after-reset-must-change-390.png`。

### AC-103 密码要求与两次不一致 — 第 3 轮：达标（met）

- 预期：abc12、abcdefgh、12345678 都不能保存并提示至少 8 位且含字母和数字；两次不一致、当前密码不对都不能保存。
- 实际：三个密码提交后都停在 `/password`，新密码框下红字“至少 8 位，且同时包含字母和数字。”；两次不一致写“两次输入的新密码不一致。”；之后用合规密码才进入订餐页（说明之前都没保存）；当前密码不对见 AC12。
- 证据：`evidence/steps/r3-auth.txt`；`evidence/screens/r3-auth-04-pw-12345678-390.png`、`r3-auth-05-pw-mismatch-390.png`、`r3-auth-10-change-pw-current-wrong-390.png`。

### 菜单与订餐场景（AC1、AC3、AC6、AC15、AC10、AC-113 共用）

测试周 W = 2048-08-10（周一）～08-14，整周在 2048 年 8 月；员工 o1、o2、o3、d1（部门 `QA9R3订2z228`）。上周五 8/7 15:00 放菜单（周一～周四开餐，周五留空），之后下单：o1 一 A、二 B、三 不吃、四 不选（界面）；o2 一 A、二 A、三 B、四 A；o3 二 B、四 B；d1 三 A、四 A。8/7 16:00 改周一 A 菜名、周二 B 加辣。周二 8/11 08:00 撤掉周二且不重新放出；周三 8/12 10:00 停用 d1（周三已截止、周四未截止），10:05 重新启用，d1 重订周四 B。

推算：周二撤掉 → 周二份数 0（原 A 1：o2；B 2：o1、o3）。周四 8/13 停用 d1 后、重新启用前：A 1（o2）、B 1（o3）。2048 年 8 月导出次数：o1 = 1（周一 A；周二撤掉、周三不吃、周四没选）；o2 = 3（周一 A、周三 B、周四 A；周二撤掉不计）；o3 = 1（周四 B；周二撤掉不计）；d1 = 2（周三 A 停用前已截止；周四停用时取消、重新启用后重订 B）。8 月已截止的开餐日 = 周一、三、四 = 3。

### AC1 放菜单与辣标记 — 第 3 轮：达标（met）

- 预期：食堂在菜单管理（默认下周）为周一～周四填 A、B 菜名，周一 B、周三 A 勾辣，周五留空，“保存并放出”后员工立即在订餐页看到四天 A、B 菜名，周一 B、周三 A 带辣标记，周五不开餐；我的订餐显示所订菜名。
- 实际：保存后页面写“这一周的菜单已放出，员工可以订”，四天“已放”、周五“不开餐”；接口周一～周四 `published`、周五 `closed`，菜名与辣标记与填写一致。o1 订餐页下周：周一 B“三轮B一 水煮牛肉饭 🌶 辣”、周三 A“三轮A三 麻婆豆腐饭 🌶 辣”，其余无辣标记，周五“不开餐 / 食堂没有放这天的菜单，不能订。”；我的订餐列出所订的“套餐 A 三轮A一 宫保鸡丁饭”“套餐 B 三轮B二 红烧肉饭”。
- 证据：`evidence/steps/r3-menu-order.txt`、`evidence/r3-menu-week-after-publish.json`；`evidence/screens/r3-menu-01-published-1440.png`、`r3-order-01-next-week-before-390.png`、`r3-myorders-01-o1-390.png`。

### AC3 一次选好一周并保存 — 第 3 轮：达标（met）

- 预期：o1 在下周页选周一 A、周二 B、周三不吃、周四不选，一次点“保存下周选择”；提示 A 1、B 1、不吃 1、8/13 还没选；刷新后选择不变。
- 实际：提示“已保存下周的选择：A 1 天、B 1 天、不吃 1 天；8/13 还没选（不选按不吃处理）。每天 9:30 前都可以再改。”；刷新后选中项依次为 A、B、不吃、未选；接口 `myChoice` 为 A、B、NONE、null。
- 证据：`evidence/steps/r3-menu-order.txt`；`evidence/screens/r3-order-02-saved-390.png`、`r3-order-03-reopened-390.png`。

### AC6 菜单有调整 — 第 3 轮：达标（met）

- 预期：周一 A（o1、o2 订）改名、周二 B（o1、o3 订）加辣：确认框列出两处、各 2 人；o1 两天、o2 周一、o3 周二显示“菜单有调整”与新菜名、原菜名；o2 周二（订 A）不显示；o2 重新提交周一后标记消失。
- 实际：确认框“8 月 10 日（周一）套餐 A：“三轮A一 宫保鸡丁饭” → “三轮A一改 宫保虾球饭” 已订这一套餐的 2 人…”与“8 月 11 日（周二）套餐 B：…→“三轮B二 红烧肉饭（辣）” 2 人”。保存后 o1 订餐页周一、周二都有橙色“菜单有调整 你订的 A 由“…宫保鸡丁饭”换成了“…宫保虾球饭”。”等；我的订餐写新菜名与“菜单有调整 原为“…””。接口：o1 一、二 `adjusted`；o2 只有周一；o3 只有周二；o2 只重新提交周一后周一 `adjusted` 为 null。
- 证据：`evidence/steps/r3-menu-order.txt`；`evidence/screens/r3-adjust-01-confirm-1440.png`、`r3-adjust-02-o1-order-390.png`、`r3-adjust-03-o1-myorders-390.png`。

### AC15 撤掉整天菜单（不重新放出）、9:30 后不能改菜单 — 第 3 轮：达标（met）

- 预期：周二 08:00 撤掉周二（o1 B、o2 A、o3 B）：确认框写 3 人（A 1、B 2）；o1 看到“当天不开餐”、原订 B 作废、不能再订；周二截止后份数为 0；8 月导出次数不含周二（o1 = 1、o2 = 3、o3 = 1，见场景推算）。9:30 及以后修改或撤销当天菜单都不成功并提示截止。
- 实际：确认框“撤掉 8 月 11 日（周二）的菜单？这天已有 3 人订餐（A 1、B 2）…这些订单全部作废，不计份数和次数…”；菜单卡写“8/11 08:00 撤掉，原有 3 份订单已作废”。o1 订餐页周二“当天不开餐 / 食堂已撤掉这天的菜单，你原来订的 B 已作废，不计次数。”，单选项 0 个；我的订餐“当天不开餐 食堂撤掉了这天的菜单，原订的 B 已作废”；o1 再订周二 A 被拒 `NO_MENU`。周二 09:31 份数接口 `menu = withdrawn`、`total = 0`、各部门合计 0，页面“8 月 11 日（周二）不开餐 / 这天的菜单已于 8/11 08:00 撤掉，没有份数。”（对照周一截止后 A 2）。2048-09-01 导出 8 月（“8 月共 3 个开餐日”）：o1 1、o2 3、o3 1，与推算一致，周二没有计入。周三 09:29:30 打开、09:30:00 提交改名：页面顶部红色“8 月 12 日（周三）已过截止时间 9:30，当天菜单不能再修改或撤销，修改没有保存。”，周三菜名未变；09:31 接口撤掉周三 409 `DEADLINE_PASSED`；周四 09:29:50 打开撤掉框、09:30:00 确认，提示“8 月 13 日已过截止时间 9:30，当天菜单不能再修改或撤销。”，周四仍为已放。
- 证据：`evidence/steps/r3-withdraw-disable-export.txt`、`evidence/r3-counts-tue-withdrawn.json`、`evidence/r3-export-2048-08.xlsx`、`evidence/r3-export-2048-08-rows.json`；`evidence/screens/r3-withdraw-01-confirm-1440.png`、`r3-withdraw-02-menu-after-1440.png`、`r3-withdraw-03-o1-order-390.png`、`r3-withdraw-04-o1-myorders-390.png`、`r3-withdraw-05-counts-1440.png`、`r3-late-01-modify-rejected-1440.png`、`r3-late-02-withdraw-rejected-1440.png`、`r3-export-01-2048-08-1440.png`。

### AC10 停用 — 第 3 轮：达标（met）

- 预期：周三 10:00 停用 d1（周三 A 已截止，周四 A 未截止）：确认框列出将取消的 8/13；停用后正确密码提示“该账号已停用”、错密码提示“账号或密码不正确”；周四份数不含 d1（A 1、B 1）；周三仍计 d1；当月导出中停用的 d1 仍列出且含停用前已截止的次数。
- 实际：确认框“停用 qa9r3-2z228-d1 三轮d1？停用后不能再登录；还没过 9:30 截止的 1 天订餐（8/13）会自动取消，不再计入份数；已过截止的订餐次数保留…”；停用后行“已停用 2048-08-12”，只有“重新启用”。d1 正确密码“该账号已停用，不能登录。如有疑问请联系行政部。”，错密码“账号或密码不正确，请重新输入。”。周四份数 A 1、B 1（原 A 2），周三份数 A 1（d1）、B 1。重新启用、重订后于 8/20 再次停用 d1，导出 8 月 d1 仍列出、次数 2（周三 A + 周四 B，均在停用前截止）。
- 证据：`evidence/steps/r3-withdraw-disable-export.txt`、`evidence/r3-counts-thu-after-disable.json`、`evidence/r3-export-2048-08-d1-disabled.xlsx`；`evidence/screens/r3-disable-01-confirm-1440.png`、`r3-disable-02-after-1440.png`、`r3-disable-03-login-correct-pw-1440.png`。

### AC-113 重新启用 — 第 3 轮：达标（met）

- 预期：周三 10:05 重新启用 d1 后能登录、能订；停用时取消的周四仍为“不吃”。
- 实际：点“重新启用”后行为“在用”，操作恢复“编辑 / 重置密码 / 停用”；d1 登录进入订餐页，周四选中“不吃”；改选 B 点“保存本周选择”成功，接口周四 `B`。
- 证据：`evidence/steps/r3-withdraw-disable-export.txt`；`evidence/screens/r3-enable-01-after-1440.png`、`r3-enable-02-d1-order-390.png`。

### AC-110 行政不能停用自己 — 第 3 轮：达标（met）

- 预期：账号列表中自己那一行“停用”不可点；接口停用自己被拒。
- 实际：A001 行“预置行政管理员（我）”，“停用”按钮 `disabled`；`POST /api/accounts/1/disable` 409 `CANNOT_DISABLE_SELF`“不能停用自己的账号。”。
- 证据：`evidence/steps/r3-accounts-import.txt`；`evidence/screens/r3-acct-01-self-row-1440.png`。

### AC-111 编辑账号 — 第 3 轮：达标（met）

- 预期：工号不能改；姓名、部门、角色改后保存成功并在列表显示新值。
- 实际：编辑框“工号 / 登录名（不能改）”不可编辑；改姓名“编辑后三轮”、部门“QA9R3编辑后部”、角色行政管理员，保存后列表行与接口一致（admin、active）；接口带 `loginId` 修改 400 `INVALID_BODY`“工号不能改”。
- 证据：`evidence/steps/r3-accounts-import.txt`；`evidence/screens/r3-acct-02-edit-dialog-1440.png`、`r3-acct-03-after-edit-1440.png`。

### AC-117 行政不能改自己的角色 — 第 3 轮：达标（met）

- 预期：行政编辑自己时角色不能改，姓名、部门能改；之后仍是行政、账号管理和名单导入能打开；编辑另一行政时角色能改。
- 实际：adm2 编辑自己：角色下拉 `disabled`，提示“不能修改自己的角色。”；改姓名、部门保存成功（行显示“行政二改名（我）QA9R3行政改 行政管理员”）；接口改成 employee、canteen 都 409 `CANNOT_CHANGE_OWN_ROLE`；`/api/me` 仍 admin，`GET /api/accounts` 200，名单导入页可打开。编辑 adm3 时角色可选，改成员工后行显示“员工”。
- 证据：`evidence/steps/r3-accounts-import.txt`；`evidence/screens/r3-acct-04-edit-self-1440.png`、`r3-acct-05-edit-other-admin-1440.png`。

### AC14 名单导入 — 第 3 轮：达标（met）

- 预期：10 行文件（第 5 行与已停用账号 d1 同工号、第 8 行缺部门）→ 建 8 个、列出第 5、8 行与原因；导入的账号能用工号登录；同一文件内重复的几行都不导入，原因写“文件内工号重复（第 x、y 行）”。
- 实际：结果页“文件行数 10 / 已建账号 8 / 未导入 2”，列出“5 qa9r3-2z228-d1 … 工号重复：系统中已有账号 qa9r3-2z228-d1（三轮d1）”“8 qa9r3-2z228-i07 导入7 （空） 缺少部门”；接口按前缀查到 8 个员工账号、部门为文件里的部门；初始密码清单（工号、姓名、初始密码，8 行）8 人都能用工号登录且须先改密，界面登录第一人进入“请先设置新密码”。`r3-dup.xlsx`：建 1 个（x2），第 2、4 行都写“文件内工号重复（第 2、4 行）”，第 5 行“缺少工号”，第 6 行“缺少姓名、部门”，接口只查到 x2。
- 证据：`evidence/steps/r3-accounts-import.txt`、`evidence/import-files/r3-ok10.xlsx`、`evidence/import-files/r3-dup.xlsx`；`evidence/screens/r3-import-01-ok10-1440.png`、`r3-import-02-login-imported-390.png`、`r3-import-03-dup-1440.png`。

### AC13 员工权限、行政为自己订餐 — 第 3 轮：达标（met）

- 预期：员工导航只有订餐、我的订餐、修改密码；打开菜单管理、份数统计、导出、账号管理、名单导入都显示无权限页、不取数据；对应接口 403 不返回数据（带未识别参数时也不返回数据）；行政能为自己订餐。
- 实际：o2 主导航“订餐 我的订餐 修改密码”；5 个管理页面都显示“🔒 你没有权限打开这个页面 / 如需使用，请联系行政部。/ 回到订餐”，页面只请求了 `/api/me`。菜单、预览、保存、撤掉、份数、导出（含文件）、账号、部门、新建、修改、待取消订单、停用、重新启用、重置、模板共 17 个接口都 403 `FORBIDDEN`，加 `foo=1` 后同样 403，错误体只有错误码与说明；之后没有建出“hack”账号、o2 仍是员工。A001 在订餐页为自己订 W2 周一 B，提示“已保存下周的选择：…B 1 天…”，我的订餐显示“B 套餐 B 三轮权限B0”。只能看改自己订单见 AC-115。
- 证据：`evidence/steps/r3-permissions-params.txt`；`evidence/screens/r3-perm-03-employee-forbidden-import-1440.png`、`r3-perm-04-employee-forbidden-counts-390.png`、`r3-perm-05-admin-myorders-390.png`。

### AC16 食堂管理员权限 — 第 3 轮：达标（met）

- 预期：食堂管理员能放菜单、改菜单、看份数、导出；看不到也打不开账号管理与名单导入。
- 实际：本轮放菜单、改菜、撤掉、看份数、导出都由 QA-C01 在界面完成（AC1、AC6、AC15）；新建的食堂管理员 c1 主导航“菜单管理 份数统计 月度导出 修改密码”，打开 `/admin/accounts`、`/admin/import` 显示无权限页（“回到菜单管理”）；账号与导入相关 10 个接口（含上传名单）都 403；c1 调菜单、份数（工作日）、导出月份接口 200。（c1 用真实时钟查“今天”份数得 400，因为 2026-12-19 是周六，不在可选日期内，属规格 R10 规定，不是权限问题。）
- 证据：`evidence/steps/r3-permissions-params.txt`；`evidence/screens/r3-perm-06-canteen-forbidden-import-1440.png`、`r3-perm-07-canteen-forbidden-accounts-1440.png`、`r3-menu-01-published-1440.png`、`r3-withdraw-05-counts-1440.png`、`r3-export-01-2048-08-1440.png`。

### AC-115 员工 X 不能看到或改动员工 Y 的订单 — 第 3 轮：达标（met）

- 预期：订餐接口只操作本人；带 Y 的账号参数查看或修改都不成功（未识别查询参数 400 并指明参数名，计划 4.1），Y 和 X 的订单都不变；页面改地址也只显示本人。
- 实际：X=o3 `GET /api/orders/week` 加 `accountId`/`loginId`/`userId`=Y 都 400 `UNKNOWN_PARAMETER`（`param` 为对应参数名，不回显取值）；`PUT /api/orders/week?accountId=<Y>` 订周一 A → 400 `UNKNOWN_PARAMETER`，之后 X 仍全未选、Y 仍 B、B（第 2 轮这里是 200 并照常保存，本轮已拒绝）。在请求体里加 `accountId`/`loginId`=Y → 保存的是 X 自己的周一 A，Y 不变。`/api/orders/<Y.id>`、`/api/accounts/<Y.id>` 404；X 的接口返回中没有 Y 的工号、姓名。页面 `/my-orders?accountId=<Y>`、`/order?week=…&accountId=<Y>` 顶栏与内容都是 X 自己。
- 证据：`evidence/steps/r3-permissions-params.txt`；`evidence/screens/r3-perm-01-x-order-with-param-390.png`、`r3-perm-02-x-myorders-with-param-390.png`。

### AC-107 月份不合要求不生成文件 — 第 3 轮：达标（met）

- 预期：以后的月份等不合要求时不生成文件，接口 400 指明 `month`；页面不能选以后的月份。
- 实际（时钟 2048-09-01）：summary 与文件接口对 `2099-12`、`2020-01` → 400 `OUT_OF_RANGE`；`2048-8`、`abc`、`2048-13` → `INVALID_FORMAT`；空值 `EMPTY`；缺参数 `MISSING`；重复 `DUPLICATE`；另带 `foo=1` → 400 `param: foo`、`UNKNOWN_PARAMETER`；都是 JSON 错误体、不返回文件、不回显取值。页面月份下拉第一项“2048 年 9 月（本月）”，没有以后的月份；带 `?month=2099-12` 打开仍选中 2048 年 8 月。
- 证据：`evidence/steps/r3-permissions-params.txt`；`evidence/screens/r3-export-02-month-param-future-1440.png`。

### 评审 3 的接口核对（支撑 AC-115、AC13，不单独成条）

14 个接口各带 `?foo=1` 调用一次，都返回 400 `INVALID_PARAMETER`、`param: foo`、`reason: UNKNOWN_PARAMETER`，且没有改动：登录（正确密码也不建会话）、`GET /api/me`、退出（之后会话仍有效）、改密码（旧密码仍可登录）、菜单预览 / 保存 / 撤掉（菜单前后一致）、订餐保存（订单不变）、新建账号（没建出）、修改（姓名不变）、停用（仍在用）、重新启用（仍停用）、重置密码（原密码仍可登录）、上传名单（没建出）。见 `evidence/steps/r3-permissions-params.txt`。

## 第 2 轮重验范围

- 测试环境：`AIDH_SERVICE_WEB_URL`（服务 `web`，candidateSha 136cbc0e5a54），2026-12-19，真实时钟。
- 范围：`recheck.round = 2`、`basis = failed`、`items` = AC-114、LF-002。只重验这两条，`results` 只写这两条；其余 49 条由平台沿用第 1 轮结论（下文保留第 1 轮记录）。
- 理由：提示给出了 `items`，按规则只重验列出的条目。实现报告“修复说明”写的可能影响面（AC13、AC16、AC11、LF-008）不在本轮范围；本轮顺带看到的相关现象（登录后打开 `/` 按角色转首页、电脑宽度顶栏不变、员工 390 顶栏不变）记在两条的“实际”里，不另出结论。
- 第 2 轮结论：AC-114 达标；LF-002 达标。证据：`evidence/steps/r2-recheck.txt`（复现步骤）、`evidence/steps/r2-run.txt`（操作记录）、`evidence/r2-root-path.txt`、`evidence/screens/r2-*.png`。

---

# 第 1 轮记录（AC-114、LF-002 已由第 2 轮重验替代）

- 测试环境：`AIDH_SERVICE_WEB_URL`（服务 `web`，candidateSha 08dd787be034），健康检查 200。
- 核验范围：`recheck.round = 1`、`items = null`、`verificationScope = full`，全部条目都验：意图 AC1～AC16、规格新增 AC-101～AC-117、观感检查点 LF-001～LF-018。
- 依据：意图第 4 版、规格 `spec.md`（含 8.1 细化）、原型（第 2 轮）、人的决定（原型批准 R1～R18、规格退回意见、计划审查 HT-0001 / SP-2 / T-13）；接口与可测性约定取自 `plan.md` 第 4、5、7 节（项目还没有系统现状文件）。
- 做法：Playwright（Chromium）临时脚本放在仓库外（`/tmp/qa`），用完即弃；用计划 7.3 节测试时钟（只在测试环境开放的请求头）把“现在”放在 2040～2099 年中随机挑出的、5 天都未放菜单的“测试周”，不与其他用例共用日期；账号用 `A001` 现场新建，登录名带本轮运行号前缀 `qa9-`。口令与临时密码在证据中一律替换为 `***`。
- 证据目录：`evidence/`（`screens/` 为截图，`*.json`/`*.txt` 为接口返回与操作记录，`steps/` 为可复现的操作步骤）。

## 要判定的条目与预期

| 编号 | 考什么 | 风险 |
|---|---|---|
| AC1 | 放菜单（A、B 菜名、辣），员工看到菜名与辣标记；细化：保存即放出，订餐页与我的订餐都显示辣 | 中 |
| AC2 | 没放菜单的日子不能订、显示不开餐，其他日子照常 | 高 |
| AC3 | 一个页面为下周各天选 A/B/不吃，一次提交，再开一致；细化：本周、下周分开提交，写明各几天与还没选 | 高 |
| AC4 | 9:30 前可改/不吃/取消；9:30 及以后新订、修改、取消都不成功，提示截止，保持 9:30 状态；细化：9:30:00 算截止，多天提交只拒绝过截止那天 | 高 |
| AC5 | 我的订餐：本周、下周每天 A/B/不吃/还没选与菜名 | 中 |
| AC6 | 改菜名/辣后，订了这一套餐的人看到“菜单有调整”与新菜名；细化：显示原菜名，订另一套餐/不吃/没选的不显示，重新提交后消失 | 中 |
| AC7 | 9:30 后 A、B 份数与按部门份数，相加等于合计，等于 9:30 时仍订着的人数；细化：默认今天、可切换、未截止注明可能变化、改部门按新部门 | 高 |
| AC8 | 导出 Excel：在册员工每人一行（含当月订过后停用的）、工号姓名部门次数、0 也列；例子得 3；细化：表头、排序、无合计、不标停用、文件名；人员口径按 HT-0001 | 高 |
| AC9 | 建员工、食堂管理员账号后能登录；工号登录；没有账号或密码错不能登录；细化：一次显示初始密码，首次须改密码，C/A 登录名同一框 | 高 |
| AC10 | 停用后不能登录；未截止订单不计份数；停用前已截止的次数仍在导出；细化：提示文字、确认页列出将取消日期 | 高 |
| AC11 | 375 像素宽：登录、看菜单、订一周、改订、取消无需左右滚动 | 中 |
| AC12 | 改自己密码：新能登旧不能；重置后能用新密码登录；细化：规则、临时密码一次、须改、旧密码立即失效 | 高 |
| AC13 | 员工看不到也打不开管理功能；只能看改自己订单；行政能为自己订餐 | 高 |
| AC14 | 名单导入：正确行建号能登录，问题行列出原因；10 行 2 行有问题 → 建 8 列 2；细化：含停用账号重复、文件内重复几行都不导、Excel 行号 | 高 |
| AC15 | 9:30 前撤掉：员工看到当天不开餐、不计份数次数、不能再订；9:30 后改/撤都不成功并提示；细化：可重新放，原订单不恢复、显示还没选 | 高 |
| AC16 | 食堂管理员能放改菜单、看份数、导出，看不到打不开账号管理与名单导入 | 高 |
| AC-101 | 连续输错 5 次锁定，正确密码也不行；15 分钟后可登；锁定期间重置后可立即登录 | 高 |
| AC-102 | 临时密码登录后只显示“请先设置新密码”，打开其他页都回到这里 | 高 |
| AC-103 | abc12 / abcdefgh / 12345678 不能保存并提示；两次不一致、当前密码不对不能保存 | 中 |
| AC-104 | 只填 A 整次不保存并指出缺 B；都留空的日子员工看到不开餐 | 中 |
| AC-105 | 选当月提示没结束、月底重新导出；只计截至当天已过截止的日子 | 高 |
| AC-106 | 导出文件只有工号、姓名、部门、当月次数四列 | 中 |
| AC-107 | 月份不合要求不生成文件，提示月份不对（接口 400 指明 `month`） | 中 |
| AC-108 | .docx、表头不对、超过 1000 行都提示文件不对、不建任何账号 | 高 |
| AC-109 | 导入后可下载初始密码清单，用它登录须先改密码 | 高 |
| AC-110 | 行政不能停用自己 | 中 |
| AC-111 | 编辑：工号不能改；姓名、部门、角色改后保存并在列表显示新值 | 中 |
| AC-112 | 新建工号与已有（含停用）重复不保存并提示；员工、行政缺部门不保存 | 中 |
| AC-113 | 重新启用后能登录能订；停用时取消的订单仍为不吃 | 中 |
| AC-114 | 未登录打开任何页面都转到登录页 | 高 |
| AC-115 | 员工 X 不能通过页面或改地址看到、改动 Y 的订单 | 高 |
| AC-116 | 日志不出现密码、临时密码、清单、名单与导出内容（规格注明需要读代码证明） | 高 |
| AC-117 | 行政改自己角色不行、改自己姓名部门可以；改另一行政的角色可以 | 中 |
| LF-001～LF-018 | 规格第 10 节观感检查点，逐屏对照原型（桌面 1440、手机 390；AC11/LF-018 另看 375） | 中 |

各条的预期结果（含需推算的数值）写在下面各条的“预期”中。

## 进度

- 第 1 轮：已验全部 51 条（AC1～AC16、AC-101～AC-117、LF-001～LF-018）。
- 第 2 轮（重验 AC-114、LF-002）：已验 AC-114（达标）、LF-002（达标）。
- 第 3 轮（按评审意见重验受影响条目，范围见文首）：已验：AC-101、AC9、AC12、AC-102、AC-103、AC1、AC3、AC6、AC15、AC10、AC-113、AC-110、AC-111、AC-117、AC14、AC13、AC16、AC-115、AC-107（19 条，均达标）
- 剩余：无
- 下一步：提交第 3 轮结果信封

## 逐条结论

### AC9 建账号与登录 — 达标（met）

- 预期：A001 在账号管理新建员工（工号、姓名、部门）与食堂管理员（登录名）后，对话框显示一次系统生成的初始密码；对方在同一个“工号 / 登录名”框用它登录，先被要求设置新密码，设置后进入各自首页（员工 `/order`，食堂 `/canteen/menu`）；密码错、账号不存在都提示“账号或密码不正确”，不区分原因。
- 实际：新建 `qa9-0j1q7-e1`（员工，QA9部）、`qa9-0j1q7-c1`（食堂管理员）都弹出“账号已建好”并显示 10 位初始密码与“密码只显示这一次”；列表里不出现密码。两个账号用初始密码登录后都转到“请先设置新密码”，设置后员工进入订餐页、食堂管理员进入菜单管理。错密码与不存在的账号都显示“账号或密码不正确，请重新输入。”，接口均 401 `INVALID_CREDENTIALS`、提示文字相同。
- 证据：`evidence/steps/auth.txt`；`evidence/screens/auth-01-create-employee-password-dialog-1440.png`、`auth-02-create-canteen-password-dialog-1440.png`、`auth-03-accounts-list-after-create-1440.png`、`auth-04-first-login-must-change-390.png`、`auth-10-canteen-after-first-login-1440.png`、`auth-11-login-wrong-password-1440.png`、`auth-12-login-no-account-1440.png`（截图前把密码文字替换成示例文字，不存真实密码）。

### AC12 修改自己的密码、行政重置密码 — 达标（met）

- 预期：当前密码不对不保存；改成功后新密码能登、旧密码不能登；A001 重置后旧密码立即失效，临时密码只显示一次，用它登录须先设置新密码。
- 实际：当前密码填错时“当前密码”下显示“当前密码不对。”、未保存；正确填写后显示“密码已修改”，接口登录旧密码 401、新密码 200，界面上旧密码停在登录页、新密码进入订餐页。A001 点“重置密码”先弹确认框（实现申报的自定事项），确认后显示“新的临时密码”；旧密码随即 401，原有会话 `GET /api/me` 变 401；用临时密码登录 200 且 `mustChangePassword = true`，界面转到“请先设置新密码”，设置后进入订餐页。
- 证据：`evidence/steps/auth.txt`；`evidence/screens/auth-15-change-pw-current-wrong-390.png`、`auth-16-change-pw-ok-390.png`、`auth-17-reset-confirm-1440.png`、`auth-18-reset-done-1440.png`、`auth-19-after-reset-login-must-change-390.png`。

### AC-101 连续输错 5 次锁定 — 达标（met）

- 预期（测试时钟 T0 = 2051-06-06 10:00）：第 1～5 次错密码提示“账号或密码不正确”；第 6 次用正确密码也被拒，提示锁定、15 分钟后再试；T0+14:59 仍锁定，T0+15:00 以后正确密码能登录；锁定期间重置后临时密码立即能登录。
- 实际：与预期一致：第 6 次界面提示“连续输错 5 次，账号已锁定，请 15 分钟后再试，或联系行政部重置密码。”；T0+14:59 接口 423 `ACCOUNT_LOCKED`（`lockedUntil` 10:15:00）；T0+15:01 接口 200，T0+15:05 界面进入订餐页；再次锁定后 A001 重置，临时密码在同一时刻登录 200、`mustChangePassword = true`。
- 证据：`evidence/steps/lock-unauth.txt`；`evidence/screens/lock-01-locked-correct-password-1440.png`。

### AC-102 临时密码登录后须先设置新密码 — 达标（met）

- 预期：只显示“请先设置新密码”，打开订餐等页面都回到这一页，设置后才能正常使用。
- 实际：临时密码登录后标题“请先设置新密码”、说明正在用临时密码、不显示“当前密码”框；直接打开 `/order`、`/my-orders`、`/export`、`/admin/accounts` 都回到这一页；接口 `GET /api/orders/weeks` 返回 403 `PASSWORD_CHANGE_REQUIRED`；设置成功后进入订餐页。
- 证据：`evidence/steps/auth.txt`；`evidence/screens/auth-04-first-login-must-change-390.png`、`auth-09-pw-set-ok-390.png`。

### AC-103 密码要求与两次不一致 — 达标（met）

- 预期：abc12、abcdefgh、12345678 都不能保存并提示“至少 8 位，且同时包含字母和数字”；两次不一致、当前密码不对都不能保存。
- 实际：三个密码都停在本页，新密码框标红并在下方写“至少 8 位，且同时包含字母和数字。”；两次不一致时第二个框下写“两次输入的新密码不一致。”；四次之后 `mustChangePassword` 仍为 true（未保存）；当前密码不对见 AC12。
- 证据：`evidence/steps/auth.txt`；`evidence/screens/auth-05-pw-abc12-390.png`、`auth-06-pw-abcdefgh-390.png`、`auth-07-pw-12345678-390.png`、`auth-08-pw-mismatch-390.png`、`auth-15-change-pw-current-wrong-390.png`。

### AC-114 没有登录时打开任何页面都转到登录页 — 第 2 轮：达标（met）

- 预期：没有登录时打开站点任何页面（含站点首页地址 `/`），都转到登录页（FR-001、AC-114）；桌面与手机一样。
- 第 2 轮实际：无 Cookie 的新浏览器上下文，1440 与 390 两种视口，打开 `/`、`/order`、`/order?week=2026-12-21`、`/my-orders`、`/password`、`/canteen/menu`、`/canteen/counts`、`/export`、`/admin/accounts`、`/admin/import`、`/index.html`、`/no-such-page`，最终都停在登录页（`/` → `/login`，其余 → `/login?next=…`），页面显示“午餐预订 / 工号 / 登录名 / 密码 / 登录”，不再出现 JSON 报错。curl 未登录 GET `/` 返回 200 `text/html`（应用页面）。已登录时打开 `/`：A001、QA-E01 转到 `/order`，QA-C01 转到 `/canteen/menu`，没有报错。
- 证据：`evidence/steps/r2-recheck.txt`、`evidence/steps/r2-run.txt`、`evidence/r2-root-path.txt`；`evidence/screens/r2-unauth-root-1440.png`、`r2-unauth-root-390.png`、`r2-loggedin-root-A001-1440.png`、`r2-loggedin-root-QA-C01-1440.png`、`r2-loggedin-root-QA-E01-1440.png`。

第 1 轮记录（不达标，已由上面第 2 轮结论替代）：

- 预期：没有登录时打开站点任何页面（含站点首页地址 `/`）都转到登录页（FR-001）。
- 实际：`/order`、`/order?week=…`、`/my-orders`、`/password`、`/canteen/menu`、`/canteen/counts`、`/export`、`/admin/accounts`、`/admin/import` 都转到 `/login?next=…`，相关接口未登录都 401。**但打开站点首页地址 `/`（用户最常输入的地址）时，页面不转到登录页，而是直接显示一段 JSON：`{"error":{"code":"INVALID_BODY","message":"请求内容格式不对"}}`（HTTP 400）**；手机与桌面都一样，已登录时打开 `/` 也是同样的报错。用户从站点地址进入时看不到登录页，页面上出现报错信息。
- 证据：`evidence/steps/lock-unauth.txt`；`evidence/root-path-400.txt`；`evidence/screens/unauth-01-admin-import-redirect-1440.png`、`unauth-02-root-1440.png`、`unauth-03-root-390.png`、`unauth-04-root-logged-in-1440.png`。

### AC1 放菜单与辣标记 — 达标（met）

- 预期：测试周 W = 2046-12-10（周一）。时钟为上周五 15:00，QA-C01 在菜单管理（默认下周）填周一～周四 A、B 菜名，周一、三、四的 B 勾“辣”，周五两个都留空，点“保存并放出”；员工立即在订餐页下周看到四天的 A、B 菜名，周一、三、四的 B 带“🌶 辣”，周五不开餐；我的订餐也显示辣标记。
- 实际：保存后提示“菜单已保存并放出，员工可以订了”，接口周一～周四 `published`、周五 `closed`；员工 `qa9-0mcsk-m1` 订餐页下周四天的菜名与辣标记与填写一致；员工 `qa9-0mcsk-m2` 订了周一 B 后，我的订餐写“B 剁椒鱼块饭 辣”。
- 证据：`evidence/steps/menu-order.txt`、`evidence/menu-week-after-publish.json`；`evidence/screens/menu-02-published-1440.png`、`menu-03-published-390.png`、`order-01-next-week-390.png`、`order-04-next-week-1440.png`、`deadline-08-e2-myorders-0912-390.png`。

### AC2 没放菜单的日子不能订 — 达标（met）

- 预期：周五没放菜单 → 订餐页周五显示“不开餐”“食堂没有放这天的菜单，不能订”，没有可选项；同周其他日子照常能订；接口为周五订 A 被拒（`NO_MENU`）。
- 实际：周五卡片写“不开餐 / 食堂没有放这天的菜单，不能订。”，卡片内单选项 0 个；周一～周四可选并保存成功；`PUT /api/orders/week` 为周五订 A 返回 `rejected: [{reason: NO_MENU}]`、`saved: []`。我的订餐周五写“不开餐”。
- 证据：`evidence/steps/menu-order.txt`；`evidence/screens/order-01-next-week-390.png`、`myorders-01-1440.png`。

### AC3 一次选好一周并保存 — 达标（met）

- 预期：员工在下周页为周一 A、周二 B、周三不吃，周四不选，点“保存下周选择”；提示写 A 1 天、B 1 天、不吃 1 天、12/13 还没选；重新打开后选择不变。
- 实际：提示“已保存下周的选择：A 1 天、B 1 天、不吃 1 天；12/13 还没选（不选按不吃处理）。”；刷新后各天选中项为 A 黄焖鸡米饭 / B 回锅肉饭 / 不吃 / 未选，接口 `myChoice` 为 A、B、NONE、null。本周与下周分别有“保存本周选择”“保存下周选择”按钮，分开提交。
- 证据：`evidence/steps/menu-order.txt`、`evidence/order-e1-week-after-save.json`；`evidence/screens/order-02-saved-390.png`、`order-03-reopened-390.png`。

### AC4 9:30 截止 — 达标（met）

- 预期（今天 = 周一 2046-12-10）：09:20 改成 B、09:25 改成不吃（取消）、09:29:59 改回 A 都保存成功；09:30:00 起新订、修改、取消都不成功，页面提示截止，当天保持 A；页面 09:29:30 打开、09:30:00 才提交“周一 B + 周二 A”时，只拒绝周一并写明仍为 A，周二照常保存。
- 实际：三次修改都显示保存成功，接口依次为 B、NONE、A。09:30:00 打开页面周一卡片显示“🔒 已截止 / A 土豆烧鸡米饭2 / 已过 9:30，今天不能再改。”，没有可点的选项；09:30:00 接口取消或改 B 都返回 `DEADLINE_PASSED`、`currentChoice: A`。迟交时页面顶部红色提示“12 月 10 日（周一）已过截止时间 9:30，这天的修改没有保存，仍为 A 土豆烧鸡米饭2。”，同时绿色提示周二已保存；之后接口周一 A（截止）、周二 A。另一员工 m3 在 09:30:00 新订周一被拒、周二保存；m2 在 09:45 取消周一 B 被拒，仍为 B。今天未截止时页面提示“今天的订餐 9:30 截止，还剩 10 分钟。”。
- 证据：`evidence/steps/deadline.txt`；`evidence/screens/deadline-01-today-before-0920-390.png`、`deadline-02-cancel-0925-390.png`、`deadline-03-locked-0930-390.png`、`deadline-04-late-reject-390.png`、`deadline-04b-late-reject-full-390.png`、`deadline-05-e3-locked-unselected-390.png`、`deadline-06-this-week-1440.png`。

### AC5 我的订餐 — 达标（met）

- 预期：本周、下周各一块，每天写 A / B（菜名）、不吃、还没选（不选按不吃处理）、不开餐。
- 实际：上周五时：本周块写“本周菜单还没放出。”，下周块逐天为 A 黄焖鸡米饭、B 回锅肉饭、不吃、还没选（不选按不吃处理）、不开餐，与提交一致；周一 09:45 时本周块今天写“已截止”，下周块“下周菜单还没放出。”；页脚“只显示本周和下周。”。
- 证据：`evidence/steps/menu-order.txt`、`evidence/steps/deadline.txt`；`evidence/screens/myorders-01-1440.png`、`myorders-02-390.png`、`deadline-07-myorders-1440.png`、`deadline-08-e2-myorders-0912-390.png`。

### AC6 菜单有调整 — 达标（met）

- 预期：m1 订周一 A、周二 B，m2 订周一 B、周二不吃。食堂把周一 A 改名、把周二 B 勾上辣；确认框列出两处修改、各 1 人受影响。m1 周一、周二订单显示“菜单有调整”、新菜名与原菜名；m2 两天都不显示；m1 重新提交周一后标记消失。
- 实际：确认框写“12 月 10 日（周一）套餐 A：“黄焖鸡米饭” → “土豆烧鸡米饭”…已订这一套餐的 1 人…”与周二 B “回锅肉饭” → “回锅肉饭（辣）” 1 人。保存后 m1 订餐页周一写“菜单有调整 你订的 A 由“黄焖鸡米饭”换成了“土豆烧鸡米饭”。”，我的订餐写“土豆烧鸡米饭 菜单有调整 原为“黄焖鸡米饭””，周二同样标记；m2 订餐页与我的订餐都没有标记（接口 `adjusted: null`）。食堂再次改周一 A 后，m1 经接口只重新提交周一，`adjusted` 变为 null，菜名为新名。
- 证据：`evidence/steps/adjust-deadline.txt`、`evidence/adjust-e1-week.json`、`evidence/adjust-e2-week.json`；`evidence/screens/adjust-01-confirm-dialog-1440.png`、`adjust-02-e1-order-390.png`、`adjust-03-e1-myorders-390.png`、`adjust-04-e2-order-390.png`、`adjust-05-e2-myorders-390.png`。

### AC-104 只填一个菜名不能保存；都留空为不开餐 — 达标（met）

- 预期：周二只填 A 点“保存并放出”→ 整次不保存（5 天仍未放），指出周二缺 B；都留空的周五保存后员工看到不开餐。
- 实际：页面提示“12 月 11 日（周二）只填了 A，没有填 B。要开餐须同时填 A、B 的菜名；不开餐请两个都留空。”，周二 B 框下写“缺少 B 的菜名”；接口 5 天都仍为 `unpublished`。补齐后放出，周五为“不开餐”，员工订餐页周五“不开餐”（见 AC2）。
- 证据：`evidence/steps/menu-order.txt`；`evidence/screens/menu-01-incomplete-tue-1440.png`、`order-01-next-week-390.png`。

### 数据场景（AC7、AC8、AC10、AC15、AC-105 共用）

测试周 W = 2077-09-13（周一）与下一周 2077-09-20，同在 2077 年 9 月；部门 X = `QA9统计X-0rv5z`、Y = `QA9统计Y-0rv5z`；账号 s1～s6（`qa9-0rv5z-s1`…）。上周五 15:00 两周各放 5 天菜单，16:00 下单：

| 账号 | 部门 | 第 1 周（9/13～9/17） | 第 2 周（9/20～9/24） | 之后的操作 |
|---|---|---|---|---|
| s1 | X | 一 A、二 A、三 B、四 A、五 不吃 | 一 不吃、二 A、四 A | 9/16 09:00 把周四改成不吃（取消）；9/21 周二被撤掉后重放，未重订；9/23 周四被撤掉 |
| s2 | Y | 一 B、二 B、三 A、四 A | — | 9/14 09:40（周二截止后）停用 |
| s3 | Y | — | — | — |
| s4 | X | 三 A | — | 9/14 09:40 停用 |
| s5 | X | 一 A | — | 9/14 10:00 改成食堂管理员 |
| s6 | X→Y | 五 A | 二 A（撤掉作废）→ 重放后重订 B | 9/16 09:00 部门改为 Y |

推算的预期：9/13 份数 A 2（s1、s5）、B 1（s2），X A2、Y B1；9/14 份数 A 1、B 1（s2 截止后才停用，仍计）；9/15 A 0、B 1（s2、s4 的 A 被停用连带取消）；9/17 Y 部门 A 1（s6 已改到 Y）。9 月整月次数：s1 = 3（9/13 A、9/14 A、9/15 B；9/16 截止前取消、9/17 与 9/20 不吃、9/21 撤掉后未重订、9/23 撤掉，均不计）——即 AC8 的例子；s2 = 2（停用前已截止）；s3 = 0；s6 = 2；s5 = 1（按决定 HT-0001 列出，部门留空，排在最后）；s4 停用且 0 次不列出。开餐日：第 1 周 5 天 + 第 2 周 4 天（9/23 撤掉）= 9。截至 9/15 09:00 导出当月：s1 2、s2 2、s5 1、s3 0、s6 0，已截止开餐日 2。

### AC7 份数统计 — 达标（met）

- 预期：见上表推算；默认今天；9:30 前注明可能变化、之后注明不再变化；各部门相加等于合计；改部门后按新部门计。
- 实际：9/13 09:10 与 09:31 份数页默认“9 月 13 日 周一（今天）”，09:10 写“⏳ 尚未截止（9:30 截止，现在 09:10），员工还可以改订，数字可能变化。”，09:31 写“🔒 已截止（9:30），份数不再变化，可以按此备菜。”；合计 3、A（A菜1号）2、B（B菜1号 辣）1；按部门 X 2/0/2、Y 0/1/1，合计行 2/1/3。接口 `total = 3`，各部门相加 A 2、B 1、合计 3。9/14 10:05 查看：9/14 A 1、B 1（s2 截止后停用仍计）；9/15 A 0、B 1；9/13 仍为 A 2、B 1（s5 改成食堂管理员后其份数记在“（无部门）”，合计不变）。s6 改到 Y 后 9/17 份数记在 Y（A 1）。可用日期下拉切换到本周、下周其他日子（10 个日期）。
- 证据：`evidence/steps/counts-disable.txt`、`evidence/counts-mon-0931.json`、`evidence/counts-2077-09-14-tue1005.json`、`evidence/counts-2077-09-15-tue1005.json`、`evidence/counts-fri-0931.json`；`evidence/screens/counts-01-mon-before-1440.png`、`counts-01-mon-after-1440.png`、`counts-02-mon-after-390.png`、`counts-03-tue-after-disable-1440.png`、`counts-04-wed-before-cut-1440.png`。

### AC8 月度导出 — 达标（met）

- 预期：见数据场景；文件第一行表头“工号、姓名、部门、当月次数”，按部门再按工号排序，无合计行、不标停用，文件名“订餐次数_2077年9月.xlsx”；人员口径按 HT-0001（当月次数大于 0 的食堂管理员也列出）。
- 实际：QA-C01 在 2077-10-01 10:00 选 2077 年 9 月导出，页面“9 月共 9 个开餐日 · 将导出 12 人”；下载文件名 `订餐次数_2077年9月.xlsx`，工作表“订餐次数”，表头 `工号 | 姓名 | 部门 | 当月次数`，共 12 行数据（与“将导出 12 人”一致）。本轮账号行：s1 X 3、s2 Y 2、s3 Y 0、s6 Y 2、s5（部门空）1；s4 没有出现。部门顺序 核验部 > 行政部 > QA9部 > QA9订餐部 > X > Y > 空，部门内工号有序，空部门行在最后；没有“合计”“停用”字样；次数单元格为数字。行政管理员同样能导出（见 AC-105）。
- 证据：`evidence/steps/export.txt`、`evidence/export-full-month-2077-09.xlsx`、`evidence/export-full-month-all-rows.json`、`evidence/export-summary-full.json`；`evidence/screens/export-full-month-canteen-1440.png`。

### AC10 停用 — 达标（met）

- 预期：停用确认框列出将自动取消的未截止订餐日期；停用后正确密码提示“该账号已停用”，错误密码提示“账号或密码不正确”；未截止订单不再计入份数；停用前已截止的次数仍在导出中。
- 实际：s2 的确认框写“还没过 9:30 截止的 2 天订餐（9/15、9/16）会自动取消，不再计入份数；已过截止的订餐次数保留，仍出现在月度导出里；以后可以重新启用。”，s4 列出 9/15；停用后列表状态“已停用 2077-09-14”，操作只剩“重新启用”。s2 用正确密码登录提示“该账号已停用，不能登录。如有疑问请联系行政部。”，错误密码提示“账号或密码不正确，请重新输入。”。9/15 份数 A 从 2 人订变为 0（s2、s4 不计）；9/14 截止后才停用的 s2 仍计 B 1；整月导出 s2 = 2，s4（0 次）不列出。
- 证据：`evidence/steps/counts-disable.txt`、`evidence/steps/export.txt`；`evidence/screens/disable-01-confirm-s2-1440.png`、`disable-01-confirm-s4-1440.png`、`disable-02-after-1440.png`、`disable-03-login-correct-pw-1440.png`、`counts-03-tue-after-disable-1440.png`。

### AC15 撤掉整天菜单、9:30 后不能改菜单 — 达标（met）

- 预期：9/21 09:00 撤掉周二（s1、s6 订 A）：确认框写 2 人（A 2、B 0）与三条后果；s1 看到“当天不开餐”、原订 A 作废，不能再订；份数显示不开餐与撤掉时间；09:10 重新放出后 s1 显示还没选，可以重订；撤掉的日子不计次数；9:30 及以后修改或撤销都不成功并提示截止。
- 实际：确认框“撤掉 9 月 21 日（周二）的菜单？这天已有 2 人订餐（A 2、B 0）……”，“确认撤掉”为红色；撤掉后菜单卡写“9/21 09:00 撤掉，原有 2 份订单已作废”。s1 订餐页周二“当天不开餐 / 食堂已撤掉这天的菜单，你原来订的 A 已作废，不计次数。”，无可选项；我的订餐“当天不开餐 食堂撤掉了这天的菜单，原订的 A 已作废”；接口订周二返回 `NO_MENU`。份数页“9 月 21 日（周二）不开餐 / 这天的菜单已于 9/21 09:00 撤掉，没有份数。”。重放后 s1 周二为“还没选”（`myChoice: null`），s6 重订 B 成功。9/23 撤掉的 s1 订单与 9/21 均未计入整月次数（s1 = 3）。周三 09:29:30 打开、09:30:00 提交改名：顶部提示“9 月 22 日（周三）已过截止时间 9:30，当天菜单不能再修改或撤销，修改没有保存。”，菜名未变；09:31 接口撤掉 409 `DEADLINE_PASSED`、接口改名 `rejected: DEADLINE_PASSED`；页面上周三卡只读、无撤掉链接；周五 09:29:50 打开撤掉框、09:30:00 确认，提示“9 月 24 日已过截止时间 9:30……”，周五仍为已放。
- 证据：`evidence/steps/withdraw-canteen-deadline.txt`、`evidence/counts-T2-withdrawn.json`、`evidence/steps/export.txt`；`evidence/screens/withdraw-00-menu-this-week-0900-1440.png`、`withdraw-01-confirm-1440.png`、`withdraw-02-menu-after-1440.png`、`withdraw-03-employee-order-390.png`、`withdraw-04-employee-myorders-390.png`、`withdraw-05-counts-1440.png`、`withdraw-06-republished-1440.png`、`withdraw-07-employee-after-republish-390.png`、`canteen-late-01-modify-rejected-1440.png`、`canteen-late-02-readonly-1440.png`、`canteen-late-03-withdraw-rejected-1440.png`。

### AC-105 导出当月 — 达标（met）

- 预期：9/15 09:00 选 2077 年 9 月（本月）：提醒样式写这个月还没结束、月底重新导出；只计截至 9/14 的已截止日子（s1 2、s2 2、s5 1，开餐日 2）。
- 实际：橙色提示“9 月还没结束。导出的是截至 9 月 14 日已过截止时间的次数，之后的日子不计入；月底请重新导出。”，“9 月已截止 2 个开餐日 · 将导出 12 人”；文件中 s1 2、s2 2、s3 0、s6 0、s5 1；summary `isCurrentMonth: true`、`countedThrough: 2077-09-14`。
- 证据：`evidence/steps/export.txt`、`evidence/export-current-month-rows-mine.json`、`evidence/export-summary-current.json`；`evidence/screens/export-current-month-admin-1440.png`、`export-current-month-admin-390.png`。

### AC-106 导出文件只有四列 — 达标（met）

- 预期：只有工号、姓名、部门、当月次数四列，没有手机号、邮箱。
- 实际：表头恰为 `["工号","姓名","部门","当月次数"]`，各行 4 个单元格。
- 证据：`evidence/steps/export.txt`、`evidence/export-full-month-2077-09.xlsx`、`evidence/export-full-month-all-rows.json`。

### AC-107 月份不合要求不生成文件 — 达标（met）

- 预期：以后的月份等不合要求时不生成文件，接口 400 并指明参数 `month`。
- 实际：页面月份下拉只到“2077 年 10 月（本月）”，没有以后的月份；带 `?month=2099-12` 打开页面不会选中它。接口：`2099-12`、`2020-01`（早于系统开始）→ 400 `OUT_OF_RANGE`；`2077-9`、`abc`、`2077-13` → 400 `INVALID_FORMAT`；空值 → `EMPTY`；缺参数 → `MISSING`；重复 → `DUPLICATE`；均为 JSON 错误体、`param: "month"`，不返回文件，错误体不回显原值。
- 证据：`evidence/steps/export.txt`。

### AC-110 行政不能停用自己 — 达标（met）

- 预期：账号列表自己那一行“停用”不可点；接口停用自己被拒。
- 实际：A001 行写“预置行政管理员（我）”，“停用”按钮 `disabled`；`POST /api/accounts/1/disable` 返回 409 `CANNOT_DISABLE_SELF`“不能停用自己的账号。”。
- 证据：`evidence/steps/accounts.txt`；`evidence/screens/accounts-01-list-self-row-1440.png`。

### AC-111 编辑账号 — 达标（met）

- 预期：工号不能改；姓名、部门、角色改后保存成功、列表显示新值。
- 实际：编辑框“工号 / 登录名（不能改）”输入框不可编辑；把姓名改为“编辑后”、部门改为新部门“QA9编辑后部”、角色改为行政管理员，保存后列表行为“qa9-0rv5z-ed 编辑后 QA9编辑后部 行政管理员 在用”，接口查询一致；接口带 `loginId` 修改返回 400 `INVALID_BODY`“工号不能改”。
- 证据：`evidence/steps/accounts.txt`；`evidence/screens/accounts-03-edit-dialog-1440.png`、`accounts-04-after-edit-1440.png`。

### AC-112 新建时工号重复、缺部门 — 达标（met）

- 预期：工号与已停用账号相同（含大小写不同、前后空格）不保存，提示“工号 X 已存在（姓名，部门）”；员工、行政管理员缺部门不保存。
- 实际：用已停用的 `qa9-0rv5z-s2` 与其大写加空格写法新建，对话框都停留并写“工号 qa9-0rv5z-s2 已存在（统计二，QA9统计Y-0rv5z）。”；员工与行政管理员缺部门都写“员工、行政管理员必须填部门。”，没有建出账号（按工号搜索 0 条）；姓名只填空格写“请填写姓名。”；接口重复工号 409 `LOGIN_ID_EXISTS`。
- 证据：`evidence/steps/accounts.txt`；`evidence/screens/accounts-02-create-dup-disabled-1440.png`、`accounts-02-create-dup-uppercase-1440.png`、`accounts-02-create-employee-no-dept-1440.png`、`accounts-02-create-admin-no-dept-1440.png`、`accounts-02-create-blank-name-1440.png`。

### AC-113 重新启用 — 达标（met）

- 预期：s4（停用时 9/15 的 A 被取消）在 9/14 10:00 重新启用后能登录、能订餐，9/15 仍为不吃。
- 实际：点“重新启用”后行状态为“在用”；s4 登录进入订餐页，9/15 卡片选中“不吃”（接口 `NONE`），订 9/16 B 保存成功（接口 `09-16:B`）。
- 证据：`evidence/steps/accounts.txt`；`evidence/screens/accounts-05-reenabled-1440.png`、`accounts-06-s4-after-enable-order-390.png`。

### AC-117 行政不能改自己的角色 — 达标（met）

- 预期：行政管理员编辑自己时角色不能改，姓名、部门能改；之后仍是行政管理员、账号管理和名单导入能打开；编辑另一个行政管理员时角色可以改。
- 实际：新建的 `qa9-0rv5z-adm2` 编辑自己：角色下拉 `disabled`，提示“不能修改自己的角色。”；改姓名“行政二改名”、部门“QA9行政改”保存成功；接口改成员工、食堂管理员都返回 409 `CANNOT_CHANGE_OWN_ROLE`；`/api/me` 仍为 admin，`GET /api/accounts` 200，名单导入页可打开。编辑 `qa9-0rv5z-adm3`（行政管理员）时角色可选，改成员工后列表显示“员工”。
- 证据：`evidence/steps/accounts.txt`；`evidence/screens/accounts-07-edit-self-1440.png`、`accounts-08-edit-other-admin-1440.png`。

### AC13 员工权限、行政为自己订餐 — 达标（met）

- 预期：员工导航只有订餐、我的订餐、修改密码；直接打开菜单管理、份数统计、导出、账号管理、名单导入都显示无权限页，不拿到任何数据；对应接口 403 且不返回数据；行政管理员能像员工一样为自己订餐。
- 实际：QA-E01 主导航为“订餐、我的订餐、修改密码”；打开 `/canteen/menu`、`/canteen/counts`、`/export`、`/admin/accounts`、`/admin/import` 都显示“🔒 你没有权限打开这个页面 / 如需使用，请联系行政部。/ 回到订餐”，页面只请求了 `/api/me`；菜单、份数、导出（含文件）、账号、部门、停用、重置、模板、导入共 15 个接口均 403 `FORBIDDEN`，错误体中没有数据。A001 在订餐页下周为自己订 9/22 B，保存成功，我的订餐显示 B。只能看和改自己的订单见 AC-115。
- 证据：`evidence/steps/permissions.txt`；`evidence/screens/perm-01-employee-nav-1440.png`、`perm-02-employee-forbidden-admin-import-1440.png`、`perm-03-employee-forbidden-390.png`、`perm-05-admin-order-self-390.png`、`perm-06-admin-myorders-390.png`。

### AC16 食堂管理员权限 — 达标（met）

- 预期：食堂管理员能放菜单、改菜单、看份数、导出；看不到也打不开账号管理与名单导入。
- 实际：QA-C01 主导航为“菜单管理、份数统计、月度导出、修改密码”；放菜单、改菜单、撤掉、看份数、导出均已在 AC1、AC6、AC15、AC7、AC8 中由 QA-C01 完成；打开 `/admin/accounts`、`/admin/import` 显示无权限页；账号与导入相关 7 个接口均 403。
- 证据：`evidence/steps/permissions.txt`；`evidence/screens/perm-07-canteen-forbidden-accounts-1440.png`、`perm-08-canteen-forbidden-import-1440.png`、`menu-02-published-1440.png`、`counts-01-mon-after-1440.png`、`export-full-month-canteen-1440.png`。

### AC-115 员工 X 不能看到或改动员工 Y 的订单 — 达标（met）

- 预期：订餐接口只操作本人；带别人的账号参数也看不到、改不了；页面改地址也只显示本人。
- 实际：s3 带 `accountId`、`loginId`、`userId` 查询 s1 的订单都 400 `UNKNOWN_PARAMETER`；`/api/orders/{id}`、`/api/accounts/{id}` 404；在提交体里加 `accountId` / `loginId` 指向 s1，保存的是 s3 自己的 9/17，s1 的 9/17 仍为不吃。s3 自己的接口返回中没有 s1 的工号或姓名。页面 `/order?…&accountId=…`、`/my-orders?accountId=…`、`/my-orders?user=…` 都只显示 s3 自己。账号接口返回字段中没有密码或哈希。
- 证据：`evidence/steps/permissions.txt`、`evidence/perm-s3-own-week.json`；`evidence/screens/perm-04-s3-myorders-with-param-390.png`。

### AC14 名单导入 — 达标（met）

- 预期：上传 10 行的 .xlsx（`evidence/import-files/ok10.xlsx`），其中第 5 行工号与已停用账号 `qa9-0rv5z-s2` 相同、第 8 行缺部门：建 8 个员工账号，列出第 5、8 行与原因；导入的账号能用工号登录；同一文件内重复的几行都不导入，原因写“文件内工号重复（第 x、y 行）”；行号为 Excel 行号。
- 实际：结果页“文件行数 10 / 已建账号 8 / 未导入 2”，表格两行：`5 qa9-0rv5z-s2 … 工号重复：系统中已有账号 qa9-0rv5z-s2（统计二）`、`8 qa90rv5zi07 缺部门 （空） 缺少部门`；接口按前缀查到 8 个账号；初始密码清单 8 人都能登录，角色员工、部门为文件里的“QA9导入部0rv5z”。`dup.xlsx`（第 2、4 行工号只差大小写与空格，第 5 行缺工号，第 6 行缺姓名与部门）：建 2 个，第 2、4 行原因都写“文件内工号重复（第 2、4 行）”，第 5 行“缺少工号”，第 6 行“缺少姓名、部门”。同一文件再导一次：0 建、10 行未导入。
- 证据：`evidence/steps/import.txt`、`evidence/import-files/ok10.xlsx`、`evidence/import-files/dup.xlsx`；`evidence/screens/import-06-ok10-1440.png`、`import-08-dup-1440.png`。

### AC-108 文件不对时一行都不导入 — 达标（met）

- 预期：.docx、表头不对、超过 1000 行都提示文件不对、没有导入任何账号；1000 行（边界）可以处理。
- 实际：`name-list.docx` 提示““name-list.docx”不能导入：只支持 .xlsx 文件。没有导入任何账号。”；`badheader.xlsx`（第一行“编号、姓名、部门”）提示“第一行必须是表头：工号、姓名、部门。没有导入任何账号。”；`rows1001.xlsx` 提示“一次最多 1000 行，这个文件有 1001 行。没有导入任何账号。”；三次之后按前缀查询账号数均为 0。边界：1000 行（都缺部门）的文件被接受并逐行列出 1000 行问题、建 0 个。
- 证据：`evidence/steps/import.txt`、`evidence/import-files/`；`evidence/screens/import-02-docx-1440.png`、`import-03-badheader-1440.png`、`import-04-rows1001-1440.png`、`import-05-rows1000-1440.png`。

### AC-109 初始密码清单 — 达标（met）

- 预期：导入完成后可下载清单（工号、姓名、初始密码）；用清单登录须先设置新密码。
- 实际：下载 `初始密码_8人.xlsx`，工作表“初始密码”，表头 `工号 | 姓名 | 初始密码`，8 行按工号排序，密码各不相同；用第一行登录进入“请先设置新密码”，`mustChangePassword = true`；8 人接口登录都成功且须改密。离开结果页再返回，没有“下载初始密码清单”按钮（实现申报的提示：只能在这一页下载）。证据中密码已替换为 `***`。
- 证据：`evidence/steps/import.txt`、`evidence/import-password-list-redacted.json`；`evidence/screens/import-07-login-from-list-390.png`。

### AC11 手机 375 像素 — 达标（met）

- 预期：375×812 视口下，员工从登录页开始登录、看菜单、订一周、改订、取消，每一步 `document.documentElement.scrollWidth ≤ 375`，按钮都能点到。
- 实际：新员工 `qa9-12upm-mob`（较长的姓名与部门名，菜名含长括注）：登录页、订餐本周、下周菜单、保存一周（A 2、B 1、不吃 1）、改订周一为 B、取消周二（改成不吃）、我的订餐、修改密码、“今天 9:12”的本周页，scrollWidth 都是 375；底部固定的“保存下周选择”在视口内可点；接口结果 10-10 B、10-11 NONE、10-12 A、10-13 NONE，与操作一致。说明：本条按“从登录页 `/login` 开始”判定；站点首页地址 `/` 报错的问题已在 AC-114 判不达标。
- 证据：`evidence/steps/mobile-375.txt`；`evidence/screens/mobile375-01-login.png`、`mobile375-02-order-this.png`、`mobile375-03-order-next-menu.png`、`mobile375-04-saved.png`、`mobile375-05-changed-cancelled.png`、`mobile375-06-myorders.png`、`mobile375-07-password.png`、`mobile375-08-today.png`。

### AC-116 日志不含口令与客户内容 — 无法验证（unverifiable，测试缺口 / test-gap）

- 预期：日志中不出现密码、临时密码、初始密码清单内容，也不出现上传名单与导出文件的内容。
- 实际与理由：规格本条注明“需要读代码证明”，“日志中不出现”要求覆盖所有代码路径（包括异常与 500），公开入口无法穷尽，按规则判无法验证、归为测试缺口，交产品负责人确认是否接受由开发者集成测试（计划 7.6 节所述 AC-116 日志检查）证明。参考观察：平台读取的测试环境日志（状态 ok，核验期间 2979 行）中，三个机密值、本轮建的工号、姓名、部门名、菜名、URL 编码姓名、查询串都出现 0 次；“password”只出现在请求路径中。平台日志本身已脱敏，不能据此证明原始日志也不含这些内容。
- 证据：`evidence/service-logs-check.txt`。

### 观感检查点（LF-001～LF-018）

原型截图在本地按原型文件渲染作对照（原型顶部的“原型状态条”不算产品界面）。各页桌面 1440 与手机 390 都看过；员工各页另看 375（AC11）。

| 编号 | 结论 | 看到的（对照原型） | 证据 |
|---|---|---|---|
| LF-001 登录页 | 达标 | 居中“午餐预订”与“公司食堂 · 提前订餐”，两个框“工号 / 登录名”“密码”，“登录”按钮，下方“忘记密码？请联系行政部重置。”；出错提示红框在表单顶部；与原型一致；390 无横向滚动 | `screens/auth-14-login-1440.png`、`auth-13-login-390.png`、`auth-11-login-wrong-password-1440.png` |
| LF-002 手机顶栏与底部导航 | **不达标（产品缺陷 / interface）** | 员工：底部固定“订餐 / 我的订餐 / 密码”，当前项蓝色高亮（`aria-current`）；顶部系统名、“qa9-0j1q7-e1 核验甲 · QA9部”、“退出”——符合。**行政管理员**：底部导航正确，但顶部横向导航在 390 宽度下变成竖排 6 项、占去约 240 像素高，当前用户只显示“A001 预…”，姓名“预置行政管理员”与部门“行政部”都看不到（姓名并不长，被导航挤掉）；LF-002 要求员工和行政管理员都显示“工号 姓名 · 部门” | `screens/perm-05-admin-order-self-390.png`、`perm-06-admin-myorders-390.png`、`accounts-09-list-390.png`（行政）；`auth-16-change-pw-ok-390.png`、`myorders-02-390.png`（员工） |
| LF-003 订餐页 | 达标 | 标题旁“每天 9:30 截止”；并排“本周 M/D–M/D”“下周 M/D–M/D”；每天一卡写日期星期与“截止 M/D 9:30”；A、B、不吃三行单选，字母在前、菜名在后，辣的带“🌶 辣”；底部固定“保存本周选择 / 保存下周选择” | `screens/order-01-next-week-390.png`、`order-04-next-week-1440.png` |
| LF-004 特殊日子 | 达标 | 没放菜单“不开餐 / 食堂没有放这天的菜单，不能订。”；撤掉“当天不开餐”并用红字写原订作废；已截止“🔒 已截止”只显示选择；今天未截止卡片蓝框突出并写“今天 9:30 截止” | `screens/withdraw-03-employee-order-390.png`、`deadline-03-locked-0930-390.png`、`deadline-01-today-before-0920-390.png` |
| LF-005 菜单有调整 | 达标 | 橙色“菜单有调整”标签，订餐页写“你订的 A 由“黄焖鸡米饭”换成了“土豆烧鸡米饭”。”，我的订餐写“原为“黄焖鸡米饭”” | `screens/adjust-02-e1-order-390.png`、`adjust-03-e1-myorders-390.png` |
| LF-006 截止后提交被拒 | 达标 | 页面顶部红色提示写明哪天、没保存、仍为什么选择 | `screens/deadline-04-late-reject-390.png` |
| LF-007 我的订餐 | 达标 | 本周、下周两块，标题写周次与日期，右侧“去改订 ›”；每行左日期星期（今天写“今天”），中间字母标记加菜名或不吃 / 还没选（不选按不吃处理）/ 不开餐 / 当天不开餐，右侧“已截止”或“9:30 截止”；底部“只显示本周和下周。”；与原型一致 | `screens/deadline-07-myorders-1440.png`、`deadline-08-e2-myorders-0912-390.png`、`withdraw-04-employee-myorders-390.png` |
| LF-008 管理页横向导航 | 达标 | 食堂：“午餐预订 食堂管理”+ 菜单管理、份数统计、月度导出、修改密码；行政：“午餐预订 行政管理”+ 订餐、我的订餐、账号管理、名单导入、月度导出、修改密码；只列本角色能用的（桌面）。手机宽度下的问题见 LF-002 与观察 | `screens/menu-02-published-1440.png`、`accounts-10-list-1440.png` |
| LF-009 菜单管理 | 达标 | 标题下“两个菜名都留空即可（不开餐）”；右上“‹ 上一周”“下一周 ›”与日期范围；5 张卡写日期、星期、状态（未放、已放、不开餐、已截止、已撤掉）；已放写“已订 A x · B y”；菜名框与“辣”勾选；已放未截止有“撤掉这天菜单”；已截止只读；未放的周“保存并放出”，已放的周“放弃修改”“保存修改” | `screens/menu-01-incomplete-tue-1440.png`、`menu-02-published-1440.png`、`menu-03-published-390.png`、`canteen-late-01-modify-rejected-1440.png` |
| LF-010 菜单确认框 | 达标 | 改菜框逐条“日期、套餐：原菜名 → 新菜名”与受影响人数；撤掉框写已订人数（A、B 各多少）与三条后果，“确认撤掉”红色。取消按钮写“取消”（实现申报的偏离原型“返回”） | `screens/adjust-01-confirm-dialog-1440.png`、`withdraw-01-confirm-1440.png` |
| LF-011 份数统计 | 达标 | 右上日期下拉；合计、A（菜名）、B（菜名、辣）三块；提示条“已截止（9:30），份数不再变化”或“尚未截止……数字可能变化”；按部门表列部门、A、B、合计，末行合计；撤掉的日子空状态“9 月 21 日（周二）不开餐” | `screens/counts-01-mon-after-1440.png`、`counts-01-mon-before-1440.png`、`withdraw-05-counts-1440.png` |
| LF-012 月度导出 | 达标 | 月份下拉、“计数口径”框、“9 月共 9 个开餐日 · 将导出 12 人”（当月为“已截止 2 个开餐日”）、“⬇ 导出 Excel”；当月时橙色提醒 | `screens/export-current-month-admin-1440.png`、`export-full-month-canteen-1440.png`、`export-current-month-admin-390.png` |
| LF-013 账号管理 | 达标 | 标题下“共 77 个账号，其中已停用 60 个。”；右上“批量导入名单”“+ 新建账号”；搜索框与角色、部门、状态三个下拉；列为工号 / 登录名、姓名、部门、角色、状态、创建时间、操作，底部分页；自己行“（我）”、停用不可点；已停用行淡色、“已停用”加日期、只有“重新启用”。手机宽度下表格在卡片内横向滑动，与原型同样做法 | `screens/accounts-10-list-1440.png`、`accounts-01-list-self-row-1440.png`、`accounts-09-list-390.png`、`accounts-12-list-390-scrolled.png` |
| LF-014 初始 / 临时密码 | 达标 | 对话框里大号等宽字显示，旁有“复制”，写“密码只显示这一次，请转告本人。”（截图前已把真实密码替换成示例文字） | `screens/auth-01-create-employee-password-dialog-1440.png`、`auth-18-reset-done-1440.png` |
| LF-015 名单导入 | 达标 | 拖放区写“仅支持 .xlsx；第一行为表头：工号、姓名、部门；一次最多 1000 行。”；“⬇ 下载模板”与模板样例；结果页三块数字（文件行数、已建账号、未导入）、未导入行表格（行号、工号、姓名、部门、原因）、“下载初始密码清单”“查看账号”“再导入一个文件” | `screens/import-01-page-1440.png`、`import-06-ok10-1440.png`、`import-09-page-390.png` |
| LF-016 修改密码页 | 达标 | “修改密码”：当前密码、新密码、再次输入新密码与密码要求；首次登录 / 重置后标题“请先设置新密码”，说明正在用临时密码，没有“当前密码”框 | `screens/auth-15-change-pw-current-wrong-390.png`、`auth-04-first-login-must-change-390.png`、`mobile375-07-password.png` |
| LF-017 无权限页 | 达标 | 锁形图标、“你没有权限打开这个页面”“如需使用，请联系行政部。”、返回按钮（“回到订餐 / 回到菜单管理”） | `screens/perm-02-employee-forbidden-admin-import-1440.png`、`perm-03-employee-forbidden-390.png` |
| LF-018 375 像素无横向滚动 | 达标 | 登录、订餐、我的订餐、密码各页 scrollWidth = 375 | `steps/mobile-375.txt`、`screens/mobile375-01-login.png`、`mobile375-06-myorders.png` |

LF-002 不达标的复现（第 1 轮）：A001 登录，视口 390×844，打开 `/order` 或 `/my-orders`，看顶栏右侧当前用户文字。

**LF-002 第 2 轮重验：达标（met）**

- 预期（LF-002）：员工和行政管理员在手机宽度下，底部固定导航“订餐”“我的订餐”“密码”三项，当前项高亮；顶部显示系统名、当前用户“工号 姓名 · 部门”和“退出”。
- 实际（390×844）：
  - 行政管理员 A001：`/order`、`/my-orders`、`/password`、`/admin/accounts`、`/admin/import`、`/export` 六页顶栏第一行为“🍱 午餐预订”、完整的“A001 预置行政管理员 · 行政部”（未截断）、“退出”；第二行一行横排“账号管理 名单导入 月度导出”（不再竖排，顶栏高 72 像素）；底部固定“订餐 / 我的订餐 / 密码”，在订餐、我的订餐、密码页对应项蓝色高亮（`aria-current`），在账号管理等三页底部没有高亮项、顶部对应项高亮。页面 scrollWidth = 390，无横向滚动。顶部去掉与底部重复的三项、隐藏“行政管理”小字，是输入 `implementation` 中申报的偏离原型（理由：避免挤掉当前用户以满足 LF-002），不判不达标。
  - 员工 QA-E01：`/order`、`/my-orders`、`/password` 顶栏“🍱 午餐预订”“QA-E01 核验员工 · 核验部”“退出”，底部三项当前项高亮，与第 1 轮一致。
  - 对照：A001 在 1440 宽度顶栏仍为“午餐预订 行政管理 + 订餐、我的订餐、账号管理、名单导入、月度导出、修改密码 + 当前用户 + 退出”；食堂管理员 QA-C01 在 390 宽度同样两行、当前用户完整。
- 证据：`evidence/steps/r2-recheck.txt`、`evidence/steps/r2-run.txt`；`evidence/screens/r2-lf002-A001-order-390.png`、`r2-lf002-A001-my-orders-390.png`、`r2-lf002-A001-password-390.png`、`r2-lf002-A001-admin-accounts-390.png`、`r2-lf002-A001-admin-import-390.png`、`r2-lf002-A001-export-390.png`、`r2-lf002-QA-E01-order-390.png`、`r2-lf002-QA-E01-my-orders-390.png`、`r2-lf002-QA-E01-password-390.png`、`r2-lf002-A001-admin-accounts-1440.png`、`r2-lf002-QA-C01-canteen-menu-390.png`。

## 未申报的自定事项

第 3 轮：没有发现新的未申报事项（导出摘要返回的 `countedThrough`、重置确认框、导入页“清单只能在这一页下载”等都在输入 `implementation` 的自定事项中）。

第 1、2 轮：无。核验中看到的辅助显示（如“不吃（取消今天的订餐）”、订餐页剩余时间、重置确认框、导出默认上个月、按部门表列出全部在用部门等）都在输入 `implementation` 的自定事项中，或属于规格允许实现自定的辅助显示。

## 观察（不判达标与否）

1. 食堂管理员、行政管理员在 390 宽度下，顶部横向导航变成竖排，约占首屏 1/4 高（如 `screens/counts-02-mon-after-390.png`、`menu-03-published-390.png`）；原型为一行横向导航。规格对管理页手机布局没有观感要求，行政管理员的影响已在 LF-002 判定。
2. 订餐保存结果的“还没选”里会列出本周已截止、没有选过的日子（如 `screens/perm-05-admin-order-self-390.png`“9/20、9/21、9/24 还没选”中的已截止日子），这些日子已不能再选。
3. 员工在订餐页只改某一天并保存时，页面会把这一周所有已选的日子一起提交，所以其他被调整日子的“菜单有调整”标记也随之消失（`steps/adjust-deadline.txt`）；员工保存前在同一页面上能看到这些标记。
4. （第 3 轮）同时发 20 个错密码请求时，其中 2～3 个请求直接返回“已锁定”（423），其余返回“账号或密码不正确”；结果都是锁定。规格没有要求并发时每个请求的提示，只记录（`steps/r3-auth.txt`）。
5. （第 3 轮）订餐保存请求体里多出的 `accountId`、`loginId` 字段被忽略，保存的仍是本人订单（AC-115 已判）。组织约定只管查询参数，请求体多余字段的处理计划没有写，只记录（`steps/r3-permissions-params.txt`）。

## 冒烟的挑选与确认

- 第 3 轮：情况与前两轮相同——本次端到端用例只有整套命令 `bash e2e/run.sh`，没有能单独运行某一条用例的命令，工作区也没有 `e2e/` 目录可确认，故不挑冒烟候选；`smokeUpdates` 为空，没有要确认的更新或去掉的用例。
- 第 1、2 轮记录：

- 本次端到端用例只给出一条整套命令 `bash e2e/run.sh`（9 个文件、24 条用例）；输入里没有单个用例的命令，本工作区也没有 `e2e/` 目录，无法确认 `run.sh` 能否只跑其中一个文件。因此没有挑选冒烟候选，原因写入结果摘要。
- 输入 `implementation.smokeUpdates` 为空，没有要确认的更新或去掉的用例。

## 汇总

第 3 轮（按 AI 评审 3 条意见重验受影响条目）：重验 19 条——AC1、AC3、AC6、AC9、AC10、AC12、AC13、AC14、AC15、AC16、AC-101、AC-102、AC-103、AC-107、AC-110、AC-111、AC-113、AC-115、AC-117——全部达标，没有不达标或无法验证的条目。评审 1：同时 5 个、6 个、20 个错密码后账号都被锁定，4 个不锁。评审 2：9:30 前撤掉且不重新放出的日子，截止后份数为 0，当月导出不计这天。评审 3：14 个接口带未识别查询参数都返回 400 并指明参数名，且不做任何改动。其余条目沿用上一轮结论：AC-116 仍为无法验证（测试缺口），其他达标。冒烟：不挑候选（理由同前），`smokeUpdates` 为空。

第 2 轮（重验）：AC-114 达标、LF-002 达标；本轮没有新的不达标条目。合并第 1 轮沿用的结论后：意图 AC1～AC16 全部达标；规格新增 AC-101～AC-117 中 AC-116 无法验证（测试缺口），其余达标；观感检查点 LF-001～LF-018 全部达标。冒烟：与第 1 轮相同，本次端到端用例只有整套命令 `bash e2e/run.sh`，没有可单独运行的单条用例命令，不挑候选；`smokeUpdates` 为空。

第 1 轮汇总（AC-114、LF-002 的结论已由第 2 轮替代）：

- 意图 AC1～AC16：全部达标。
- 规格新增 AC-101～AC-117：AC-114 不达标（站点首页地址 `/` 返回 JSON 报错，不转登录页）；AC-116 无法验证（测试缺口，需开发者测试证明）；其余 15 条达标。
- 观感检查点 LF-001～LF-018：LF-002 不达标（行政管理员手机宽度下顶栏看不到姓名与部门）；其余 17 条达标。
- 产品缺陷 2 项：AC-114（functional-defect）、LF-002（interface）。
