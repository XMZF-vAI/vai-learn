// 官网脚本：主题切换 + 会话感知 CTA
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

  // 已登录则把 CTA 换成"进入主界面"
  fetch('/api/session').then(function (r) {
    if (!r.ok) throw new Error('guest');
    return r.json();
  }).then(function (data) {
    if (!data || !data.user) return;
    var name = data.user.name || '同学';
    [['#ctaLogin', '进入学习 · ' + name], ['#ctaHero', '进入主界面']].forEach(function (pair) {
      var el = document.querySelector(pair[0]);
      if (el) {
        el.textContent = '';
        el.appendChild(document.createTextNode(pair[1]));
        el.setAttribute('href', '/app.html');
      }
    });
  }).catch(function () { /* 未登录，保持原样 */ });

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
