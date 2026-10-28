# 参赛演示环境（go.learn.xmzf.space）

> 本分支 `contest/demo-env` 用于 2026 年「粤创杯」中小学生 AI 应用创作与科学素养（信息学）展示大赛
> **AIGC 内容创作 · AI 交互应用创作**赛项的参赛作品。
> 作品本体是已上线的真实产品 **vAI LEARN**，本分支只做一件事：**在不触碰生产环境与真实用户的前提下，
> 为评审提供一个免登录、可完整体验的隔离演示环境**。

---

## 一、隔离设计（最重要的一节）

参赛作品**不指向生产站**。生产 `learn.xmzf.space` 与演示 `go.learn.xmzf.space` 是两套完全独立的部署：

| | 生产 | 评审演示 |
|---|---|---|
| 域名 | `learn.xmzf.space` | `go.learn.xmzf.space` |
| Worker 名 | `vai-learn` | `vai-learn-demo` |
| D1 库 | `vai-learn-db`（真实用户数据） | `vai-learn-demo-db`（新建，全新） |
| 配置文件 | `wrangler.jsonc` | `wrangler.demo.jsonc` |
| `DEMO_MODE` | **未设置** | `"1"` |
| 部署命令 | `npm run deploy` | `npm run deploy:demo` |

`DEMO_MODE` 是总开关。**生产配置里没有它，所有演示分支代码在生产环境一行都不会执行。**

演示环境相对生产额外开启的行为：

1. **免登录访客会话**：`/api/demo-login` 为每位访客签发独立的 `demo<random>` uid。
   - 访客之间数据互不可见（已实测：访客 A 上传的题目图片，访客 B 读取返回 404）
   - 全部写入演示库，生产库不受任何影响
2. **只读示例题**：5 道预置示例题由虚拟属主 `demo_seed` 持有，访客可读不可改不可删。
   评委打开就是完整题库，不会看到空列表。
3. **调用配额**：每位访客会话限 30 次解析、300 次语音合成，防止演示额度被刷穿。
4. **「AI 辅助创作」标识**：页面顶部显示「本作品由学生使用智谱 ZCode 辅助开发」，
   符合大赛"作品显著位置须标注 AI 辅助创作标识"的要求。生产环境不下发此标识。

生产行为回归验证（本地对照跑过两套配置）：

| 接口 | 生产配置 | 演示配置 |
|---|---|---|
| `GET /api/config` | `demo:false`，`aiDisclosure:""` | `demo:true`，返回 ZCode 标识 |
| `GET /api/demo-login` | `403 演示模式未启用` | `302` → `/app.html` + 会话 cookie |
| `GET /api/topics`（未登录） | `401 未登录` | `401 未登录` |

---

## 二、部署

```bash
# 首次：上传密钥到演示 Worker（复用 .dev.vars 的三个密钥）
node -e "const fs=require('fs');const v=fs.readFileSync('.dev.vars','utf8');
const o={};v.split('\n').filter(Boolean).forEach(l=>{const i=l.indexOf('=');o[l.slice(0,i)]=l.slice(i+1)});
fs.writeFileSync('.dev.vars.json',JSON.stringify(o))"
node scripts/deploy-demo.mjs --with-secrets

# 之后每次更新
node scripts/deploy-demo.mjs
```

`scripts/deploy-demo.mjs` 的原理与生产脚本一致：`cf` CLI 的 deploy 会忽略绑定，
所以脚本读取 cf CLI 已保存的 OAuth 令牌转交 wrangler，并用 `-c wrangler.demo.jsonc` 指向演示配置。

自定义域名 `go.learn.xmzf.space` 由 wrangler 的 `custom_domain` 路由自动创建 DNS 记录。

---

## 三、给评审的入口

- 落地页 `https://go.learn.xmzf.space` → 点「立即体验（免登录）」直接进入，**无需注册账号**
- 主界面 `https://go.learn.xmzf.space/app` → 题库 + 知识点掌握图谱
- 评委可以：拍照识题、输入提问、看分步解析与内联 SVG 图形、听 TTS 朗读、语音提问、追问

> 正式版 `https://learn.xmzf.space` 仍是真实产品入口，演示环境页面上有说明链接。

---

## 四、给评委的"作品说明"材料清单

大赛要求提交：**作品浏览二维码及链接**、**封面图 1 张（JPG/PNG）**、**使用说明**、**demo 视频**、
**创作说明 PDF**（作品概述 / 创意亮点 / AI 工具使用说明 / 功能描述 / 应用场景 / 开发计划）。

- 二维码指向 `https://go.learn.xmzf.space`
- 封面图、demo 视频片头都要有「AI 辅助创作」标识
- 创作说明里要写清**人机协作比例**：哪些是你做的、哪些是 AI 辅助的
- **隐私说明**（可选但建议加）：题目图片仅本人可见、按属主鉴权读取、不用于模型训练

---

## 五、本地验证

```bash
# 演示配置本地跑（注意：wrangler dev 会用配置里的自定义域名构造 request.url，
# 触发 http→https 跳转。本地测试请先复制一份去掉 routes 的配置）
npx wrangler dev -c wrangler.demo.jsonc --port 8788 --local --local-protocol https
```

已实测通过的用例：

- 免登录进入、访客会话签发
- 5 道示例题可见（知识点 / 掌握度 / 配图齐全，只读）
- 示例题删除被拒
- 访客上传图片仅属主可见，另一访客 404
- 访客之间题库完全隔离
- 生产配置行为零变化

**未验证**（MiniMax 额度耗尽，待恢复后补测）：真实模型的解析链路与 TTS 合成链路。

---

## 六、目录说明

```
src/demo-seed.js              评审演示的 5 道示例题（题目、解析 HTML、SVG、知识点、掌握度）
src/worker.js                 Worker（含 DEMO_MODE 隔离层）
public/seed/                  示例题配图（静态资源）
seed/                         配图源码（scripts/make-seed-images.py 生成）
scripts/make-seed-images.py   生成课本样式题目图片（PyMuPDF）
scripts/deploy-demo.mjs       演示环境部署脚本
wrangler.demo.jsonc           演示环境配置（独立 D1 + DEMO_MODE=1）
```

分支约定：

- `main` —— 生产代码，部署 `learn.xmzf.space`
- `contest/demo-env` —— 本分支，参赛用；生产分支不含 `DEMO_MODE`
- 基线标签 `prod-baseline-2026-10-27` —— 参赛改动前的生产冻结点
