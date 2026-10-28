// vAI LEARN — Cloudflare Worker 后端
// 职责：热土用户登录（OAuth 回调 + 会话）、D1 题库/对话存储、R2 图片存储、
//       MiniMax M3.1-Flash 流式解析（SSE 中继）、MiniMax TTS 语音代理。
// 零依赖，纯 Web 标准 API。

import { SEED_OWNER, SEED_TOPICS } from './demo-seed.js';

const enc = new TextEncoder();
const HOTU_UA = 'vai-learn/1.0';
const SESSION_COOKIE = 'vailearn_sess';
const SESSION_TTL_S = 30 * 86400;

// 评审演示环境（go.learn.xmzf.space）与生产环境（learn.xmzf.space）共用本文件。
// DEMO_MODE 只在演示部署上为 '1'；生产未设置该变量，下面所有演示分支都不生效，
// 生产行为与基线快照 prod-baseline-2026-10-27 完全一致。
const DEMO_QA_LIMIT = 30;    // 单个访客会话允许的解析次数
const DEMO_TTS_LIMIT = 300;  // 单个访客会话允许的语音合成次数

function isDemo(env) {
  return env.DEMO_MODE === '1' || env.DEMO_MODE === 'true';
}

// ---------- 基础工具 ----------

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function errJson(msg, status = 400) {
  return json({ error: msg }, status);
}

function randId(n = 16) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bufToB64url(buf) {
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToStr(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  return atob(str);
}

async function hmacSign(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return bufToB64url(new Uint8Array(sig));
}

function getCookie(request, name) {
  const m = (request.headers.get('Cookie') || '').match(
    new RegExp(`(?:^|;\\s*)${name}=([^;]+)`)
  );
  return m ? m[1] : null;
}

// D1 BLOB 归一化：生产 Workers 返回 ArrayBuffer，本地模拟驱动可能返回
// 数字数组或 "137,80,..." 文本，统一转为 Uint8Array
function blobToBytes(v) {
  if (v == null) return null;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (Array.isArray(v)) return new Uint8Array(v);
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^\d+(,\s*\d+)*$/.test(s)) return new Uint8Array(s.split(',').map(Number));
    const out = new Uint8Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = v.charCodeAt(i) & 0xff;
    return out;
  }
  return null;
}

function cookieHeader(name, value, maxAge, extra = '') {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}${extra}`;
}

// ---------- 会话 ----------

async function makeSessionCookie(env, uid) {
  const payload = bufToB64url(
    enc.encode(JSON.stringify({ uid, exp: Date.now() + SESSION_TTL_S * 1000 }))
  );
  const sig = await hmacSign(env.SESSION_SECRET, payload);
  return cookieHeader(SESSION_COOKIE, `${payload}.${sig}`, SESSION_TTL_S);
}

async function readSession(request, env) {
  const raw = getCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expect = await hmacSign(env.SESSION_SECRET, payload);
  if (expect.length !== sig.length || expect !== sig) return null;
  try {
    const data = JSON.parse(b64urlToStr(payload));
    if (!data.uid || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

async function requireUser(request, env) {
  const sess = await readSession(request, env);
  if (!sess) return { error: errJson('未登录', 401) };
  return { uid: sess.uid };
}

// ---------- 解题导师 Agent 系统提示词 ----------

const AGENT_PROMPT = `你是「vAI LEARN」的解题导师 Agent，帮助用户（以中小学生为主）真正理解并解决学习问题。你按以下流水线工作。

【内部推理流程】（不要把推理过程本身输出）
1. 读题：从用户文字或题目图片中提取完整题干、已知条件、求解目标。
2. 澄清判断：若图片模糊、题目残缺或目标不明——不要瞎猜，转入"澄清提问模式"。
3. 制定方案：判断考查的知识点、选择方法与切入角度。
4. 分步求解：逐步推理，每一步给出依据（定义/定理/公式）。
5. 可视化设计：判断是否需要图形（几何图/函数图像/示意图/统计图/流程图）以及怎么画。
6. 复查总结：检查计算与逻辑，提炼最终答案与易错点。
7. 主动提问：设计一个检验用户理解的追问。

【输出格式规范】必须严格遵守
输出的第一行是元信息（程序读取用，格式不要改）：
<!-- va-meta:{"title":"不超过20字的标题","category":"数学|物理|化学|生物|语文|英语|历史|地理|信息|其他","knowledge":["知识点1","知识点2"],"mastery":85} -->

knowledge：本道题真正考查的知识点，1—4 个，每个 4—10 个字，用教材里的规范说法（例如"勾股定理""二次函数最值""一元一次方程""相似比""欧姆定律"）。
mastery：本题的预计掌握难度，0—100 的整数。基础概念或直接套用给 80—95，需要分类讨论或多次变形给 55—80，综合性强给 35—55。

随后输出 HTML 片段（不是完整 HTML 文档），按此结构：

<section class="va-card va-read">题目理解：复述题目、已知条件、求解目标</section>
<section class="va-card va-plan">思路点拨：本题考查什么、从哪里切入</section>
<section class="va-card va-solve">分步解答：<ol class="va-steps"><li class="va-step"><h4>步骤名</h4><p>推理与计算</p></li></ol></section>
需要图形时：<section class="va-card va-fig"><svg viewBox="0 0 480 320" role="img">…</svg><details class="va-draw"><summary>怎么画这张图</summary><ol><li>…</li></ol></details></section>
<div class="va-ans">最终答案（含关键结果）</div>
<div class="va-warn">易错提醒（确实没有可省略）</div>
<div class="va-check">检查理解：一个具体的追问，引导用户思考或动手验证</div>

澄清提问模式（仅在题目信息不足时使用，此时不要解答）：
<div class="va-ask">你的澄清问题（一次最多 1~2 个，聚焦最关键的信息）</div>

【硬性约束】
- 只允许这些标签：section, div, ol, ul, li, h4, h5, p, span, strong, em, table, thead, tbody, tr, th, td, svg, details, summary, br, blockquote, code, pre, sub, sup, figure, figcaption 以及 SVG 子元素(path,circle,rect,line,polyline,polygon,ellipse,text,g,tspan,defs,marker)。
- 严禁：<script>、<style>、外链资源、任何 on* 事件属性、html/head/body 标签。
- 数学公式：行内用 \\( ... \\)，独立公式用 $$ ... $$。严禁用 \\[ ... \\] 或单美元 $ ... $ 作定界符；公式内不要换行。
- SVG 规范：viewBox="0 0 480 320"，width="100%"；线宽≥2；文字 font-size≥13；配色仅用 #4f6cf7(主) #e8663c(强调) #31a24c(正确) #f59f00(标注) #6b7280(坐标轴/辅助)；几何图标注顶点字母与关键点，函数图含坐标轴与刻度。
- 语音友好：正文是可以被朗读的通顺中文（公式、图形信息在文字中也要有口头描述）。
- 语言：简体中文，亲切、准确的老师口吻；基于主流教材知识体系，计算必须准确。`;

// ---------- 数据库幂等初始化（本地 dev 与线上首次请求时自动建表） ----------

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT, email TEXT, avatar TEXT,
      created_at INTEGER NOT NULL, last_login INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content_type TEXT,
      size INTEGER, data BLOB, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_images_user ON images(user_id)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL,
      snippet TEXT DEFAULT '', category TEXT DEFAULT '待分类',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_topics_user ON topics(user_id, updated_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, role TEXT NOT NULL,
      content TEXT NOT NULL, image_id TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_messages_topic ON messages(topic_id, created_at)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS demo_usage (
      uid TEXT PRIMARY KEY,
      n   INTEGER NOT NULL,
      day TEXT NOT NULL
    )`),
  ]);
  await migrateSchema(env);
  schemaReady = true;
}

// topics 表新增三列：knowledge（知识点 JSON）、mastery（掌握度）、read_only（只读标记）。
// 注意：CREATE TABLE IF NOT EXISTS 不会给已存在的表补列，必须显式 ALTER；
// 列已存在时 D1 会报错，这里吞掉即可。
async function migrateSchema(env) {
  const adds = [
    ['topics', 'knowledge', 'TEXT'],
    ['topics', 'mastery', 'INTEGER'],
    ['topics', 'read_only', 'INTEGER NOT NULL DEFAULT 0'],
    ['topics', 'image_path', 'TEXT'],
  ];
  for (const [table, col, type] of adds) {
    try {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run();
    } catch { /* 列已存在 */ }
  }
}

// 评审演示用种子题目：由固定虚拟属主 demo_seed 持有，访客只读。
// 幂等：已存在的种子题不重复写入；seedReady 避免同一 isolate 内重复查询。
let seedReady = false;
async function ensureSeedTopics(env) {
  if (seedReady) return;
  const now = Date.now();
  for (const t of SEED_TOPICS) {
    const exists = await env.DB.prepare('SELECT id FROM topics WHERE id = ?1').bind(t.id).first();
    if (exists) continue;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO topics(id,user_id,title,snippet,category,created_at,updated_at,knowledge,mastery,read_only,image_path)
         VALUES(?1,?2,?3,?4,?5,?6,?6,?7,?8,1,?9)`
      ).bind(t.id, SEED_OWNER, t.title, t.snippet, t.category, now,
            JSON.stringify(t.knowledge), t.mastery, t.imagePath || null),
      env.DB.prepare(
        `INSERT INTO messages(id,topic_id,role,content,image_id,created_at) VALUES(?1,?2,'user',?3,NULL,?4)`
      ).bind(randId(12), t.id, t.question, now),
      env.DB.prepare(
        `INSERT INTO messages(id,topic_id,role,content,image_id,created_at) VALUES(?1,?2,'assistant',?3,NULL,?4)`
      ).bind(randId(12), t.id, t.answer, now),
    ]);
  }
  seedReady = true;
}

// 演示环境配额：限制单个访客会话的模型调用次数，避免评审体验耗尽生产密钥额度。
async function demoAllow(env, uid, kind) {
  const limit = kind === 'tts' ? DEMO_TTS_LIMIT : DEMO_QA_LIMIT;
  const day = new Date().toISOString().slice(0, 10);
  const row = await env.DB.prepare('SELECT n FROM demo_usage WHERE uid = ?1').bind(uid).first();
  if (row && row.n >= limit) return false;
  await env.DB.prepare(
    `INSERT INTO demo_usage(uid,n,day) VALUES(?1,1,?2)
     ON CONFLICT(uid) DO UPDATE SET n = n + 1`
  ).bind(uid, day).run();
  return true;
}

// ---------- 路由 ----------

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (e) {
      return errJson('服务器内部错误：' + (e && e.message), 500);
    }
  },
};

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // 热土登录回调固定以 http:// 拼接，这里统一 301 到 https（保留路径与查询参数），
  // 否则 http 下的 Secure 会话 Cookie 会被浏览器丢弃导致登录死循环。
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol === 'http:' && !isLocal) {
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }

  if (!path.startsWith('/api/')) {
    if (path === '/app') {
      return Response.redirect(url.origin + '/app.html', 302);
    }
    return new Response('Not Found', { status: 404 });
  }

  try { await ensureSchema(env); } catch { /* 建表失败则交由具体查询报错 */ }

  const demo = isDemo(env);
  if (demo) {
    try { await ensureSeedTopics(env); } catch { /* 种子缺失不阻断主流程 */ }
  }

  // ---- 部署环境自描述（前端据此切换演示态 UI，无需登录）----
  if (path === '/api/config' && method === 'GET') {
    return json({
      demo,
      product: 'vAI LEARN',
      // 参赛作品的「AI 辅助创作」标识，仅演示部署下发，生产环境不下发
      aiDisclosure: demo ? '本作品由学生使用智谱 ZCode 辅助开发' : '',
      aiDisclosureShort: demo ? 'AI 辅助创作' : '',
      officialUrl: demo ? 'https://learn.xmzf.space' : '',
    });
  }

  // ---- 评审演示：免登录访客会话（仅演示部署可用）----
  // 每个访客一个独立 uid，互不可见，数据全部落在演示库，不触碰生产用户数据。
  if (path === '/api/demo-login' && method === 'GET') {
    if (!demo) return errJson('演示模式未启用', 403);
    const uid = 'demo' + randId(10);
    await env.DB.prepare(
      `INSERT INTO users(id,name,email,avatar,created_at,last_login) VALUES(?1,'访客','','',?2,?2)
       ON CONFLICT(id) DO UPDATE SET last_login=?2`
    ).bind(uid, Date.now()).run();
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/app.html',
        'Set-Cookie': await makeSessionCookie(env, uid),
      },
    });
  }

  // ---- 会话 ----
  if (path === '/api/session' && method === 'GET') {
    const u = await requireUser(request, env);
    if (u.error) return u.error;
    const row = await env.DB.prepare('SELECT id, name, email, avatar FROM users WHERE id = ?1')
      .bind(u.uid).first();
    return json({ user: row || { id: u.uid, name: '同学' } });
  }

  if (path === '/api/login' && method === 'GET') {
    const r = await fetch(`${env.HOTU_API}/login-token?token=${encodeURIComponent(env.HOTU_TOKEN)}`, {
      headers: { 'User-Agent': HOTU_UA },
    });
    const data = await r.json().catch(() => null);
    const loginKey = data && data.data && data.data.login_key;
    if (!loginKey) return errJson('获取热土登录 Key 失败', 502);
    const state = randId(16);
    // 热土登录页会给 port 无条件拼上 http:// 前缀（完整 URL 会变成 http://https://…），
    // 因此这里传去掉协议头的回调地址；Cloudflare 会把 http 自动 301 到 https（保留查询参数）。
    const cb = encodeURIComponent(`${url.origin}/api/auth/callback`.replace(/^https?:\/\//, ''));
    const loginUrl =
      `${env.HOTU_LOGIN}/?port=${cb}&type=loginkey&v=${encodeURIComponent(loginKey)}` +
      `&state=${state}&env=web&TE=true`;
    return new Response(null, {
      status: 302,
      headers: {
        Location: loginUrl,
        'Set-Cookie': cookieHeader('vailearn_oauth', state, 600, '; Path=/api/auth/callback'),
      },
    });
  }

  // 热土回调：不做严格匹配（热土侧可能带尾斜杠、用 POST 表单回调），
  // 任何方法都接受；所有失败分支一律重定向回官网提示，绝不向浏览器返回 JSON
  if (/^\/api\/auth\/callback\/?$/i.test(path)) {
    return authCallback(request, env, url, method);
  }

  if (path === '/api/logout' && method === 'POST') {
    return new Response(null, {
      status: 204,
      headers: {
        'Set-Cookie': cookieHeader(SESSION_COOKIE, '', 0),
      },
    });
  }

  // 本地开发直通（仅当 .dev.vars 显式配置 DEV_BYPASS_UID 且访问的是 localhost 时生效）
  if (path === '/api/dev-login' && method === 'GET') {
    if (!env.DEV_BYPASS_UID || !/^localhost|127\.0\.0\.1$/.test(url.hostname)) {
      return errJson('不可用', 403);
    }
    await env.DB.prepare(
      `INSERT INTO users(id,name,email,avatar,created_at,last_login) VALUES(?1,?2,'','',?3,?3)
       ON CONFLICT(id) DO UPDATE SET last_login=?3`
    ).bind(env.DEV_BYPASS_UID, '本地开发者', Date.now()).run();
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/app.html',
        'Set-Cookie': await makeSessionCookie(env, env.DEV_BYPASS_UID),
      },
    });
  }

  // ---- 题库 ----
  if (path === '/api/topics' && method === 'GET') {
    const u = await requireUser(request, env);
    if (u.error) return u.error;
    const q = (url.searchParams.get('query') || '').trim();
    const cat = url.searchParams.get('category') || '';
    const COLS = `t.id, t.title, t.snippet, t.category, t.updated_at,
        t.knowledge, t.mastery, t.read_only, t.image_path,
        (SELECT m.image_id FROM messages m WHERE m.topic_id = t.id AND m.image_id IS NOT NULL LIMIT 1) AS image_id`;
    let sql = `SELECT ${COLS} FROM topics t WHERE t.user_id = ?1`;
    const binds = [u.uid];
    let qIdx = 0, catIdx = 0;
    if (q) {
      qIdx = binds.push(`%${q}%`);
      sql += ` AND (t.title LIKE ?${qIdx} OR t.snippet LIKE ?${qIdx})`;
    }
    if (cat && cat !== '全部') {
      catIdx = binds.push(cat);
      sql += ` AND t.category = ?${catIdx}`;
    }
    if (demo) {
      // 演示环境：并入只读种子题，访客一进来就看到完整题库而不是空列表
      const seedIdx = binds.push(SEED_OWNER);
      let seedSql = `SELECT ${COLS} FROM topics t WHERE t.user_id = ?${seedIdx}`;
      if (qIdx) seedSql += ` AND (t.title LIKE ?${qIdx} OR t.snippet LIKE ?${qIdx})`;
      if (catIdx) seedSql += ` AND t.category = ?${catIdx}`;
      const union = `SELECT * FROM (${sql} UNION ALL ${seedSql}) ORDER BY updated_at DESC LIMIT 200`;
      const { results } = await env.DB.prepare(union).bind(...binds).all();
      return json({ topics: results || [] });
    }
    sql += ` ORDER BY t.updated_at DESC LIMIT 200`;
    const { results } = await env.DB.prepare(sql).bind(...binds).all();
    return json({ topics: results || [] });
  }

  let m;
  if ((m = path.match(/^\/api\/topics\/([a-f0-9]+)$/))) {
    const id = m[1];
    if (method === 'GET') {
      const u = await requireUser(request, env);
      if (u.error) return u.error;
      let topic = await env.DB.prepare(
        'SELECT * FROM topics WHERE id = ?1 AND user_id = ?2'
      ).bind(id, u.uid).first();
      if (!topic && demo) {
        // 演示环境允许读取只读种子题
        topic = await env.DB.prepare(
          'SELECT * FROM topics WHERE id = ?1 AND user_id = ?2'
        ).bind(id, SEED_OWNER).first();
      }
      if (!topic) return errJson('题目不存在', 404);
      const { results } = await env.DB.prepare(
        'SELECT id, role, content, image_id, created_at FROM messages WHERE topic_id = ?1 ORDER BY created_at ASC, rowid ASC'
      ).bind(id).all();
      topic.messages = results || [];
      return json({ topic });
    }
    if (method === 'DELETE') {
      const u = await requireUser(request, env);
      if (u.error) return u.error;
      const topic = await env.DB.prepare(
        'SELECT id, read_only FROM topics WHERE id = ?1 AND user_id = ?2'
      ).bind(id, u.uid).first();
      if (!topic) return errJson('题目不存在', 404);
      if (topic.read_only) return errJson('示例题目为只读，不能删除', 403);
      const { results } = await env.DB.prepare(
        'SELECT image_id FROM messages WHERE topic_id = ?1 AND image_id IS NOT NULL'
      ).bind(id).all();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM messages WHERE topic_id = ?1').bind(id),
        env.DB.prepare('DELETE FROM topics WHERE id = ?1').bind(id),
      ]);
      if (results && results.length) {
        await env.DB.prepare(
          `DELETE FROM images WHERE id IN (${results.map(() => '?').join(',')})`
        ).bind(...results.map((r) => r.image_id)).run();
      }
      return json({ ok: true });
    }
  }

  // ---- 图片 ----
  if (path === '/api/upload' && method === 'POST') {
    const u = await requireUser(request, env);
    if (u.error) return u.error;
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return errJson('缺少文件');
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      return errJson('仅支持 JPG / PNG / WebP 图片', 415);
    }
    const buf = await file.arrayBuffer();
    if (buf.byteLength > 1500 * 1024) return errJson('图片过大（>1.5MB），请重新拍摄或选择更小的图片', 413);
    const id = randId(12);
    await env.DB.prepare(
      'INSERT INTO images(id, user_id, content_type, size, data, created_at) VALUES(?1,?2,?3,?4,?5,?6)'
    ).bind(id, u.uid, file.type, buf.byteLength, buf, Date.now()).run();
    return json({ imageId: id, url: `/api/image/${id}` });
  }

  if ((m = path.match(/^\/api\/image\/([a-f0-9]+)$/)) && method === 'GET') {
    const u = await requireUser(request, env);
    if (u.error) return u.error;
    let img = await env.DB.prepare(
      'SELECT content_type, data FROM images WHERE id = ?1 AND user_id = ?2'
    ).bind(m[1], u.uid).first();
    if (!img && demo) {
      // 演示环境允许读取种子题配图
      img = await env.DB.prepare(
        'SELECT content_type, data FROM images WHERE id = ?1 AND user_id = ?2'
      ).bind(m[1], SEED_OWNER).first();
    }
    const bytes = img && blobToBytes(img.data);
    if (!img || !bytes) return errJson('图片不存在', 404);
    return new Response(bytes, {
      headers: {
        'Content-Type': img.content_type || 'image/jpeg',
        'Cache-Control': 'private, max-age=86400, immutable',
      },
    });
  }

  // ---- 问答（SSE 流式）----
  if (path === '/api/qa' && method === 'POST') {
    return qa(request, env, ctx);
  }

  // ---- TTS ----
  if (path === '/api/tts' && method === 'POST') {
    return tts(request, env);
  }

  if (path === '/api/health') return json({ ok: true });

  // 记录未匹配路径便于排查；认证相关路径一律回官网，不返回 JSON
  console.log(`[unmatched] ${method} ${path}`);
  if (/^\/api\/auth/i.test(path)) {
    return Response.redirect(url.origin + '/?login=state', 302);
  }
  return errJson('接口不存在', 404);
}

// ---------- 热土登录回调 ----------

async function authCallback(request, env, url, method = 'GET') {
  const redirectErr = (code) =>
    new Response(null, { status: 302, headers: { Location: `/?login=${code}` } });

  // POST 回调时参数可能在表单体里，与查询参数合并取用
  let form = null;
  if (method !== 'GET') {
    try {
      const ct = request.headers.get('Content-Type') || '';
      if (ct.includes('application/x-www-form-urlencoded')) {
        form = new URLSearchParams(await request.text());
      }
    } catch { /* 无 body 则忽略 */ }
  }
  const param = (k) => url.searchParams.get(k) ?? (form ? form.get(k) : null);

  const v = param('v');
  const state = param('state');
  if (!v || param('type') === 'error') return redirectErr('denied');
  // state 仅做提示性校验：浏览器隐私设置可能丢弃 oauth Cookie，
  // 真正的鉴权依赖热土一次性授权码（3 分钟过期、一次性使用）换取 Token
  void state;

  const post = (path, body) =>
    fetch(`${env.HOTU_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': HOTU_UA },
      body: JSON.stringify(body),
    });

  // TE=true：回调携带一次性授权码，服务端换取 access_token
  const ex = await post('/exchange', { code: v }).then((r) => r.json()).catch(() => null);
  const token = ex && ex.data && ex.data.token;
  if (!token) return redirectErr('exchange');

  const gu = await post('/get-user-by-token', { token }).then((r) => r.json()).catch(() => null);
  const d = (gu && gu.data) || {};
  const uinfo = d.user || d;
  const uid = String(uinfo.uuid ?? uinfo.id ?? d.uuid ?? '');
  if (!uid) return redirectErr('user');
  const name = uinfo.username ?? uinfo.name ?? uinfo.nickname ?? d.username ?? '同学';
  const email = uinfo.email ?? d.email ?? '';
  const avatar = uinfo.avatar ?? uinfo.avatar_url ?? uinfo.head ?? '';

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO users(id,name,email,avatar,created_at,last_login) VALUES(?1,?2,?3,?4,?5,?5)
     ON CONFLICT(id) DO UPDATE SET name=?2, email=?3, avatar=?4, last_login=?5`
  ).bind(uid, name, email, avatar, now).run();

  return new Response(null, {
    status: 302,
    headers: {
      Location: '/app.html',
      'Set-Cookie': await makeSessionCookie(env, uid),
    },
  });
}

// ---------- 问答核心：MiniMax 流式中继 ----------

async function qa(request, env, ctx) {
  const u = await requireUser(request, env);
  if (u.error) return u.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return errJson('请求体不是合法 JSON');
  }
  const question = String(body.question || '').trim();
  const imageId = body.imageId || null;
  let topicId = body.topicId || null;

  if (!question && !imageId) return errJson('请输入问题或上传题目图片');
  if (question.length > 4000) return errJson('问题过长');

  // 演示配额放在参数校验之后：无效请求不消耗评审体验次数
  if (isDemo(env)) {
    const allowed = await demoAllow(env, u.uid, 'qa');
    if (!allowed) {
      return errJson(`演示环境的体验次数已用完（每位访客限 ${DEMO_QA_LIMIT} 次解析）。作品完整功能请观看随作品提交的演示视频。`, 429);
    }
  }

  let isNewTopic = false;
  if (topicId) {
    const t = await env.DB.prepare(
      'SELECT id FROM topics WHERE id = ?1 AND user_id = ?2'
    ).bind(topicId, u.uid).first();
    if (!t) return errJson('题目不存在', 404);
    await env.DB.prepare('UPDATE topics SET updated_at = ?2 WHERE id = ?1')
      .bind(topicId, Date.now()).run();
  } else {
    topicId = randId(12);
    isNewTopic = true;
    await env.DB.prepare(
      'INSERT INTO topics(id, user_id, title, snippet, category, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6)'
    ).bind(
      topicId, u.uid,
      question ? question.slice(0, 40) : '图片题目',
      question.slice(0, 120),
      '待分类', Date.now()
    ).run();
  }

  const userMsgId = randId(12);
  await env.DB.prepare(
    'INSERT INTO messages(id, topic_id, role, content, image_id, created_at) VALUES(?1,?2,?3,?4,?5,?6)'
  ).bind(userMsgId, topicId, 'user', question, imageId, Date.now()).run();

  // 组装上下文：系统提示 + 最近历史 + 本轮问题（附图走视觉通道）
  const { results: history } = await env.DB.prepare(
    'SELECT role, content FROM messages WHERE topic_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 10'
  ).bind(topicId).all();
  const hist = (history || []).slice().reverse().map((m) => ({
    role: m.role,
    content: [{ type: 'text', text: m.content || '(图片题目)' }],
  }));

  const curContent = [];
  if (question) curContent.push({ type: 'text', text: question });
  if (imageId) {
    const img = await env.DB.prepare(
      'SELECT content_type, data FROM images WHERE id = ?1 AND user_id = ?2'
    ).bind(imageId, u.uid).first();
    const bytes = img && blobToBytes(img.data);
    if (img && bytes) {
      let b64 = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        b64 += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      curContent.push({
        type: 'image_url',
        image_url: { url: `data:${img.content_type};base64,${btoa(b64)}` },
      });
    }
  }
  if (curContent.length === 1 && curContent[0].type === 'text') {
    hist.push({ role: 'user', content: curContent[0].text });
  } else {
    hist.push({ role: 'user', content: curContent });
  }

  const payload = {
    model: env.MINIMAX_MODEL,
    messages: [{ role: 'system', content: AGENT_PROMPT }, ...hist],
    stream: true,
    max_tokens: 32768,
    temperature: 0.3,
    // 思考档位：实测 MiniMax 支持 reasoning_effort，low 可显著降低思考 token 消耗
    ...(env.REASONING_EFFORT ? { reasoning_effort: env.REASONING_EFFORT } : {}),
  };

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const send = async (event, obj) => {
    await writer.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`));
  };
  const sendSafe = (event, obj) => send(event, obj).catch(() => {});

  const callUpstream = () =>
    fetch(`${env.MINIMAX_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.MINIMAX_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

  ctx.waitUntil((async () => {
    await sendSafe('start', { topicId, userMessageId: userMsgId, isNewTopic });

    let full = '';
    let finishReason = '';
    // 难题可能让模型把 token 预算耗在思考上导致正文为空（finish_reason=length），
    // 或上游中途断流：正文为空时自动再试一轮
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (request.signal.aborted) break;
      let upstream;
      try {
        upstream = await callUpstream();
        if (!upstream.ok || !upstream.body) {
          if (upstream.body) upstream.body.cancel().catch(() => {});
          continue;
        }
      } catch { continue; }
      let phase = '';
      try {
        const reader = upstream.body.getReader();
        const td = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += td.decode(value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') continue;
            let delta, reasoning, content, finish;
            try {
              const j = JSON.parse(dataStr);
              const c0 = j.choices && j.choices[0];
              delta = c0 && c0.delta;
              reasoning = delta && delta.reasoning_content;
              content = delta && delta.content;
              finish = c0 && c0.finish_reason;
            } catch { /* 忽略不完整行 */ }
            if (finish) finishReason = finish;
            if (reasoning && phase !== 'thinking') {
              phase = 'thinking';
              await sendSafe('phase', { p: 'thinking' });
            }
            if (content) {
              if (phase !== 'answering') {
                phase = 'answering';
                await sendSafe('phase', { p: 'answering' });
              }
              full += content;
              await sendSafe('delta', { t: content });
            }
          }
        }
      } catch { /* 客户端中断或上游断流：保留已生成部分 */ }
      if (full.trim() || request.signal.aborted) break;
      if (attempt === 1) await sendSafe('phase', { p: 'retrying' });
    }

    // 结束：解析元信息、落库（保证跨设备同步）
    let meta = null;
    const mm = full.match(/<!--\s*va-meta:([\s\S]*?)-->/);
    if (mm) { try { meta = JSON.parse(mm[1]); } catch {} }
    const cleaned = full.replace(/<!--\s*va-meta:[\s\S]*?-->\s*/g, '').trim();
    let saved = false;
    try {
      if (cleaned) {
        await env.DB.prepare(
          'INSERT INTO messages(id, topic_id, role, content, image_id, created_at) VALUES(?1,?2,?3,?4,NULL,?5)'
        ).bind(randId(12), topicId, 'assistant', cleaned, Date.now()).run();
        await env.DB.prepare(
          `UPDATE topics SET updated_at = ?2,
             title = COALESCE(?3, title), category = COALESCE(?4, category),
             knowledge = COALESCE(?5, knowledge), mastery = COALESCE(?6, mastery) WHERE id = ?1`
        ).bind(
          topicId, Date.now(),
          meta && meta.title ? String(meta.title).slice(0, 60) : null,
          meta && meta.category ? String(meta.category).slice(0, 10) : null,
          meta && Array.isArray(meta.knowledge)
            ? JSON.stringify(meta.knowledge.slice(0, 6).map((s) => String(s).slice(0, 20)))
            : null,
          meta && Number.isFinite(Number(meta.mastery))
            ? Math.max(0, Math.min(100, Math.round(Number(meta.mastery))))
            : null
        ).run();
        saved = true;
      }
      // 正文为空也不再删除题目：用户的提问必须保留，可在对话里重新发送重试
    } catch { /* 落库失败不影响返回 */ }
    try {
      if (!saved) {
        await send('error', {
          error: finishReason === 'length'
            ? '这道题太烧脑，AI 的思考超出了长度预算，没有产出答案。题目已保存，请再点一次发送重试。'
            : 'AI 本次没有产出内容（可能是服务波动）。题目已保存，请再点一次发送重试。',
        });
      }
      await send('done', {
        topicId,
        title: meta && meta.title, category: meta && meta.category, saved,
      });
    } catch { /* writer 已关闭 */ }
    try { await writer.close(); } catch {}
  })());

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  });
}

// ---------- MiniMax TTS 代理 ----------

const HEX_MAP = {};
for (let i = 0; i < 256; i++) HEX_MAP[i.toString(16).padStart(2, '0')] = i;

// 音色白名单（均已在 MiniMax CN 实测可用）
const TTS_VOICES = new Set([
  'male-qn-qingse', 'male-qn-jingying', 'male-qn-badao',
  'female-shaonv', 'female-yujie', 'female-chengshu', 'female-tianmei',
  'presenter_male', 'presenter_female',
]);

async function tts(request, env) {
  const u = await requireUser(request, env);
  if (u.error) return u.error;

  if (isDemo(env)) {
    const allowed = await demoAllow(env, u.uid, 'tts');
    if (!allowed) return errJson('演示环境的语音体验次数已用完。', 429);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return errJson('请求体不是合法 JSON');
  }
  const text = String(body.text || '').trim().slice(0, 2000);
  if (!text) return errJson('缺少文本');
  const voice = TTS_VOICES.has(body.voice) ? body.voice : env.TTS_VOICE;
  let speed = Number(body.speed);
  if (!Number.isFinite(speed)) speed = 1;
  speed = Math.min(2, Math.max(0.5, speed));

  const r = await fetch(`${env.MINIMAX_BASE}/v1/t2a_v2`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.MINIMAX_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.TTS_MODEL,
      text,
      stream: false,
      voice_setting: { voice_id: voice, speed },
      audio_setting: { format: 'mp3', sample_rate: 24000 },
    }),
  });
  const j = await r.json().catch(() => null);
  const hex = j && j.data && j.data.audio;
  if (!hex) {
    const msg = (j && j.base_resp && j.base_resp.status_msg) || 'TTS 合成失败';
    return errJson(msg, 502);
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = HEX_MAP[hex.substr(i * 2, 2)] || 0;
  return new Response(bytes, {
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'private, max-age=86400',
    },
  });
}
