// vAI LEARN 部署脚本
// 原理：cf CLI 的 deploy 目前是 beta，会忽略 wrangler.jsonc 里的绑定/main，
// 打出空 Worker；因此这里读取 cf CLI 已保存的 OAuth 令牌，喂给 wrangler 部署完整配置。
// 用法：node scripts/deploy.mjs
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const cfConfig = join(homedir(), 'AppData', 'Roaming', 'xdg.config', 'cloudflare', 'config', 'default.json');

function readToken() {
  return JSON.parse(readFileSync(cfConfig, 'utf8'));
}

// cf CLI 的 OAuth 令牌约 1 小时过期；临期或过期时先跑一次 cf 命令触发自动刷新
let cfg;
try {
  cfg = readToken();
  const exp = Date.parse(cfg.expiration_time || '');
  if (Number.isFinite(exp) && exp - Date.now() < 120_000) {
    console.log('cf 令牌临期，自动刷新…');
    spawnSync('cf', ['auth', 'whoami'], { stdio: 'ignore', shell: process.platform === 'win32' });
    cfg = readToken();
  }
} catch {
  console.error('读取 cf CLI 凭证失败，请先运行 cf auth login');
  process.exit(1);
}
const token = cfg.oauth_token;

const env = {
  ...process.env,
  CLOUDFLARE_API_TOKEN: token,
  CLOUDFLARE_ACCOUNT_ID: 'ff64042bc85bd28e892445e98e9f4633',
};
const isWin = process.platform === 'win32';
const npx = isWin ? 'npx.cmd' : 'npx';

const steps = [
  [npx, ['wrangler', 'deploy'], '部署 Worker（含 D1 绑定 / 变量 / 静态资源）'],
];
if (process.argv.includes('--with-secrets')) {
  steps.unshift([npx, ['wrangler', 'secret', 'bulk', '.dev.vars.json'], '上传密钥（需要先生成 .dev.vars.json）']);
}

for (const [cmd, args, desc] of steps) {
  console.log('开始：' + desc);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: isWin });
  if (r.status !== 0) { console.error('步骤失败：', desc); process.exit(r.status || 1); }
}
console.log('部署完成：https://learn.xmzf.space');
