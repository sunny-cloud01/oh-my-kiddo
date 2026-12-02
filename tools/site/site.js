// Oh My Kiddo 网站的小脚本：窄屏的目录抽屉；条目页四个视图（阅读视图 / registry.json / TRIAGE.md 速查 / STATUS.md 看板）的标签页；
// 以前分享出去的 stage-NN.html#Q005 转到每条自己的页面；打印前展开折起来的内容、四个视图全部打出来。
// 不联网，不存任何东西。关掉 JavaScript 也能读：抽屉退回成 #sidebar 锚点，四个视图从上到下全部显示。
(function () {
  'use strict';
  var root = document.documentElement;
  var page = document.body.getAttribute('data-page');

  // ---------- 旧链接：关卡页上的 #Q005 → q/Q005.html ----------
  if (page === 'stage' && /^#Q\d{3}$/.test(location.hash) && document.getElementById(location.hash.slice(1))) {
    location.replace('q/' + location.hash.slice(1) + '.html');
    return;
  }

  // ---------- 条目页：四个视图做成标签页 ----------
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tabs [role="tab"]'));
  function panelOf(t) { return document.getElementById(t.getAttribute('aria-controls')); }
  function select(t, opts) {
    opts = opts || {};
    tabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute('aria-selected', on ? 'true' : 'false');
      x.tabIndex = on ? 0 : -1;
      var p = panelOf(x);
      if (p) p.hidden = !on;
    });
    if (opts.focus) t.focus();
    if (opts.remember && history.replaceState) {
      var first = t === tabs[0];
      history.replaceState(null, '', location.pathname + location.search + (first ? '' : '#' + t.getAttribute('aria-controls')));
    }
  }
  if (tabs.length) {
    var start = tabs[0];
    tabs.forEach(function (t) { if (location.hash === '#' + t.getAttribute('aria-controls')) start = t; });
    select(start);
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t, { remember: true }); });
      t.addEventListener('keydown', function (ev) {
        var j = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : ev.key === 'Home' ? 0 : ev.key === 'End' ? tabs.length - 1 : null;
        if (j === null) return;
        ev.preventDefault();
        select(tabs[(j + tabs.length) % tabs.length], { focus: true, remember: true });
      });
    });
    // 页内链接跳到别的视图里的锚点时，先切到那个视图
    window.addEventListener('hashchange', function () {
      var id = decodeURIComponent(location.hash.slice(1));
      var el = id && document.getElementById(id);
      var p = el && el.closest && el.closest('[role="tabpanel"]');
      tabs.forEach(function (t) { if (panelOf(t) === p && p.hidden) select(t); });
    });
  }

  // ---------- 打印：四个视图全部打出来，展开折起来的内容，打完恢复 ----------
  var opened = [];
  window.addEventListener('beforeprint', function () {
    opened = [];
    document.querySelectorAll('details:not([open])').forEach(function (d) { d.open = true; opened.push(d); });
    document.querySelectorAll('[role="tabpanel"][hidden]').forEach(function (p) { p.hidden = false; p.setAttribute('data-was-hidden', ''); });
  });
  window.addEventListener('afterprint', function () {
    opened.forEach(function (d) { d.open = false; }); opened = [];
    document.querySelectorAll('[data-was-hidden]').forEach(function (p) { p.hidden = true; p.removeAttribute('data-was-hidden'); });
  });

  // ---------- 窄屏：目录抽屉 ----------
  var sidebar = document.getElementById('sidebar');
  var menu = document.querySelector('.tb-menu');
  var narrow = window.matchMedia('(max-width: 899px)');
  function keepVisible() {
    if (!sidebar) return;
    var cur = sidebar.querySelector('.nav-entries [aria-current="page"]') || sidebar.querySelector('.is-current') || sidebar.querySelector('[aria-current="page"]');
    if (!cur) return;
    var s = sidebar.getBoundingClientRect(), r = cur.getBoundingClientRect();
    if (r.top < s.top + 80 || r.bottom > s.bottom - 40) sidebar.scrollTop += r.top - s.top - s.height / 3;
  }
  function setOpen(open) {
    root.classList.toggle('nav-open', open);
    if (menu) menu.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      keepVisible();
      var first = sidebar && sidebar.querySelector('.nav-close');
      if (first) first.focus({ preventScroll: true });
    } else if (menu && narrow.matches) {
      menu.focus({ preventScroll: true });
    }
  }
  if (menu && sidebar) {
    menu.addEventListener('click', function (ev) { ev.preventDefault(); setOpen(!root.classList.contains('nav-open')); });
    document.querySelectorAll('.nav-close, .scrim').forEach(function (a) {
      a.addEventListener('click', function (ev) { ev.preventDefault(); setOpen(false); });
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && root.classList.contains('nav-open')) setOpen(false); });
    // 没有 JS 时「目录」链到 #sidebar；有 JS 时网址里带着 #sidebar 就直接打开抽屉
    if (location.hash === '#sidebar') { history.replaceState(null, '', location.pathname + location.search); setOpen(true); }
  }
  // 宽屏：左栏自己滚动，把当前关卡和条目滚进视野
  keepVisible();
})();
