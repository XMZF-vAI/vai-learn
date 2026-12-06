// vAI LEARN · 主界面逻辑
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var R = window.VAIRender;
  var S = window.VAISpeech;

  // ---------- 状态 ----------
  var state = {
    user: null,
    demo: false,        // 评审演示部署（go.learn.xmzf.space）
    query: '',
    category: '全部',
    topics: [],
    topic: null,          // 当前打开的题目
    lastReadTopicId: null, // 最近一次朗读的题目（去重用）
    lastReadAt: 0,
    streaming: false,
    aborter: null,
    attach: null,         // 追问输入框附带的图片 {id, url}
    qaAttach: null,       // 新题目对话框的图片
    autoRead: true,       // AI 回答完成后自动朗读全文
    sttComposer: null,    // 追问框语音识别会话
    sttDialog: null       // 对话框语音识别会话
  };
  var CATEGORIES = ['全部', '待分类', '数学', '物理', '化学', '生物', '语文', '英语', '历史', '地理', '信息', '其他'];

  var tts = new S.TTSPlayer();
  var snackbarTimer = null;

  // 任一用户手势即解锁音频（自动朗读的前提）；提交/发送时再补一次
  document.addEventListener('pointerdown', function onFirstPointer() {
    tts.unlock();
    document.removeEventListener('pointerdown', onFirstPointer);
  });

  // ---------- 语音解锁引导 ----------
  // 浏览器的自动播放策略要求先有用户交互才允许播声音。
  // 没有可见提示时，评审只会看到一片安静，以为语音功能坏了。
  var soundGuideDismissed = false;
  try { soundGuideDismissed = sessionStorage.getItem('vailearn-sound-guide') === 'off'; } catch (e) {}

  function showSoundGuide() {
    var g = $('soundGuide');
    if (!g) return;
    if (tts.isUnlocked() || soundGuideDismissed) { g.hidden = true; return; }
    g.hidden = false;
  }
  function hideSoundGuide() {
    var g = $('soundGuide');
    if (g) g.hidden = true;
  }

  // 朗读当前打开的题目：取最后一条 AI 解析
  function lastAiContent() {
    var bodies = document.querySelectorAll('#chat .msg-ai .va-content');
    return bodies.length ? bodies[bodies.length - 1] : null;
  }

  function readCurrentTopic(force) {
    if (!state.topic) return false;
    var content = lastAiContent();
    if (!content) return false;
    var now = Date.now();
    // 解锁回调与 renderTopic 可能都触发一次，去重避免重复朗读
    if (!force && state.lastReadTopicId === state.topic.id && now - (state.lastReadAt || 0) < 1500) {
      return true;
    }
    state.lastReadTopicId = state.topic.id;
    state.lastReadAt = now;
    playFrom(content);
    return true;
  }

  tts.onUnlock = function () {
    hideSoundGuide();
    // 解锁完成时若正停在某道题上，立刻把解析读出来——让「开启声音」有即时反馈
    if (state.topic) readCurrentTopic();
  };

  var soundGuideBtn = $('soundGuideBtn');
  if (soundGuideBtn) {
    soundGuideBtn.addEventListener('click', function () {
      tts.unlock();
      if (!readCurrentTopic()) toast('语音已开启，AI 解析完成后会自动朗读');
    });
  }
  var soundGuideClose = $('soundGuideClose');
  if (soundGuideClose) {
    soundGuideClose.addEventListener('click', function () {
      soundGuideDismissed = true;
      try { sessionStorage.setItem('vailearn-sound-guide', 'off'); } catch (e) {}
      hideSoundGuide();
    });
  }

  var btnReadTopic = $('btnReadTopic');
  if (btnReadTopic) {
    btnReadTopic.addEventListener('click', function () {
      tts.unlock();
      if (!readCurrentTopic(true)) toast('这道题还没有解析内容');
    });
  }

  // ---------- 工具 ----------
  function toast(msg) {
    var el = $('snackbar');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(snackbarTimer);
    snackbarTimer = setTimeout(function () { el.classList.remove('show'); }, 3600);
  }

  function fmtDate(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? '0' + n : n; }
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  // 压缩图片：最长边 1600px，JPEG 0.85（兼容 D1 单行大小限制）
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600;
        var w = img.naturalWidth, h = img.naturalHeight;
        var scale = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.round(w * scale);
        cv.height = Math.round(h * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        cv.toBlob(function (blob) {
          if (!blob) return reject(new Error('图片处理失败'));
          resolve(new File([blob], 'q.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('无法读取图片')); };
      img.src = url;
    });
  }

  function uploadImage(file) {
    return compressImage(file).then(function (f) {
      var fd = new FormData();
      fd.append('file', f);
      return fetch('/api/upload', { method: 'POST', body: fd });
    }).then(function (r) {
      if (!r.ok) return r.json().then(function (e) { throw new Error(e.error || '上传失败'); });
      return r.json();
    });
  }

  // ---------- 主题 ----------
  function applyTheme(mode) {
    document.documentElement.classList.toggle('dark', mode === 'dark');
    $('themeIcon').querySelector('use').setAttribute('href', mode === 'dark' ? '#i-sun' : '#i-moon');
  }
  var theme = null;
  try { theme = localStorage.getItem('vailearn-theme'); } catch (e) {}
  if (!theme) theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  applyTheme(theme);
  $('themeToggle').addEventListener('click', function () {
    theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
    try { localStorage.setItem('vailearn-theme', theme); } catch (e) {}
    applyTheme(theme);
  });

  // ---------- 会话 ----------
  function boot() {
    // 先读部署配置：演示部署开启免登录入口与「AI 辅助创作」标识，
    // 生产部署返回 demo:false，下面的演示分支不会触发。
    fetch('/api/config').then(function (r) {
      if (!r.ok) return null;
      return r.json();
    }).catch(function () { return null; }).then(function (cfg) {
      if (cfg && cfg.demo) {
        state.demo = true;
        var bar = $('aiDisclosure');
        if (bar && cfg.aiDisclosure) {
          bar.textContent = cfg.aiDisclosure;
          bar.hidden = false;
        }
      }
      return fetch('/api/session');
    }).then(function (r) {
      if (r.status === 401) {
        location.href = state.demo ? '/api/demo-login' : '/api/login';
        throw new Error('goto login');
      }
      if (!r.ok) throw new Error('会话获取失败');
      return r.json();
    }).then(function (data) {
      state.user = data.user;
      var name = data.user.name || '同学';
      $('avatarBtn').textContent = name.slice(0, 1).toUpperCase();
      $('menuUserName').textContent = name;
      loadTopics();
      showSoundGuide();
    }).catch(function (e) {
      if (e.message !== 'goto login') toast('加载失败：' + e.message);
    });

    var m = location.hash.match(/^#\/t\/([a-f0-9]+)/);
    if (m) openTopic(m[1]);
  }

  // ---------- 题库列表 ----------
  function loadTopics() {
    var qs = new URLSearchParams();
    if (state.query) qs.set('query', state.query);
    if (state.category && state.category !== '全部') qs.set('category', state.category);
    fetch('/api/topics?' + qs.toString()).then(function (r) { return r.json(); }).then(function (data) {
      state.topics = data.topics || [];
      renderTopics();
    }).catch(function () { toast('题库加载失败'); });
  }

  function renderTopics() {
    var grid = $('topicsGrid');
    grid.innerHTML = '';
    $('emptyState').hidden = state.topics.length > 0;
    $('emptyText').textContent = state.query ? '没有找到「' + state.query + '」相关的题目' : '还没有学习记录，拍一道题试试吧！';
    var frag = document.createDocumentFragment();
    state.topics.forEach(function (t) {
      var card = document.createElement('div');
      card.className = 'topic-card';
      card.innerHTML =
        '<div class="topic-card-top"><h3></h3><button class="md-icon-btn state topic-del" data-del="' + t.id + '" aria-label="删除">' +
        '<svg class="md-icon" style="width:18px;height:18px"><use href="#i-trash"/></svg></button></div>' +
        (t.image_id || t.image_path ? '<img class="topic-thumb" loading="lazy" alt="题目图片">' : '') +
        '<p class="topic-snippet"></p>' +
        '<div class="topic-card-foot"><span class="topic-cat">' + (t.category || '待分类') + '</span><span>' + fmtDate(t.updated_at) + '</span></div>';
      card.querySelector('h3').textContent = t.title || '未命名题目';
      card.querySelector('.topic-snippet').textContent = t.snippet || '';
      // 知识点标签与掌握度（模型在解析时一并产出，前端只做展示与聚合）
      var kn = safeJsonArray(t.knowledge);
      if (kn.length) {
        var box = document.createElement('div');
        box.className = 'topic-kn';
        kn.forEach(function (k) {
          var chip = document.createElement('span');
          chip.className = 'kn-chip';
          chip.textContent = k;
          box.appendChild(chip);
        });
        if (t.mastery !== null && t.mastery !== undefined && t.mastery !== '') {
          var mm = document.createElement('span');
          mm.className = 'kn-mastery';
          mm.textContent = '掌握度 ' + t.mastery;
          box.appendChild(mm);
        }
        card.querySelector('.topic-snippet').insertAdjacentElement('afterend', box);
      }
      // 演示环境的示例题为只读，不给删除入口
      if (t.read_only) {
        var delBtn = card.querySelector('.topic-del');
        if (delBtn) delBtn.remove();
      }
      var thumb = card.querySelector('.topic-thumb');
      if (thumb) {
        thumb.src = t.image_path || ('/api/image/' + t.image_id);
        // 缩略图不再单独跳转：与卡片其余区域一致，点击即打开题目。
        // 原图查看在题目详情内完成（题图可在应用内放大），避免跳出应用丢上下文。
      }
      card.addEventListener('click', function (e) {
        if (e.target.closest('[data-del]')) return;
        openTopic(t.id);
      });
      frag.appendChild(card);
    });
    grid.appendChild(frag);
    grid.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        confirmDelete(btn.getAttribute('data-del'));
      });
    });
    renderKnowledgeGraph();
  }

  // ---------- 知识点掌握图谱 ----------
  // 把散落在各题解析里的知识点聚合起来，回答「我到底掌握了什么」，
  // 而不是「我存了哪些题」——这是从工具变成学习系统的关键一步。
  function safeJsonArray(s) {
    if (!s) return [];
    try {
      var v = JSON.parse(s);
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string' && x; }) : [];
    } catch (e) { return []; }
  }

  function renderKnowledgeGraph() {
    var box = $('knGraph');
    if (!box) return;
    var agg = {};
    state.topics.forEach(function (t) {
      safeJsonArray(t.knowledge).forEach(function (k) {
        if (!agg[k]) agg[k] = { n: 0, sum: 0, cnt: 0 };
        agg[k].n++;
        var m = Number(t.mastery);
        if (Number.isFinite(m)) { agg[k].sum += m; agg[k].cnt++; }
      });
    });
    var keys = Object.keys(agg);
    var list = $('knGraphList');
    if (!list) return;
    list.innerHTML = '';
    if (!keys.length) { box.hidden = true; return; }
    box.hidden = false;

    keys.sort(function (a, b) {
      return agg[b].n - agg[a].n || a.localeCompare(b, 'zh-Hans-CN');
    }).forEach(function (k) {
      var it = agg[k];
      var avg = it.cnt ? Math.round(it.sum / it.cnt) : null;
      var row = document.createElement('div');
      row.className = 'kn-row';

      var name = document.createElement('span');
      name.className = 'kn-name';
      name.textContent = k;

      var bar = document.createElement('div');
      bar.className = 'kn-bar';
      var fill = document.createElement('div');
      fill.className = 'kn-fill';
      fill.style.width = (avg === null ? 0 : avg) + '%';
      bar.appendChild(fill);

      var val = document.createElement('span');
      val.className = 'kn-val';
      val.textContent = avg === null ? (it.n + ' 题') : (avg + ' · ' + it.n + ' 题');

      row.appendChild(name);
      row.appendChild(bar);
      row.appendChild(val);
      list.appendChild(row);
    });

    var desc = $('knGraphDesc');
    if (desc) {
      desc.textContent = '共 ' + keys.length + ' 个知识点，来自 ' + state.topics.length + ' 道题的解析归档';
    }
  }

  function confirmDelete(id) {
    var scrim = document.createElement('div');
    scrim.className = 'md-scrim';
    scrim.innerHTML =
      '<div class="md-dialog" role="alertdialog"><h2>删除这道题？</h2>' +
      '<p style="margin:0;color:var(--md-on-surface-variant)">题目、解析与图片将一并删除，且不可恢复。</p>' +
      '<div class="md-dialog-actions"><button class="md-btn md-btn--text state" data-no>取消</button>' +
      '<button class="md-btn md-btn--danger state" data-yes>删除</button></div></div>';
    document.body.appendChild(scrim);
    scrim.addEventListener('click', function (e) {
      if (e.target === scrim || e.target.closest('[data-no]')) scrim.remove();
      if (e.target.closest('[data-yes]')) {
        scrim.remove();
        fetch('/api/topics/' + id, { method: 'DELETE' }).then(function (r) {
          if (!r.ok) throw new Error();
          toast('已删除');
          if (state.topic && state.topic.id === id) showList();
          loadTopics();
        }).catch(function () { toast('删除失败'); });
      }
    });
  }

  // 分类筛选片
  (function renderChips() {
    var wrap = $('catChips');
    CATEGORIES.forEach(function (c) {
      var chip = document.createElement('button');
      chip.className = 'md-chip state' + (c === state.category ? ' selected' : '');
      chip.textContent = c;
      chip.addEventListener('click', function () {
        state.category = c;
        wrap.querySelectorAll('.md-chip').forEach(function (n) { n.classList.remove('selected'); });
        chip.classList.add('selected');
        loadTopics();
      });
      wrap.appendChild(chip);
    });
  })();

  $('searchInput').addEventListener('input', debounce(function (e) {
    state.query = e.target.value.trim();
    loadTopics();
  }, 300));

  // ---------- 视图切换 ----------
  function showList() {
    state.topic = null;
    $('viewTopic').hidden = true;
    $('viewList').hidden = false;
    $('btnBack').hidden = true;
    $('searchWrap').style.display = '';
    $('fabNew').hidden = false;
    history.replaceState(null, '', '#/');
    tts.stop();
    hideTtsBar();
    loadTopics();
    showSoundGuide();
  }

  function showTopicView() {
    $('viewList').hidden = true;
    $('viewTopic').hidden = false;
    $('btnBack').hidden = false;
    $('searchWrap').style.display = 'none';
    $('fabNew').hidden = true;
  }
  $('btnBack').addEventListener('click', showList);

  // ---------- 打开题目 ----------
  function openTopic(id) {
    fetch('/api/topics/' + id).then(function (r) {
      if (!r.ok) throw new Error('题目不存在');
      return r.json();
    }).then(function (data) {
      state.topic = data.topic;
      history.replaceState(null, '', '#/t/' + id);
      renderTopic();
    }).catch(function (e) {
      toast(e.message);
    });
  }

  function renderTopic() {
    var t = state.topic;
    showTopicView();
    $('topicTitle').textContent = t.title || '未命名题目';
    $('topicCat').textContent = t.category || '待分类';
    var chat = $('chat');
    chat.innerHTML = '';
    tts.stop();
    hideTtsBar();
    (t.messages || []).forEach(function (m) {
      // image_path 用于演示环境的示例题（静态资源），image_id 是用户上传的图（D1 BLOB）
      if (m.role === 'user') chat.appendChild(buildUserMsg(m.content, m.image_id, t.image_path));
      else chat.appendChild(buildAiMsg(m.content, m.id));
    });
    scrollToBottom(true);

    // 历史题目也能出声：已解锁就直接朗读，未解锁则显示引导条
    if (tts.isUnlocked()) {
      readCurrentTopic();
    } else {
      showSoundGuide();
    }
  }

  // 题目原图查看：在应用内放大，不跳出新标签页（保持上下文，不打断做题）
  function openImageViewer(src) {
    var scrim = document.createElement('div');
    scrim.className = 'md-scrim img-viewer';

    var img = document.createElement('img');
    img.className = 'img-viewer-img';
    img.src = src;
    img.alt = '题目原图';

    var close = document.createElement('button');
    close.className = 'md-icon-btn state img-viewer-close';
    close.setAttribute('aria-label', '关闭原图');
    close.innerHTML = '<svg class="md-icon"><use href="#i-close"/></svg>';

    scrim.appendChild(img);
    scrim.appendChild(close);
    document.body.appendChild(scrim);

    function closeViewer() {
      scrim.remove();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) {
      if (e.key === 'Escape') closeViewer();
    }
    close.addEventListener('click', closeViewer);
    scrim.addEventListener('click', function (e) {
      if (e.target === scrim) closeViewer();
    });
    document.addEventListener('keydown', onKey);
  }

  function buildUserMsg(text, imageId, imagePath) {
    var div = document.createElement('div');
    div.className = 'msg msg-user';
    var src = imagePath || (imageId ? '/api/image/' + imageId : '');
    if (src) {
      var img = document.createElement('img');
      img.className = 'qimg';
      img.alt = '题目图片';
      img.src = src;
      img.addEventListener('click', function () { openImageViewer(img.src); });
      div.appendChild(img);
    }
    if (text) {
      var b = document.createElement('div');
      b.className = 'bubble';
      b.textContent = text;
      div.appendChild(b);
    }
    return div;
  }

  function buildAiMsg(html, id) {
    var div = document.createElement('div');
    div.className = 'msg msg-ai';
    div.dataset.msgId = id || '';
    var head = document.createElement('div');
    head.className = 'msg-ai-head';
    head.innerHTML =
      '<span class="who"><svg class="md-icon" style="width:18px;height:18px"><use href="#i-school"/></svg>AI 导师</span>' +
      '<span class="actions"></span>';
    var body = document.createElement('div');
    body.className = 'msg-ai-body';
    var content = document.createElement('div');
    content.className = 'va-content';
    body.appendChild(content);
    div.appendChild(head);
    div.appendChild(body);

    var actions = head.querySelector('.actions');
    var playBtn = document.createElement('button');
    playBtn.className = 'md-icon-btn state';
    playBtn.title = '语音朗读';
    playBtn.innerHTML = '<svg class="md-icon"><use href="#i-volume"/></svg>';
    playBtn.addEventListener('click', function () {
      if (tts.target === content && tts.state !== 'idle') {
        tts.stop(); hideTtsBar();
      } else {
        playFrom(content);
      }
    });
    actions.appendChild(playBtn);
    R.mount(content, html || '');
    return div;
  }

  function playFrom(contentEl) {
    // 先解锁：浏览器自动播放策略要求 play() 发生在用户手势内，
    // 而 TTS 音频要等网络返回才播，这时手势早已失效，必须提前解锁。
    tts.unlock();
    tts.target = contentEl;
    tts.play(contentEl);
    showTtsBar();
  }

  // ---------- 朗读控制条 ----------
  function showTtsBar() { $('ttsBar').hidden = false; updateTtsBar(); }
  function hideTtsBar() { $('ttsBar').hidden = true; }
  function updateTtsBar() {
    var label = $('ttsLabel');
    if (tts.state === 'idle') { hideTtsBar(); return; }
    var cur = tts.items && tts.idx >= 0 && tts.idx < tts.items.length ? tts.items[tts.idx].text : '';
    label.textContent = (tts.state === 'loading' ? '合成中 · ' : '朗读中 · ') +
      (tts.idx + 1) + '/' + tts.items.length + ' 段';
    $('ttsToggle').querySelector('use').setAttribute('href', tts.state === 'playing' ? '#i-pause' : '#i-play');
    label.title = cur;
  }
  tts.onChange = updateTtsBar;
  $('ttsToggle').addEventListener('click', function () { tts.toggle(); });
  $('ttsStop').addEventListener('click', function () { tts.stop(); hideTtsBar(); });

  // ---------- 语音设置（右上角：音色与倍速） ----------
  var VOICES = [
    ['male-qn-qingse', '青涩青年'],
    ['male-qn-jingying', '精英青年'],
    ['male-qn-badao', '霸道少爷'],
    ['female-shaonv', '清脆少女'],
    ['female-yujie', '温柔御姐'],
    ['female-chengshu', '成熟女声'],
    ['female-tianmei', '甜美女声'],
    ['presenter_male', '新闻男声'],
    ['presenter_female', '新闻女声']
  ];
  var SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  var ttsSettings = { voice: 'male-qn-qingse', speed: 1 };
  try {
    var savedVoice = localStorage.getItem('vailearn-tts-voice');
    var savedSpeed = parseFloat(localStorage.getItem('vailearn-tts-speed'));
    if (savedVoice) ttsSettings.voice = savedVoice;
    if (Number.isFinite(savedSpeed)) ttsSettings.speed = savedSpeed;
  } catch (e) {}
  tts.getOptions = function () { return { voice: ttsSettings.voice, speed: ttsSettings.speed }; };

  function renderTtsPanel() {
    var vList = $('voiceList');
    vList.innerHTML = '';
    VOICES.forEach(function (v) {
      var b = document.createElement('button');
      b.className = 'tts-opt state' + (v[0] === ttsSettings.voice ? ' selected' : '');
      b.innerHTML = '<svg class="md-icon" style="width:18px;height:18px"><use href="#i-check"/></svg><span></span>';
      b.querySelector('span').textContent = v[1];
      b.addEventListener('click', function () {
        ttsSettings.voice = v[0];
        try { localStorage.setItem('vailearn-tts-voice', v[0]); } catch (e) {}
        renderTtsPanel();
      });
      vList.appendChild(b);
    });
    var sList = $('speedList');
    sList.innerHTML = '';
    SPEEDS.forEach(function (s) {
      var b = document.createElement('button');
      b.className = 'md-chip state' + (s === ttsSettings.speed ? ' selected' : '');
      b.textContent = s + 'x';
      b.addEventListener('click', function () {
        ttsSettings.speed = s;
        try { localStorage.setItem('vailearn-tts-speed', String(s)); } catch (e) {}
        renderTtsPanel();
      });
      sList.appendChild(b);
    });
  }
  renderTtsPanel();

  $('ttsSettingsBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    $('ttsPanel').hidden = !$('ttsPanel').hidden;
  });
  document.addEventListener('click', function (e) {
    var panel = $('ttsPanel');
    if (!panel.hidden && !e.target.closest('.tts-settings')) panel.hidden = true;
  });

  // ---------- SSE 问答 ----------
  function appendThinking() {
    var div = document.createElement('div');
    div.className = 'thinking';
    div.id = 'thinkingChip';
    div.innerHTML = '<span class="pulse-dot"></span><span class="txt">正在思考</span>';
    return div;
  }

  function startQA(opts) {
    var topicId = opts.topicId || null;
    var question = opts.question || '';
    var imageId = opts.imageId || null;
    var chat = $('chat');

    if (!topicId) {
      // 新题目：直接进入对话视图
      state.topic = { id: null, title: question ? question.slice(0, 30) : '图片题目', category: '待分类', messages: [] };
      showTopicView();
      $('topicTitle').textContent = state.topic.title;
      $('topicCat').textContent = '待分类';
      chat.innerHTML = '';
    }
    chat.appendChild(buildUserMsg(question, imageId ? imageId : null));
    scrollToBottom(true);

    // AI 消息壳（停止按钮只保留输入框里的那个）
    var aiMsg = document.createElement('div');
    aiMsg.className = 'msg msg-ai';
    aiMsg.innerHTML =
      '<div class="msg-ai-head"><span class="who"><svg class="md-icon" style="width:18px;height:18px"><use href="#i-school"/></svg>AI 导师</span>' +
      '<span class="actions"></span></div>' +
      '<div class="msg-ai-body"><div class="va-content"></div></div>';
    chat.appendChild(aiMsg);
    var body = aiMsg.querySelector('.msg-ai-body');
    var content = aiMsg.querySelector('.va-content');
    var think = appendThinking();
    body.insertBefore(think, content);

    var renderer = new R.StreamRenderer(content);
    state.streaming = true;
    state.aborter = new AbortController();
    setComposerStreaming(true);
    scrollToBottom();

    fetch('/api/qa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicId: topicId, question: question, imageId: imageId }),
      signal: state.aborter.signal
    }).then(function (resp) {
      if (!resp.ok || !resp.body) {
        return resp.json().catch(function () { return { error: '请求失败(' + resp.status + ')' }; })
          .then(function (e) { throw new Error(e.error || '请求失败'); });
      }
      var reader = resp.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      var phase = 'thinking';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          buf += dec.decode(r.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            var frame = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            handleFrame(frame, {
              onDelta: function (t) {
                if (phase === 'thinking') {
                  phase = 'answering';
                  var chip = $('thinkingChip');
                  if (chip) chip.remove();
                }
                renderer.update(t);
                scrollToBottom();
              },
              onPhase: function (p) {
                if (p === 'thinking' || p === 'retrying') {
                  var chip = $('thinkingChip');
                  if (!chip) {
                    chip = appendThinking();
                    body.insertBefore(chip, content);
                  }
                  chip.querySelector('.txt').textContent =
                    p === 'retrying' ? '上一轮没有产出内容，正在重新思考' : '正在思考';
                }
              },
              onDone: function (d) {
                renderer.finish();
                think.remove();
                if (d && d.topicId) {
                  if (state.topic) state.topic.id = d.topicId;
                  if (d.title) { state.topic.title = d.title; $('topicTitle').textContent = d.title; }
                  if (d.category) { state.topic.category = d.category; $('topicCat').textContent = d.category; }
                  history.replaceState(null, '', '#/t/' + d.topicId);
                }
                attachPlayButton(aiMsg, content);
                if (d && d.saved !== false && state.autoRead) playFrom(content);
                loadTopicsQuiet();
              },
              onError: function (msg) {
                toast('出错了：' + msg);
                think.remove();
                attachPlayButton(aiMsg, content);
              }
            });
          }
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      if (e.name === 'AbortError') {
        renderer.finish();
        think.remove();
        attachPlayButton(aiMsg, content);
        toast('已停止生成，已生成的部分已保存');
      } else {
        toast(e.message || '网络错误');
        think.remove();
        attachPlayButton(aiMsg, content);
      }
    }).finally(function () {
      state.streaming = false;
      state.aborter = null;
      setComposerStreaming(false);
    });
  }

  function attachPlayButton(aiMsg, content) {
    var actions = aiMsg.querySelector('.actions');
    if (!content || !content.textContent.trim()) return; // 空回答不挂朗读按钮
    if (!actions || actions.querySelector('[data-play]')) return;
    var btn = document.createElement('button');
    btn.className = 'md-icon-btn state';
    btn.title = '语音朗读';
    btn.setAttribute('data-play', '1');
    btn.innerHTML = '<svg class="md-icon"><use href="#i-volume"/></svg>';
    btn.addEventListener('click', function () {
      if (tts.target === content && tts.state !== 'idle') { tts.stop(); hideTtsBar(); }
      else playFrom(content);
    });
    actions.appendChild(btn);
  }

  function handleFrame(frame, handlers) {
    var ev = 'message';
    var dataStr = '';
    frame.split('\n').forEach(function (line) {
      if (line.indexOf('event:') === 0) ev = line.slice(6).trim();
      else if (line.indexOf('data:') === 0) dataStr += line.slice(5).trim();
    });
    var data = null;
    try { data = JSON.parse(dataStr); } catch (e) {}
    if (ev === 'delta' && data && handlers.onDelta) handlers.onDelta(data.t || '');
    else if (ev === 'phase' && handlers.onPhase) handlers.onPhase(data.p);
    else if (ev === 'done' && handlers.onDone) handlers.onDone(data || {});
    else if (ev === 'error' && handlers.onError) handlers.onError((data && data.error) || '未知错误');
  }

  function scrollToBottom(force) {
    var chat = $('chat');
    var nearBottom = chat.scrollHeight - chat.scrollTop - chat.parentElement.clientHeight < 160;
    if (force || nearBottom) {
      requestAnimationFrame(function () {
        window.scrollTo({ top: document.body.scrollHeight, behavior: force ? 'auto' : 'smooth' });
      });
    }
  }

  var loadTopicsQuiet = debounce(loadTopics, 1200);

  // ---------- 新题目对话框 ----------
  var qaScrim = $('qaScrim');
  function openDialog(withCamera) {
    qaScrim.hidden = false;
    $('qaText').value = '';
    setQaAttach(null);
    updateQaSubmit();
    setTimeout(function () { if (!withCamera) $('qaText').focus(); }, 60);
    if (withCamera) $('fileCamera').click();
  }
  function closeDialog() {
    qaScrim.hidden = true;
    stopDialogSTT();
  }
  $('btnPhoto').addEventListener('click', function () { openDialog(true); });
  $('btnType').addEventListener('click', function () { openDialog(false); });
  $('fabNew').addEventListener('click', function () { openDialog(false); });
  $('qaCancel').addEventListener('click', closeDialog);
  qaScrim.addEventListener('click', function (e) { if (e.target === qaScrim) closeDialog(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !qaScrim.hidden) closeDialog();
  });

  $('qaCamera').addEventListener('click', function () { $('fileCamera').click(); });
  $('qaAlbum').addEventListener('click', function () { $('fileAlbum').click(); });

  function setQaAttach(obj) {
    state.qaAttach = obj;
    var pv = $('qaPreview');
    if (obj) {
      $('qaPreviewImg').src = obj.localUrl;
      pv.hidden = false;
    } else {
      pv.hidden = true;
    }
    updateQaSubmit();
  }
  $('qaRemoveImg').addEventListener('click', function () { setQaAttach(null); });

  function handleFilePick(input, cb) {
    input.onchange = function () {
      var f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      if (!/^image\//.test(f.type)) { toast('请选择图片文件'); return; }
      cb(f);
    };
  }
  handleFilePick($('fileCamera'), dialogPick);
  handleFilePick($('fileAlbum'), dialogPick);
  handleFilePick($('fileComposer'), composerPick);

  function dialogPick(f) {
    var localUrl = URL.createObjectURL(f);
    setQaAttach({ file: f, localUrl: localUrl });
  }
  function composerPick(f) {
    var localUrl = URL.createObjectURL(f);
    setComposerAttach({ file: f, localUrl: localUrl });
  }

  function updateQaSubmit() {
    var has = state.qaAttach || $('qaText').value.trim();
    $('qaSubmit').disabled = !has;
  }
  $('qaText').addEventListener('input', updateQaSubmit);
  $('qaText').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitDialog();
  });
  $('qaSubmit').addEventListener('click', submitDialog);

  function submitDialog() {
    tts.unlock();
    var question = $('qaText').value.trim();
    var attach = state.qaAttach;
    if (!question && !attach) return;
    closeDialog();
    var go = function (imageId) {
      startQA({ topicId: null, question: question, imageId: imageId });
    };
    if (attach) {
      toast('正在上传图片…');
      uploadImage(attach.file).then(function (r) { go(r.imageId); })
        .catch(function (e) { toast(e.message || '图片上传失败'); });
    } else go(null);
  }

  // ---------- 追问输入框 ----------
  var composerInput = $('composerInput');
  function setComposerAttach(obj) {
    state.attach = obj;
    var wrap = $('composerAttach');
    wrap.innerHTML = '';
    if (obj) {
      wrap.hidden = false;
      var img = document.createElement('img');
      img.src = obj.localUrl;
      img.alt = '附加图片';
      var rm = document.createElement('button');
      rm.className = 'md-icon-btn state';
      rm.setAttribute('aria-label', '移除图片');
      rm.innerHTML = '<svg class="md-icon" style="width:18px;height:18px"><use href="#i-close"/></svg>';
      rm.addEventListener('click', function () { setComposerAttach(null); });
      wrap.appendChild(img);
      wrap.appendChild(rm);
    } else {
      wrap.hidden = true;
    }
  }
  $('composerImgBtn').addEventListener('click', function () { $('fileComposer').click(); });

  composerInput.addEventListener('input', function () {
    composerInput.style.height = 'auto';
    composerInput.style.height = Math.min(composerInput.scrollHeight, 160) + 'px';
  });
  composerInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) sendFollowUp();
  });

  function setComposerStreaming(on) {
    var send = $('composerSend');
    send.innerHTML = on
      ? '<svg class="md-icon" style="color:var(--md-error)"><use href="#i-stop"/></svg>'
      : '<svg class="md-icon"><use href="#i-send"/></svg>';
    send.title = on ? '停止生成' : '发送';
    send.onclick = on ? function () { if (state.aborter) state.aborter.abort(); } : sendFollowUp;
  }

  function sendFollowUp() {
    tts.unlock();
    if (state.streaming) { toast('AI 正在回答，可先停止当前生成'); return; }
    if (!state.topic || !state.topic.id) { toast('题目尚未建立'); return; }
    var question = composerInput.value.trim();
    var attach = state.attach;
    if (!question && !attach) return;
    var go = function (imageId) {
      composerInput.value = '';
      composerInput.style.height = 'auto';
      setComposerAttach(null);
      startQA({ topicId: state.topic.id, question: question, imageId: imageId });
    };
    if (attach) {
      uploadImage(attach.file).then(function (r) { go(r.imageId); })
        .catch(function (e) { toast(e.message || '图片上传失败'); });
    } else go(null);
  }
  $('composerSend').addEventListener('click', sendFollowUp);

  // ---------- 语音输入 ----------
  var sttComposer = new S.SpeechInput();
  var sttDialog = new S.SpeechInput();
  var composerBase = '';

  $('composerMic').addEventListener('click', function () {
    if (sttComposer.active) { stopComposerSTT(); return; }
    if (!sttComposer.supported) { toast('当前浏览器不支持语音识别，推荐使用 Chrome / Edge'); return; }
    composerBase = composerInput.value;
    var ok = sttComposer.start(function (finalText, interim) {
      composerInput.value = composerBase + finalText + interim;
      composerInput.dispatchEvent(new Event('input'));
    }, function (errMsg) {
      $('composerMic').classList.remove('recording');
      if (errMsg) toast(errMsg);
    });
    if (ok) $('composerMic').classList.add('recording');
  });
  function stopComposerSTT() {
    sttComposer.stop();
    $('composerMic').classList.remove('recording');
  }

  var dialogBase = '';
  $('qaMic').addEventListener('click', function () {
    if (sttDialog.active) { stopDialogSTT(); return; }
    if (!sttDialog.supported) { toast('当前浏览器不支持语音识别，推荐使用 Chrome / Edge'); return; }
    dialogBase = $('qaText').value;
    var ok = sttDialog.start(function (finalText, interim) {
      $('qaText').value = dialogBase + finalText + interim;
      updateQaSubmit();
    }, function (errMsg) {
      $('qaMic').classList.remove('recording');
      if (errMsg) toast(errMsg);
    });
    if (ok) $('qaMic').classList.add('recording');
  });
  function stopDialogSTT() {
    sttDialog.stop();
    $('qaMic').classList.remove('recording');
  }

  // ---------- 账号菜单 ----------
  $('avatarBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    $('userMenu').hidden = !$('userMenu').hidden;
  });
  document.addEventListener('click', function () { $('userMenu').hidden = true; });
  $('menuLogout').addEventListener('click', function () {
    fetch('/api/logout', { method: 'POST' }).then(function () { location.href = '/'; });
  });

  $('btnDelTopic').addEventListener('click', function () {
    if (state.topic && state.topic.id) confirmDelete(state.topic.id);
  });

  boot();
})();
