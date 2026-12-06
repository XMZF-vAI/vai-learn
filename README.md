# vAI LEARN · AI 学习助手

**在线地址：<https://learn.xmzf.space>**（Cloudflare Workers，绑定自定义域名）

拍一道题，学会一道题：上传题目照片或输入问题，AI 导师分步讲解、画图演示、语音陪读，
学习记录云端跨设备同步。热土账号统一登录。

## 技术栈

| 层 | 选型 |
|---|---|
| 边缘运行时 | Cloudflare Workers（零依赖原生 JS，`src/worker.js`） |
| 数据库 | Cloudflare D1（`vai-learn-db`，uuid `a0989434-aaca-4b0e-9ab0-c4d820de7665`）——题目/对话/图片 |
| 静态资源 | Workers Assets（`public/`，MD3 设计语言，无构建步骤） |
| 大模型 | MiniMax `MiniMax-M3.1-Flash`（`api.minimaxi.com`，支持视觉 + 推理链） |
| 语音合成 | MiniMax `speech-02-turbo`（t2a_v2，Worker 代理返回 MP3） |
| 语音识别 | 浏览器 Web Speech API（zh-CN） |
| 账号体系 | 热土用户统一身份（loginkey + TE 授权码模式，服务端交换） |

## 跨设备同步方案（解答"图片与解析如何同步"）

所有用户数据都以**热土用户 uuid** 为主键存在服务端：

- **图片**：客户端压缩（最长边 1600px / JPEG 0.85）→ `POST /api/upload` → D1 `images` 表 BLOB（单行 2MB 限额内）。
- **题目与对话**：D1 `topics` / `messages` 表，AI 回复以规范 HTML 片段落库。
- 任何设备用同一热土账号登录 → `/api/topics` 返回同一份题库，图片经 `/api/image/:id` 按属主鉴权读取。
- 流式回答中断（点"停止生成"）也会把已生成部分落库，不丢数据。

> 为什么不用热土"数据段"？数据段限每用户 10 段、单段 1MB、仅存 JSON、且要求已验证软件，
> 适合无后端桌面软件做配置同步；本项目有自己的 Worker 后端，用 D1 更合适。
> 图片目前存 D1 BLOB；若日后在 Cloudflare 控制台开通 R2，可把 `images.data`
> 迁到 R2（`cf r2 buckets create-by-name vai-learn-media` + 改 worker 三处读写），架构已预留。

## Agent 设计（AI 回复规范）

系统提示词定义了一条解题流水线（读题 → 澄清判断 → 方案 → 分步求解 → 可视化 → 复查 → 主动提问），
并约定输出格式：

- 首行 `<!-- va-meta:{"title":…,"category":…} -->`：程序读取，自动归档标题与学科分类；
- 正文为受限 HTML 片段：`va-read / va-plan / va-solve(分步) / va-fig(内联 SVG + "怎么画"折叠步骤) /
  va-ans(答案) / va-warn(易错) / va-check(考考你)`；
- 题目不清时输出 `va-ask` 主动向用户澄清提问（AI 主动提问能力）；
- 数学公式用 `\( \)` 与 `$$ $$`（KaTeX 渲染）；前端有标签白名单清洗，禁止脚本与外链。

## 用户端能力

- **暂停/停止 AI**：流式回答中可随时"停止生成"（已生成部分自动保存）；TTS 播放条支持暂停/继续/停止。
- **语音输入**：麦克风按钮（Web Speech API），边说边显字；也可打字 / 粘贴。
- **拍照/相册上传**、追问对话框、题库搜索 + 学科筛选、深浅色主题、删除题目。

## 本地开发

```bash
npm run dev        # = wrangler dev，读取 .dev.vars（密钥，勿提交）
```

`.dev.vars` 需包含：`MINIMAX_API_KEY` / `HOTU_TOKEN` / `SESSION_SECRET`，
本地调试可加 `DEV_BYPASS_UID=<任意id>`，然后访问 `http://localhost:8788/api/dev-login`
直接建立会话（该路由仅 localhost 可用，生产不配置此变量）。

首次建表无需手动执行：Worker 首次请求会自动 `CREATE TABLE IF NOT EXISTS`（`ensureSchema`）。
`schema.sql` 为同等结构的手动脚本。

## 部署

```bash
npm run deploy     # node scripts/deploy.mjs
```

> **注意**：`cf` CLI（v1.0.0-beta）的 `cf deploy` 目前会忽略 wrangler.jsonc 的 main 与绑定，
> 打出空 Worker（2026-10 实测）。部署脚本因此读取 cf CLI 保存的 OAuth 令牌转给 wrangler，
> 部署完整配置。若 cf CLI 修复后可改回 `cf deploy`。
>
> 密钥用 `wrangler secret bulk <json>` 上传（已配置：MINIMAX_API_KEY / HOTU_TOKEN / SESSION_SECRET）。

### 已知事项

- workers.dev 域名已停用（国内直连不畅），正式入口为 `learn.xmzf.space`。
- **热土登录回调的 http 前缀问题**：热土登录页会给 `port` 参数固定拼 `http://` 前缀，
  传完整 URL 会得到 `http://https://…`。本项目传**去掉协议头**的回调地址，
  并由 Worker 把 http 301 到 https（保留查询参数），两种拼接行为下均可用。
- Workers 免费计划单次请求 CPU 10ms：本应用以流式转发为主（IO 型），实测正常；
  若长答案偶发 CPU 超限，可升级 Workers Paid（30s CPU）。

## 目录结构

```
src/worker.js        # Worker：登录/会话/题库/上传/问答SSE/TTS 代理/幂等建表
public/index.html    # 产品官网（MD3）
public/app.html      # 主界面（题库 + 对话解析 + 语音）
public/js/render.js  # AI HTML 清洗、流式渲染、KaTeX
public/js/speech.js  # TTS 播放队列（分段合成/高亮/暂停停止）、语音识别
public/js/app.js     # 主界面逻辑（搜索/分类/问答流/追问/删除/主题）
schema.sql           # D1 表结构（与 ensureSchema 一致）
scripts/deploy.mjs   # 部署脚本（cf 令牌 → wrangler）
```

## 开源协议

[MIT](LICENSE) © 2026 XMZF-vAI
