// 官网脚本：主题切换 + 会话感知 CTA + 评审演示模式
(function () {
  'use strict';

  function applyTheme(mode) {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    var icon = document.getElementById('themeIcon');
    if (icon) {
      icon.querySelector('use').setAttribute('href', mode === 'dark' ? '#i-sun' : '#i-moon');
    }
  }

  var saved = null;
  try { saved = localStorage.getItem('vailearn-theme'); } catch (e) {}
  if (!saved) {
    saved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  applyTheme(saved);

  var toggle = document.getElementById('themeToggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
      try { localStorage.setItem('vailearn-theme', next); } catch (e) {}
      applyTheme(next);
    });
  }

  function setCta(selector, label, href) {
    var el = document.querySelector(selector);
    if (!el) return;
    el.textContent = label;
    el.setAttribute('href', href);
  }

  // 生产：已登录则把 CTA 换成"进入主界面"
  function applySessionCta() {
    return fetch('/api/session').then(function (r) {
      if (!r.ok) throw new Error('guest');
      return r.json();
    }).then(function (data) {
      if (!data || !data.user) return;
      var name = data.user.name || '同学';
      setCta('#ctaLogin', '进入学习 · ' + name, '/app.html');
      setCta('#ctaHero', '进入主界面', '/app.html');
    }).catch(function () { /* 未登录，保持原样 */ });
  }

  // ---- 评审演示模式（仅 go.learn.xmzf.space 部署下发）----
  // 生产环境 /api/config 返回 demo:false，以下演示分支全部不触发，
  // 落地页行为与基线快照 prod-baseline-2026-10-27 保持一致。
  fetch('/api/config').then(function (r) {
    if (!r.ok) throw new Error('no-config');
    return r.json();
  }).then(function (cfg) {
    if (!cfg || !cfg.demo) {
      // 生产：已登录则把 CTA 换成"进入主界面"
      return applySessionCta();
    }

    // 演示：免登录直达，评委无需注册即可体验
    setCta('#ctaLogin', '免登录体验', '/api/demo-login');
    setCta('#ctaHero', '立即体验（免登录）', '/api/demo-login');

    // 参赛作品要求的「AI 辅助创作」显著标识
    if (cfg.aiDisclosure) {
      var bar = document.getElementById('aiDisclosure');
      if (bar) {
        bar.textContent = cfg.aiDisclosure;
        bar.hidden = false;
      }
    }

    // 演示环境说明：让评委知道这是隔离的评审环境
    var note = document.getElementById('demoNote');
    if (note) {
      note.textContent = '';
      var b = document.createElement('b');
      b.textContent = '评审演示环境：';
      note.appendChild(b);
      note.appendChild(document.createTextNode('无需登录即可体验，数据与正式版完全隔离。'));
      if (cfg.officialUrl) {
        note.appendChild(document.createTextNode('正式版：'));
        var a = document.createElement('a');
        a.href = cfg.officialUrl;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = cfg.officialUrl;
        note.appendChild(a);
      }
      note.hidden = false;
    }

    // 演示模式下"热土账号统一登录"的说法不准确，改为说明免登录
    var howSub = document.getElementById('howSub');
    if (howSub) howSub.textContent = '免登录即可开始，也可用热土账号跨设备同步';
  }).catch(function () {
    // 配置接口不可用（旧版本 Worker / 网络异常）：降级为生产逻辑，
    // 仍然做会话感知的 CTA，避免"已登录却不显示进入主界面"。
    applySessionCta();
  });

  // 登录失败回跳提示
  var errMap = {
    denied: '你取消了热土登录授权',
    state: '登录校验失败，请重试',
    exchange: '授权码交换失败，请重试',
    user: '获取用户信息失败，请重试'
  };
  var m = location.search.match(/[?&]login=([a-z_]+)/);
  if (m && errMap[m[1]]) {
    var tip = document.createElement('div');
    tip.className = 'md-snackbar';
    tip.textContent = errMap[m[1]];
    document.body.appendChild(tip);
    requestAnimationFrame(function () { tip.classList.add('show'); });
    setTimeout(function () { tip.classList.remove('show'); }, 4000);
  }
})();
