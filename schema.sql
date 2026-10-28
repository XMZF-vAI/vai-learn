-- vAI LEARN D1 schema
-- 所有业务数据以热土用户 uuid 为主键关联，实现跨设备同步：
-- 任何设备登录同一热土账号，即可读取同样的题库与解析记录。

CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,      -- 热土用户 uuid
  name       TEXT,
  email      TEXT,
  avatar     TEXT,
  created_at INTEGER NOT NULL,
  last_login INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  content_type TEXT,
  size         INTEGER,
  data         BLOB,                -- 图片二进制（客户端已压缩，D1 单行 2MB 上限内）
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_images_user ON images(user_id);

CREATE TABLE IF NOT EXISTS topics (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  snippet    TEXT DEFAULT '',
  category   TEXT DEFAULT '待分类',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_topics_user ON topics(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  topic_id   TEXT NOT NULL,
  role       TEXT NOT NULL,         -- user | assistant
  content    TEXT NOT NULL,         -- assistant 为规范 HTML 片段
  image_id   TEXT,                  -- 关联 images.id（用户上传的题目照片）
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_topic ON messages(topic_id, created_at);

-- 参赛演示环境新增（v1.1，运行时由 ensureSchema/migrateSchema 幂等执行）：
-- topics 表扩展列（演示与生产均可空，向后兼容）：
--   knowledge  TEXT     知识点 JSON 数组（AI 解析归档产出）
--   mastery    INTEGER  预计掌握度 0-100
--   read_only  INTEGER NOT NULL DEFAULT 0  1=示例题（只读，演示环境）
CREATE TABLE IF NOT EXISTS demo_usage (
  uid TEXT PRIMARY KEY,
  n   INTEGER NOT NULL,
  day TEXT NOT NULL
);
