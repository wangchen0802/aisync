# GTM 控制台 · Agent 原生 GTM

SimReal 的增长流水线：**agent 选题 → agent 写稿 → 审稿闸 → 排期分发 → 数据回收**。人只看需要人看的稿子。

和 SimReal Sync、需求雷达在同一个仓库，独立部署（Root Directory 选 `gtm`）。表都以 `gtm_` 开头，可以和雷达共用一个数据库，共用之后选题和外联能直接读雷达的信号。

## 它怎么工作

| 环节 | 谁做 | 说明 |
| --- | --- | --- |
| 素材 | 团队 | 产品进展、实测结果、活动、想法，随手丢进「选题 → 素材」，或者在 Claude 里说「记到 GTM」（MCP `add_material`） |
| 选题 | 选题 agent | 读素材、事实库、内容支柱、最近发过的内容和需求雷达的信号，每周一自动出一批选题 |
| 写稿 | 写稿 agent | 一个想法按各渠道的写法各写一篇：X、LinkedIn、Newsletter、冷邮件用英文；小红书、公众号、即刻用中文 |
| 外联 | 外联 agent | 雷达上有人公开说「在找」的信号，一键写成冷邮件，永远人工发送 |
| 审稿闸 | 规则 + Claude | 每篇稿子在排期前、发布前各查一遍（见下） |
| 发布 | 发布器 | X 和 LinkedIn 走 API；小红书、公众号、即刻、Newsletter、冷邮件到点在群里提醒，人去发，发完把链接贴回来 |
| 数据 | 定时任务 | 每天拉 X 的曝光和互动，每周一往群里发周报 |

没有 `ANTHROPIC_API_KEY` 也能用：每个 agent 都有「复制提示词」按钮，在自己的 Claude / ChatGPT 订阅里跑，再把 JSON 粘回来。也可以在 设置 → 连接 Claude 里把 MCP 地址加进 Claude，直接在 Claude 里写稿，稿子进队列。

## 审稿闸：什么能自动发

规则写在 `lib/guard.ts`，测试在 `tests/guard.test.ts`。依据是 simr-internal 的 `STYLE.md` 和 `principles.md`。

**必须改（拦下，不能发）**：保密名单里的名字；「绝对安全」一类的说法；邮箱、电话、微信号；超长；缺标题。

**需人看（转人工）**：不在事实库里的数字，或者来自还没批准的事实；用了某条事实的数字却没带它的标签（比如 synthetic）；夸张用词、表情、英文感叹号；提到客户或采用情况（我们还没有付费客户）；价格、融资、法务、合规、承诺；@ 别人；白名单以外的链接。

**低风险（可以自动发）**：上面一条都没有，并且同时满足：
- 类型是「观点」「进展」或「改写分发」。发布、行业评论、招募、活动、回复、外联永远人工审核；
- 渠道是 API 渠道（X、LinkedIn），而且管理员在「渠道」里打开了自动发布；
- 配置了 API Key 的话，还要通过 Claude 的二次复核（拿不准就判不通过）。

低风险稿子先进**冷静期**（默认 120 分钟），排进渠道下一个空的时段，同时推送到群里，冷静期内可以取消。到点发布前再查一遍：事实被撤回批准、规则改了、渠道关了，都会退回人工。

**三档模式**（设置 → 自动驾驶）：全人工 / **演练（默认）**：到点只记录「本应发出」，不真发 / 自动驾驶。顶栏的「暂停发布」任何人都能按，恢复需要管理员。

**事实库**：对外的每个数字都必须来自这里一条已批准的事实。起始的 9 条来自 simr-internal 的 `product/site/drafts/home.md` 和 `one-pager.md`。那两份都是未发布的草稿，所以默认没有批准，要管理员逐条确认。

## 部署（约 15 分钟）

1. Vercel → Add New → Project，选这个仓库，**Root Directory 选 `gtm`**。
2. 数据库：**直接用需求雷达的 `DATABASE_URL`**（推荐），或者新建一个 Neon。表在第一次访问时自动创建。
3. 环境变量：

   | 变量 | 必填 | 说明 |
   | --- | --- | --- |
   | `DATABASE_URL` | ✅ | Postgres |
   | `AUTH_SECRET` | ✅ | `openssl rand -base64 32` |
   | `TEAM_PASSCODE` 或 `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | ✅ 至少一种 | 登录方式。第一个登录的人是管理员 |
   | `ALLOWED_EMAIL_DOMAINS` | 建议 | 例如 `simreal.ai` |
   | `CRON_SECRET` | ✅ | 定时发布要用 |
   | `X_API_KEY` / `X_API_SECRET` / `X_ACCESS_TOKEN` / `X_ACCESS_SECRET` | 发 X 要 | developer.x.com：App 权限设为 **Read and write**，**改完权限再**生成 Access Token 和 Secret |
   | `X_BEARER_TOKEN` | 可选 | 拉曝光数据 |
   | `LINKEDIN_ACCESS_TOKEN` / `LINKEDIN_AUTHOR_URN` | 发 LinkedIn 要 | 公司主页要申请 Community Management API（`w_organization_social`），URN 写 `urn:li:organization:<id>`；个人号用 Share on LinkedIn（`w_member_social`），URN 写 `urn:li:person:<id>`。token 60 天过期 |
   | `LINKEDIN_VERSION` | 可选 | 默认 `202511`。LinkedIn 的版本号约一年过期，到时改成新的 `YYYYMM` |
   | `LARK_WEBHOOK_URL` / `SLACK_WEBHOOK_URL` | 建议 | 冷静期提醒、待审、发布失败、周报。也可以在 设置 → 通知 里填 |
   | `ANTHROPIC_API_KEY` | 可选 | agent 自己跑（默认模型 `claude-opus-5-5`，可用 `ANTHROPIC_MODEL` 改）。不填就用自己的 Claude |

4. **定时发布**：Vercel Hobby 的定时任务一天只跑一次（`vercel.json` 里配了每天的 `/api/cron/daily` 和周一的 `/api/cron/weekly`）。要按时段发，用 cron-job.org 或 GitHub Actions 每 10–15 分钟调用一次 `https://<域名>/api/cron/tick?key=<CRON_SECRET>`。Vercel Pro 可以直接在 `vercel.json` 里加。
5. 打开 `https://<域名>/api/health`，检查 `database`、`auth_secret`、`cron_secret`、`publish.x`、`publish.linkedin`。

## 上线顺序（建议）

1. 登录（第一个人是管理员），在 设置 → 审稿规则 里**填保密名单**：供应商、买家、合作方、个人的名字。
2. 在事实库里**逐条批准**可以公开的数字。
3. 模式保持**演练**，打开 X 的自动发布，跑一周，看「已发布」里的演练记录，确认这些稿子真发出去你也放心。
4. 切到自动驾驶。LinkedIn 等一周再开。中文渠道一直人工发。

## 定时任务

| 路径 | 什么时候 | 做什么 |
| --- | --- | --- |
| `/api/cron/tick` | 每 10–15 分钟（外部调度） | 发布到点的稿子：先复查，演练模式只记录；手动渠道到点在群里提醒 |
| `/api/cron/daily` | 每天 | 兜底发布一次、拉 X 数据、把待审 / 需修改的稿子列到群里 |
| `/api/cron/weekly` | 周一 | 周报；有 API Key 时选题 agent 出 6 个选题、写稿 agent 写前 3 个（数量在设置项 `weekly_drafts`） |

都需要 `Authorization: Bearer $CRON_SECRET` 或 `?key=`。

## MCP（在 Claude 里写稿）

设置页里有个人地址 `https://<域名>/api/mcp/<个人密钥>`。可以加成 Claude.ai 的自定义连接器，或者在 Claude Code 里运行 `claude mcp add --transport http simreal-gtm <地址>`。工具：`gtm_context`、`writing_brief`、`submit_drafts`、`add_ideas`、`add_material`、`queue`、`market_signals`。Claude 只能把稿子交进队列，不能发布。

## 开发

```bash
npm install
npm test            # 审稿闸、排期、OAuth 签名
npm run typecheck
DATABASE_URL=… AUTH_SECRET=… TEAM_PASSCODE=… npm run dev   # http://localhost:3200
```

`X_API_BASE` 可以把 X 的请求指向本地的模拟服务器，测试发布时用。

## 还没做

- 小红书、即刻没有开放发帖 API，所以只做半自动（写好、提醒、人发、贴链接）。公众号「推到草稿箱」需要固定出口 IP，放到第二期。
- 评论和私信的监控与回复草稿。
- LinkedIn 的数据回收（要组织权限），Newsletter 工具的 API 对接（要先定用 Buttondown、Beehiiv 还是别的）。
