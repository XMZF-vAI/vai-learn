// vAI LEARN · AI 回复渲染模块
// 职责：把 Agent 输出的规范 HTML 片段安全化后挂载到 DOM，
//       支持流式增量渲染（节流），结束后用 KaTeX 渲染数学公式。

(function () {
  'use strict';

  var DROP_TAGS = { SCRIPT: 1, STYLE: 1, LINK: 1, IFRAME: 1, OBJECT: 1, EMBED: 1,
    FORM: 1, INPUT: 1, BUTTON: 1, SELECT: 1, TEXTAREA: 1, HTML: 1, HEAD: 1, BODY: 1, BASE: 1, META: 1, TITLE: 1 };

  var SVG_NS = 'http://www.w3.org/2000/svg';

  var ALLOWED_SVG_TAGS = { SVG: 1, PATH: 1, CIRCLE: 1, RECT: 1, LINE: 1, POLYLINE: 1,
    POLYGON: 1, ELLIPSE: 1, TEXT: 1, TSPAN: 1, TEXTPATH: 1, G: 1, DEFS: 1, MARKER: 1,
    USE: 1, STOP: 1, LINEARGRADIENT: 1, RADIALGRADIENT: 1, CLIPPATH: 1, PATTERN: 1,
    MASK: 1, SYMBOL: 1 };

  // SVG 上允许出现的展示属性（其余一律剔除，包括 on* 事件与外部引用）
  // 键必须全部小写：比对时用的是 name.toLowerCase()，
  // 写成 viewBox / markerWidth 这类驼峰会永远匹配不上而把合法属性剥掉。
  var SVG_ATTRS = { d: 1, cx: 1, cy: 1, r: 1, rx: 1, ry: 1, x: 1, y: 1, x1: 1, y1: 1,
    x2: 1, y2: 1, width: 1, height: 1, points: 1, fill: 1, stroke: 1, 'stroke-width': 1,
    'stroke-linecap': 1, 'stroke-linejoin': 1, 'stroke-dasharray': 1, 'fill-opacity': 1,
    'stroke-opacity': 1, 'stroke-dashoffset': 1, opacity: 1, transform: 1, viewbox: 1,
    'text-anchor': 1, 'dominant-baseline': 1, 'font-size': 1, 'font-weight': 1,
    'font-family': 1, 'font-style': 1, 'letter-spacing': 1, 'text-decoration': 1,
    'baseline-shift': 1, rotate: 1, offset: 1, startoffset: 1,
    'stop-color': 1, 'stop-opacity': 1,
    // 箭头标记：marker 的几何属性缺一不可，否则 marker 会被剥成 0×0 而箭头消失
    'marker-end': 1, 'marker-start': 1, 'marker-mid': 1,
    markerwidth: 1, markerheight: 1, refx: 1, refy: 1, orient: 1, markerunits: 1,
    spreadmethod: 1, gradientunits: 1, gradienttransform: 1, patternunits: 1,
    // 仅片段引用（url(#id)），不涉及外部资源
    'clip-path': 1, mask: 1, filter: 1,
    preserveaspectratio: 1, role: 1, 'aria-label': 1, tabindex: 1 };

  // 只有定义容器类元素允许保留 id，供 marker / gradient / clipPath 的 url(#id) 引用；
  // 其余元素剥离 id，避免 DOM clobbering。
  var SVG_DEF_TAGS = { DEFS: 1, MARKER: 1, LINEARGRADIENT: 1, RADIALGRADIENT: 1,
    CLIPPATH: 1, PATTERN: 1, MASK: 1, FILTER: 1, SYMBOL: 1 };

  function cleanAttrs(el, isSvg) {
    var names = [];
    for (var i = 0; i < el.attributes.length; i++) names.push(el.attributes[i].name);
    names.forEach(function (name) {
      var val = el.getAttribute(name) || '';
      var lower = name.toLowerCase();
      if (lower.indexOf('on') === 0 || lower === 'href' || lower === 'src' ||
          lower === 'xlink:href' || lower === 'srcset') {
        el.removeAttribute(name);
        return;
      }
      if (/^\s*javascript:/i.test(val) || /^\s*data:text\/html/i.test(val)) {
        el.removeAttribute(name);
        return;
      }
      if (isSvg) {
        if (lower === 'id') {
          // 定义容器保留 id，其余 SVG 元素剥离
          if (!SVG_DEF_TAGS[el.tagName.toUpperCase()]) el.removeAttribute(name);
          return;
        }
        if (!SVG_ATTRS[lower] && lower !== 'class' && lower !== 'style') {
          el.removeAttribute(name);
        }
      }
    });
  }

  function sanitize(root) {
    var walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    var remove = [];
    var node;
    while ((node = walk.nextNode())) {
      // 关键：HTML 解析器里 SVG 元素的 tagName 是小写/驼峰（svg、path、linearGradient），
      // 而 HTML 元素是大写（SCRIPT、DIV）。必须统一转大写再比对白名单，
      // 否则 SVG 分支永远不命中——SVG 属性白名单形同虚设。
      var tag = node.tagName.toUpperCase();
      if (DROP_TAGS[tag]) { remove.push(node); continue; }
      // SVG 命名空间下不在白名单内的元素（如 foreignObject）整棵丢弃：
      // 它是能装 HTML 的容器，属性清理挡不住嵌套内容
      if (node.namespaceURI === SVG_NS && tag !== 'SVG' && !ALLOWED_SVG_TAGS[tag]) {
        remove.push(node); continue;
      }
      var isSvg = tag === 'SVG' || !!ALLOWED_SVG_TAGS[tag];
      if (tag === 'SVG') {
        if (!node.getAttribute('viewBox')) node.setAttribute('viewBox', '0 0 480 320');
      }
      cleanAttrs(node, !!isSvg);
    }
    remove.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    return root;
  }

  // 解析 HTML 片段并安全化（不执行脚本：DOMParser 不会触发加载）
  function parseFragment(html) {
    var doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
    var frag = document.createDocumentFragment();
    while (doc.body.firstChild) frag.appendChild(doc.body.firstChild);
    return sanitize(frag);
  }

  // 挂载完整内容
  function mount(el, html) {
    el.innerHTML = '';
    el.appendChild(parseFragment(html));
    enhanceMath(el);
    return el;
  }

  // KaTeX 渲染（CDN 加载完成后可用；若脚本尚未就绪则短暂延迟重试一次）
  function enhanceMath(el) {
    if (window.renderMathInElement) {
      try {
        window.renderMathInElement(el, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '\\[', right: '\\]', display: true },
            { left: '\\(', right: '\\)', display: false }
          ],
          throwOnError: false
        });
      } catch (e) { /* 公式语法错误时保持原文 */ }
    } else {
      setTimeout(function () {
        if (window.renderMathInElement) enhanceMath(el);
      }, 1500);
    }
  }

  // 流式渲染器：节流全量重建（内容量小，成本可忽略）
  function StreamRenderer(el) {
    this.el = el;
    this.buf = '';
    this._timer = null;
    this._done = false;
  }
  StreamRenderer.prototype.update = function (chunk) {
    this.buf += chunk;
    if (this._timer) return;
    var self = this;
    this._timer = setTimeout(function () {
      self._timer = null;
      self._render(false);
    }, 220);
  };
  StreamRenderer.prototype._render = function (final) {
    var el = this.el;
    el.innerHTML = '';
    el.appendChild(parseFragment(this.buf));
    // 尾部光标提示仍在生成
    if (!final) {
      var cur = document.createElement('span');
      cur.className = 'stream-hint';
      el.appendChild(cur);
    }
  };
  StreamRenderer.prototype.finish = function () {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    this._done = true;
    this._render(true);
    enhanceMath(this.el);
  };

  window.VAIRender = { mount: mount, parseFragment: parseFragment, enhanceMath: enhanceMath, StreamRenderer: StreamRenderer };
})();
