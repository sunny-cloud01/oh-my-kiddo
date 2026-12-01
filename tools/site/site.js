// Oh My Kiddo 网站的小脚本：窄屏的目录抽屉；目录里标出正在读的条目；打印前展开「依据和来源」。
// 不联网，不存任何东西。关掉 JavaScript 也能读：抽屉退回成 #sidebar 锚点，内容全部在页面里。
(function () {
  'use strict';
  var body = document.documentElement;
  var sidebar = document.getElementById('sidebar');
  var menu = document.querySelector('.mbar-menu');

  // ---------- 打印：展开折起来的依据和来源，打完恢复 ----------
  var opened = [];
  window.addEventListener('beforeprint', function () {
    opened = [];
    document.querySelectorAll('details:not([open])').forEach(function (d) { d.open = true; opened.push(d); });
  });
  window.addEventListener('afterprint', function () { opened.forEach(function (d) { d.open = false; }); opened = []; });

  // 链接的锚点落在折起来的依据里时，打开它
  function openTarget() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!id || id === 'sidebar') return;
    var el = document.getElementById(id);
    if (el && el.closest) { var d = el.closest('details'); if (d) d.open = true; }
  }
  window.addEventListener('hashchange', openTarget);
  openTarget();

  // ---------- 窄屏：目录抽屉 ----------
  var narrow = window.matchMedia('(max-width: 900px)');
  function setOpen(open) {
    body.classList.toggle('nav-open', open);
    if (menu) menu.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      revealCurrent();
      var first = sidebar && sidebar.querySelector('.sb-close');
      if (first) first.focus({ preventScroll: true });
    } else if (menu && narrow.matches) {
      menu.focus({ preventScroll: true });
    }
  }
  if (menu && sidebar) {
    menu.addEventListener('click', function (ev) { ev.preventDefault(); setOpen(!body.classList.contains('nav-open')); });
    document.querySelectorAll('.sb-close, .scrim').forEach(function (a) {
      a.addEventListener('click', function (ev) { ev.preventDefault(); setOpen(false); });
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && body.classList.contains('nav-open')) setOpen(false); });
    // 在抽屉里点了本页的条目，收起抽屉
    sidebar.addEventListener('click', function (ev) {
      var a = ev.target.closest && ev.target.closest('a[href^="#"]');
      if (a && narrow.matches && !a.classList.contains('sb-close')) setOpen(false);
    });
    // 没有 JS 时「目录」链到页尾的目录；有 JS 时网址里带着 #sidebar 就直接打开抽屉
    if (location.hash === '#sidebar') { history.replaceState(null, '', location.pathname + location.search); setOpen(true); }
  }

  // ---------- 目录：把当前关卡滚进视野，标出正在读的条目 ----------
  function keepVisible(el) {
    if (!sidebar || !el) return;
    var s = sidebar.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < s.top + 80 || r.bottom > s.bottom - 40) sidebar.scrollTop += r.top - s.top - s.height / 3;
  }
  function revealCurrent() {
    if (!sidebar) return;
    keepVisible(sidebar.querySelector('.toc-entries a[aria-current="true"]') || sidebar.querySelector('.is-current'));
  }
  revealCurrent();

  // 正在读的条目：顶端已经过了屏幕上方三分之一的最后一条
  if (!sidebar) return;
  var links = {};
  sidebar.querySelectorAll('[data-spy]').forEach(function (a) { links[a.getAttribute('data-spy')] = a; });
  var articles = Array.prototype.slice.call(document.querySelectorAll('article.entry'));
  if (!articles.length) return;
  var active = null, ticking = false;
  function spy() {
    ticking = false;
    var line = window.innerHeight * 0.33, cur = articles[0];
    for (var i = 0; i < articles.length; i++) { if (articles[i].getBoundingClientRect().top <= line) cur = articles[i]; else break; }
    var a = links[cur.id];
    if (!a || a === active) return;
    if (active) active.removeAttribute('aria-current');
    a.setAttribute('aria-current', 'true');
    active = a;
    if (!narrow.matches) keepVisible(a);
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
  window.addEventListener('hashchange', function () { requestAnimationFrame(spy); });
  window.addEventListener('load', spy);
  spy();
})();
