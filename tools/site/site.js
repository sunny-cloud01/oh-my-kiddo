// 养娃不慌网站的小脚本：目录里标出正在读的条目；打印前展开「依据和来源」。不联网，不存任何东西。
(function () {
  'use strict';
  // 打印：把折起来的依据和来源都打开，打完恢复
  var opened = [];
  window.addEventListener('beforeprint', function () {
    opened = [];
    document.querySelectorAll('details:not([open])').forEach(function (d) { d.open = true; opened.push(d); });
  });
  window.addEventListener('afterprint', function () { opened.forEach(function (d) { d.open = false; }); opened = []; });

  // 从别处链到某一条时，如果锚点落在折起来的依据里，打开它
  function openTarget() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    var el = document.getElementById(id);
    if (el && el.closest) { var d = el.closest('details'); if (d) d.open = true; }
  }
  window.addEventListener('hashchange', openTarget);
  openTarget();

  // 侧栏：标出正在读的条目，并把当前关卡滚进视野
  var toc = document.querySelector('.toc');
  if (!toc) return;
  var cur = toc.querySelector('.is-current');
  if (cur && cur.scrollIntoView) {
    var r = cur.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) toc.scrollTop = cur.offsetTop - 80;
  }
  if (!('IntersectionObserver' in window)) return;
  var links = {};
  toc.querySelectorAll('[data-spy]').forEach(function (a) { links[a.getAttribute('data-spy')] = a; });
  var active = null;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      var a = links[e.target.id];
      if (!a || a === active) return;
      if (active) active.removeAttribute('aria-current');
      a.setAttribute('aria-current', 'true');
      active = a;
    });
  }, { rootMargin: '0px 0px -70% 0px' });
  document.querySelectorAll('article.entry').forEach(function (el) { io.observe(el); });
})();
