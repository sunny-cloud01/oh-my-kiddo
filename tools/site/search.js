// 离线搜索：索引是 search-index.js（构建时生成），全部在浏览器里算，不联网、不记录搜过什么。
(function () {
  'use strict';
  var idx = window.YW_INDEX || [];
  var form = document.getElementById('search-form');
  var input = document.getElementById('q');
  var out = document.getElementById('results');
  var status = document.getElementById('search-status');
  if (!form || !input || !out) return;

  function norm(s) { return String(s).toLowerCase(); }
  idx.forEach(function (e) { e._t = norm(e.t); e._q = norm(e.q); e._b = norm(e.b); e._id = e.id.toLowerCase(); });

  function bigrams(s) {
    var out = [];
    var chars = Array.from(s.replace(/[\s，。、；：？！,.;:?!「」“”（）()]/g, ''));
    for (var i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    return out.filter(function (x, i, a) { return a.indexOf(x) === i; });
  }

  // 整句搜索时先去掉口头的词（孩子、怎么办、要不要……），剩下的当关键词
  var FILLER = /孩子|宝宝|小孩|娃娃|我家|我们|怎么办|怎么样|怎么|如何|为什么|什么|要不要|能不能|可不可以|是不是|有没有|应该|可以|需要|一直|老是|总是|突然|了吗|吗|呢|吧|啊|呀|的|了|？|\?|！|!|，|,|。/g;
  var df = null;
  function docFreq(bg) {
    if (!df) df = {};
    if (!(bg in df)) { var n = 0; idx.forEach(function (e) { if (e._t.indexOf(bg) >= 0 || e._q.indexOf(bg) >= 0 || e._b.indexOf(bg) >= 0) n++; }); df[bg] = n; }
    return df[bg];
  }
  function exact(terms) {
    var list = [];
    idx.forEach(function (e) {
      var score = 0;
      for (var i = 0; i < terms.length; i++) {
        var t = terms[i], s = 0;
        if (e._id === t || e._id === 'q' + t.replace(/^q/, '').padStart(3, '0')) s += 100;
        if (e._t.indexOf(t) >= 0) s += 6;
        if (e._q.indexOf(t) >= 0) s += 6;
        if (e._b.indexOf(t) >= 0) s += 2 + Math.min(3, e._b.split(t).length - 2);
        if (!s) return; // 每个词都要搜到
        score += s;
      }
      list.push({ e: e, score: score });
    });
    return list;
  }
  function search(query) {
    var q = norm(query).trim();
    if (!q) return { list: [], terms: [] };
    var terms = q.split(/\s+/).filter(Boolean);
    var list = exact(terms);
    if (!list.length) {
      var t2 = q.replace(FILLER, ' ').split(/\s+/).filter(Boolean);
      if (t2.length && t2.join(' ') !== terms.join(' ')) { list = exact(t2); if (list.length) terms = t2; }
    }
    // 对上的少于 5 条：再按两字片段放宽补几条相近的，常见片段不算数
    if (list.length < 5) {
      var bg = [];
      q.replace(FILLER, ' ').split(/\s+/).filter(Boolean).forEach(function (w) { bigrams(w).forEach(function (b) { if (bg.indexOf(b) < 0) bg.push(b); }); });
      bg = bg.filter(function (b) { var n = docFreq(b); return n > 0 && n < idx.length * 0.4; });
      if (bg.length > 1) {
        var total = bg.reduce(function (a, b) { return a + Math.log(idx.length / docFreq(b)); }, 0);
        var have = list.map(function (x) { return x.e; });
        idx.forEach(function (e) {
          if (have.indexOf(e) >= 0) return;
          var w = 0, s = 0;
          bg.forEach(function (b) {
            var idf = Math.log(idx.length / docFreq(b));
            if (e._t.indexOf(b) >= 0 || e._q.indexOf(b) >= 0) { w += idf; s += idf * 3; } else if (e._b.indexOf(b) >= 0) { w += idf; s += idf; }
          });
          if (w >= total * 0.6) list.push({ e: e, score: s / 1000, loose: true });
        });
        if (list.some(function (x) { return x.loose; })) terms = terms.concat(bg);
      }
    }
    list.sort(function (a, b) { return b.score - a.score || (a.e.id < b.e.id ? -1 : 1); });
    return { list: list.slice(0, 40), terms: terms, loose: list.some(function (x) { return x.loose; }), exact: list.filter(function (x) { return !x.loose; }).length };
  }

  // 把文字里命中的词包上 <mark>（用 DOM 拼，不用 innerHTML）
  function highlight(el, text, terms) {
    var lower = norm(text), i = 0;
    while (i < text.length) {
      var best = -1, len = 0;
      terms.forEach(function (t) { var p = lower.indexOf(t, i); if (p >= 0 && (best < 0 || p < best)) { best = p; len = t.length; } });
      if (best < 0) { el.appendChild(document.createTextNode(text.slice(i))); break; }
      if (best > i) el.appendChild(document.createTextNode(text.slice(i, best)));
      var m = document.createElement('mark'); m.textContent = text.slice(best, best + len); el.appendChild(m);
      i = best + len;
    }
  }
  function snippet(e, terms) {
    var b = e.b, lower = e._b, p = -1;
    terms.forEach(function (t) { var x = lower.indexOf(t); if (x >= 0 && (p < 0 || x < p)) p = x; });
    if (p < 0) return '';
    var start = Math.max(0, p - 30), end = Math.min(b.length, p + 70);
    return (start > 0 ? '…' : '') + b.slice(start, end) + (end < b.length ? '…' : '');
  }
  function span(cls, text, terms) { var s = document.createElement('span'); s.className = cls; if (terms) highlight(s, text, terms); else s.textContent = text; return s; }

  function render(query) {
    var r = search(query);
    out.textContent = '';
    if (!query.trim()) { status.textContent = '在全书 ' + idx.length + ' 个问题里搜。'; return; }
    if (!r.list.length) { status.textContent = '没找到「' + query.trim() + '」。换个说法，或者少打几个字试试；也可以从目录找。'; return; }
    status.textContent = r.loose ? (r.exact ? '找到 ' + r.exact + ' 条，后面是相近的。' : '没有完全对上的，下面是相近的 ' + r.list.length + ' 条。') : '找到 ' + r.list.length + ' 条' + (r.list.length >= 40 ? '（只列前 40 条）' : '') + '。';
    r.list.forEach(function (x) {
      var e = x.e;
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = e.u;
      a.appendChild(span('r-q', e.id + '  ' + e.q, r.terms));
      a.appendChild(span('r-title', e.t, r.terms));
      var sn = snippet(e, r.terms);
      if (sn) a.appendChild(span('r-snip', sn, r.terms));
      a.appendChild(span('r-meta', '第 ' + e.s + ' 关 ' + e.sn + (e.r ? '，红线' : '')));
      li.appendChild(a);
      out.appendChild(li);
    });
  }

  var params = new URLSearchParams(location.search);
  input.value = params.get('q') || '';
  render(input.value);
  var timer = null;
  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      render(input.value);
      var u = new URL(location.href);
      if (input.value.trim()) u.searchParams.set('q', input.value.trim()); else u.searchParams.delete('q');
      history.replaceState(null, '', u);
    }, 120);
  });
  form.addEventListener('submit', function (ev) { ev.preventDefault(); clearTimeout(timer); render(input.value); });
  if (!input.value) input.focus();
})();
