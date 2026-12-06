// vAI LEARN · 语音模块
// TTSPlayer：把一段已渲染的 AI 回复按块拆句，逐段调用 /api/tts（MiniMax 合成）
//            顺序播放，支持 播放/暂停/继续/停止，播放到哪一块高亮哪一块；
//            单段合成失败自动重试一次再跳过，看门狗防止"读完一句卡住"。
// SpeechInput：浏览器语音识别（zh-CN），把语音转文字填入输入框。

(function () {
  'use strict';

  var TTS_SELECTOR = '.va-card, .va-ans, .va-warn, .va-check, .va-ask, p, li, h4, h5, td, figcaption, summary';

  // ---------- 从渲染后的 DOM 提取可朗读的句子 ----------
  function extractUtterances(root) {
    var clone = root.cloneNode(true);
    // 公式朗读成占位词，避免 LaTeX 源码被逐字念出来（已渲染的替换节点）
    clone.querySelectorAll('.katex').forEach(function (k) {
      k.parentNode.replaceChild(document.createTextNode('，公式，'), k);
    });
    var cloneBlocks = clone.querySelectorAll(TTS_SELECTOR);
    var realBlocks = root.querySelectorAll(TTS_SELECTOR);
    var out = [];
    for (var i = 0; i < cloneBlocks.length; i++) {
      var cEl = cloneBlocks[i];
      // 父块（如 va-card）内含更细的块（p/li）时只读子块，避免重复
      if (cEl.querySelector(TTS_SELECTOR)) continue;
      var text = (cEl.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 2) continue;
      // KaTeX 未渲染时的兜底：公式源码整体替换为占位词，不逐字朗读 LaTeX
      text = text
        .replace(/\$\$[\s\S]{1,400}?\$\$/g, '，公式，')
        .replace(/\\\[[\s\S]{1,400}?\\\]/g, '，公式，')
        .replace(/\\\([\s\S]{1,300}?\\\)/g, '，公式，')
        .replace(/\s+，/g, '，').trim();
      if (!text) continue;
      var el = realBlocks[i] || null;
      // 长块按句切分（<=220 字/段，控制单次合成延迟）
      var parts = text.length > 220 ? text.split(/(?<=[。！？；!?;])/) : [text];
      var buf = '';
      parts.forEach(function (p) {
        p = p.trim();
        if (!p) return;
        if ((buf + p).length > 220) {
          if (buf) out.push({ text: buf, el: el });
          buf = p;
        } else {
          buf = buf ? buf + p : p;
        }
      });
      if (buf) out.push({ text: buf, el: el });
    }
    return out;
  }

  // 44 字节的静音 WAV：在用户手势事件内播放一次，解锁该音频元素后续的程序化播放
  var SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

  // ---------- TTS 播放器 ----------
  function TTSPlayer() {
    this.items = [];
    this.idx = -1;
    this.state = 'idle'; // idle | loading | playing | paused
    this.audio = new Audio();
    this.cache = new Map();
    this.getOptions = function () { return {}; }; // 由应用注入 {voice, speed}
    this.onChange = null;                          // (state, idx, total) => void
    this.onUnlock = null;                          // 音频解锁完成回调
    this._stopped = true;
    this._watchdog = null;
    var self = this;
    this.audio.onended = function () { self._clearWatchdog(); self._next(); };
    this.audio.onerror = function () {
      if (self._stopped || !self.audio.currentSrc) return;
      self._clearWatchdog();
      self._next();
    };
  }

  TTSPlayer.prototype._emit = function () {
    if (this.onChange) this.onChange(this.state, this.idx, this.items.length);
  };

  // 在用户点击/按键手势内调用：静音播放一次以解锁后续自动朗读
  TTSPlayer.prototype.unlock = function () {
    if (this._unlocked) return;
    // 'paused' 也允许解锁：自动播放被拦截时播放器会停在 paused，
    // 若这里直接返回，用户此后再点「朗读」就永远解不开。
    if (this.state !== 'idle' && this.state !== 'paused') return;
    var self = this;
    try {
      this.audio.muted = true;
      this.audio.src = SILENT_WAV;
      var p = this.audio.play();
      if (p && p.then) {
        p.then(function () {
          self._unlocked = true;
          // 竞态保护：解锁期间可能已经开始播放 TTS，
          // 此时不能把 TTS 的 src 一并清掉，否则声音刚起就被掐断。
          var cur = self.audio.getAttribute('src');
          if (cur === SILENT_WAV || cur === null) {
            self.audio.pause();
            self.audio.removeAttribute('src');
          }
          self.audio.muted = false;
          if (self.onUnlock) self.onUnlock();
        }).catch(function () {
          self.audio.muted = false;
        });
      }
    } catch (e) {
      this.audio.muted = false;
    }
  };

  // 音频是否已可被程序化播放（浏览器自动播放策略是否已放行）
  TTSPlayer.prototype.isUnlocked = function () {
    return !!this._unlocked;
  };

  TTSPlayer.prototype._cacheKey = function (text) {
    var o = this.getOptions() || {};
    return (o.voice || 'default') + '|' + (o.speed || 1) + '|' + text;
  };

  TTSPlayer.prototype._fetchAudio = function (text) {
    var key = this._cacheKey(text);
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    var o = this.getOptions() || {};
    var self = this;
    return fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text, voice: o.voice, speed: o.speed })
    }).then(function (r) {
      if (!r.ok) throw new Error('tts ' + r.status);
      return r.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      self.cache.set(key, url);
      if (self.cache.size > 60) {
        var first = self.cache.keys().next().value;
        URL.revokeObjectURL(self.cache.get(first));
        self.cache.delete(first);
      }
      return url;
    });
  };

  TTSPlayer.prototype.play = function (rootEl) {
    this.stop();
    this.items = extractUtterances(rootEl);
    if (!this.items.length) return;
    this._stopped = false;
    this.idx = 0;
    this.state = 'loading';
    this._emit();
    this._playIdx();
  };

  TTSPlayer.prototype._armWatchdog = function () {
    var self = this;
    this._clearWatchdog();
    // 估算时长：每字约 0.5s（随倍速缩短），加 8s 余量；超时视为 ended 丢失，强制切下一段
    var ms = Math.max(8000, this.items[this.idx].text.length * 500 / (this.getOptions().speed || 1));
    this._watchdog = setTimeout(function () {
      if (!self._stopped && self.state === 'playing') {
        console.warn('[tts] watchdog fired at segment', self.idx);
        self._next();
      }
    }, ms + 8000);
  };

  TTSPlayer.prototype._clearWatchdog = function () {
    if (this._watchdog) { clearTimeout(this._watchdog); this._watchdog = null; }
  };

  TTSPlayer.prototype._playIdx = function () {
    if (this._stopped) return;
    if (this.idx < 0 || this.idx >= this.items.length) { this.stop(); return; }
    var self = this;
    var text = this.items[this.idx].text;
    this._mark();
    this._prefetch(this.idx + 1);
    var attempts = 0;
    var tryFetch = function () {
      attempts++;
      return self._fetchAudio(text).catch(function (e) {
        console.warn('[tts] segment ' + self.idx + ' fetch failed (attempt ' + attempts + '):', e && e.message);
        if (attempts < 2 && !self._stopped) return tryFetch();
        throw e;
      });
    };
    tryFetch().then(function (url) {
      if (self._stopped) return;
      self.audio.src = url;
      return self.audio.play().then(function () {
        if (self._stopped) return;
        self.state = 'playing';
        self._emit();
        self._armWatchdog();
      });
    }).catch(function (e) {
      if (e && e.name === 'NotAllowedError') {
        // 浏览器自动播放策略拦截：保留进度，等用户在朗读条手动继续
        self.state = 'paused';
        self._emit();
        return;
      }
      // 该段彻底失败：跳过，继续读后面的
      self._next();
    });
  };

  // 播放当前段时提前合成下一段，减少句间停顿
  TTSPlayer.prototype._prefetch = function (i) {
    if (i < 0 || i >= this.items.length) return;
    this._fetchAudio(this.items[i].text).catch(function () {});
  };

  TTSPlayer.prototype._next = function () {
    if (this._stopped) return;
    this.idx++;
    if (this.idx >= this.items.length) { this.stop(); return; }
    this.state = 'loading';
    this._emit();
    this._playIdx();
  };

  TTSPlayer.prototype.pause = function () {
    if (this.state === 'playing') {
      this._clearWatchdog();
      this.audio.pause();
      this.state = 'paused';
      this._emit();
    }
  };

  TTSPlayer.prototype.resume = function () {
    if (this.state === 'paused') {
      var self = this;
      this.audio.play().then(function () {
        self.state = 'playing';
        self._emit();
      }).catch(function () {});
    }
  };

  TTSPlayer.prototype.toggle = function () {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  };

  TTSPlayer.prototype.stop = function () {
    this._stopped = true;
    this._clearWatchdog();
    try { this.audio.pause(); } catch (e) {}
    this.audio.removeAttribute('src');
    this.idx = -1;
    this.state = 'idle';
    this._clearMark();
    this._emit();
  };

  TTSPlayer.prototype._mark = function () {
    this._clearMark();
    var it = this.items[this.idx];
    if (it && it.el) {
      it.el.classList.add('reading-block');
      try {
        it.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (e) {}
    }
  };
  TTSPlayer.prototype._clearMark = function () {
    document.querySelectorAll('.reading-block').forEach(function (n) {
      n.classList.remove('reading-block');
    });
  };

  // ---------- 语音识别（Speech-to-Text） ----------
  function SpeechInput() {
    this.supported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    this.active = false;
    this.rec = null;
    this._wantActive = false;
  }

  SpeechInput.prototype.start = function (onText, onEnd) {
    if (!this.supported) return false;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.rec = new SR();
    this.rec.lang = 'zh-CN';
    this.rec.continuous = true;
    this.rec.interimResults = true;
    this._wantActive = true;
    this.active = true;
    var self = this;
    var finalText = '';
    this.rec.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      onText(finalText, interim);
    };
    this.rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        self._wantActive = false;
        self.active = false;
        if (onEnd) onEnd('麦克风权限被拒绝');
      }
    };
    this.rec.onend = function () {
      if (self._wantActive) {
        try { self.rec.start(); } catch (e) { self._wantActive = false; }
      }
      if (!self._wantActive) {
        self.active = false;
        if (onEnd) onEnd(null, finalText);
      }
    };
    try { this.rec.start(); } catch (e) { this.active = false; return false; }
    return true;
  };

  SpeechInput.prototype.stop = function () {
    this._wantActive = false;
    if (this.rec) {
      try { this.rec.stop(); } catch (e) {}
    }
  };

  window.VAISpeech = { TTSPlayer: TTSPlayer, SpeechInput: SpeechInput, extractUtterances: extractUtterances };
})();
