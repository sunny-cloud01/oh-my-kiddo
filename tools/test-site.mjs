#!/usr/bin/env node
// 网站验收：逐字核对 site/ 和 Markdown，不过就退出码 1（别发布）。
//   node tools/build-site.mjs && node tools/test-site.mjs
//
// 查什么：
//   1. 每条已完成条目的每一段（问题、标题、红线说明、「怎么做」、每段原文、成本、家长经验、备注、依据、证据等级、依据类型、来源、复核、有效期、页脚）
//      网页上看得到的字 == Markdown 只去掉 **、链接写法和列表记号后的字，一个字都不差（不压空格）；
//   2. 每条红线条目（条数和 Markdown 里「> 红线：」行的条数一致）：每段原文都在、逐字；有「本条未经医生审核。」；顶部有 120 提示（TRIAGE.md「一、打 120」第一行 + README 的「香港 999……」原句）；
//   3. 去医院速查表每一行、共用数字每一格、免责声明全文逐字；
//   4. 每一页都有「不是医疗建议，未经医生审核；紧急情况打 120。」和免责声明链接；
//   5. 网页上没有漏出 Markdown（**、](Q、.md)）；站内链接和锚点都存在；
//   6. 不引外部脚本、样式、字体，不用 tel: 链接，不用 cookie；没有本机路径、邮箱；仓库链接只指向 oh-my-kiddo；
//   7. 一页一条（2026-12-02 版式）：q/Qxxx.html 是条目页，四个视图都在；registry.json 视图和题库逐字一样，
//      TRIAGE.md 视图的行数和速查表里「出自」这一条的行数一样；关卡页列出这一关的每一条并链到条目页。
// 这里刻意不复用构建脚本的解析，从 Markdown 另取一遍。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, REG, ENTRIES } from './lib.mjs';
import { NOTICE, HK, NOT_REVIEWED, GROUPS, REPO_URL, stageFile } from './build-site.mjs';

const SITE = path.join(ROOT, 'site');
const fails = [];
let passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else fails.push(msg); };
const read = (p) => fs.readFileSync(p, 'utf8');
if (!fs.existsSync(path.join(SITE, 'index.html'))) { console.error('✗ 先跑 node tools/build-site.mjs'); process.exit(1); }

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const visible = (html) => decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ''));
const strip = (s) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/<(https?:[^>]+)>/g, '$1');
const marks = (html, key) => [...html.matchAll(new RegExp(`<!--f:${key}-->([\\s\\S]*?)<!--/f-->`, 'g'))].map((m) => m[1]);
const show = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `\n      网页：…${JSON.stringify(a.slice(Math.max(0, i - 15), i + 25))}\n      原文：…${JSON.stringify(b.slice(Math.max(0, i - 15), i + 25))}`;
};
const same = (got, want, msg) => ok(got === want, got === want ? msg : msg + show(got, want));

const reg = JSON.parse(read(REG));
const done = reg.questions.filter((q) => q.status === '完成');
const pages = {};
const pageOf = (rel) => (pages[rel] ??= read(path.join(SITE, rel)));

// ---------- 1、2：条目 ----------
// 某个字段：第一行在「- 名：」后面，之后是缩进的行（中间可以有空行）
function field(L, name) {
  const i = L.findIndex((l) => l.startsWith(`- ${name}：`));
  if (i < 0) return null;
  const out = [L[i].slice(`- ${name}：`.length)];
  for (let j = i + 1; j < L.length; j++) {
    if (/^\s+\S/.test(L[j])) out.push(L[j].replace(/^\s*(?:[-*]|\d+\.)\s+/, '').replace(/^\s+/, ''));
    else if (L[j].trim() === '' && /^\s+\S/.test(L[j + 1] || '')) continue;
    else break;
  }
  return out.map(strip).join('');
}
function quotes(L) {
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const m = L[i].match(/^> 原文((?:（.*?）)?)：/);
    if (!m) continue;
    const lines = [(m[1] ? m[1] + '：' : '') + L[i].slice(m[0].length)];
    while (i + 1 < L.length && /^>( |$)/.test(L[i + 1]) && !/^> (原文(（.*?）)?：|本条不是|红线：)/.test(L[i + 1])) lines.push(L[++i].replace(/^> ?/, ''));
    out.push(lines.map((l) => strip(l.replace(/^- /, ''))).join(''));
  }
  return out;
}

const triMd = read(path.join(ROOT, 'TRIAGE.md'));
const first120 = (() => {
  const L = triMd.split('\n');
  const i = L.findIndex((l) => /^### 一、打 120/.test(l));
  return L.slice(i).find((l) => l.startsWith('| ') && !l.startsWith('| 情况')).split('|')[1].trim();
})();
const readme = read(path.join(ROOT, 'README.md'));
ok(readme.includes(HK), `README.md 里没有「${HK}」`);
const slogan = (readme.match(/<b>(.+?)<\/b>/) || [])[1];
ok(slogan && pageOf('index.html').includes(`<title>Oh My Kiddo：${slogan}</title>`), `首页标题和 README 的「${slogan}」对不上`);

// 分享卡片：每个正式页面都有 og 标签，图片是绝对地址，图本身存在且是 1280×640。
for (const rel of ['index.html', 'triage.html', 'about.html', 'search.html', 'stage-01.html', 'q/Q073.html', 'sources.html', 'status.html']) {
  const h = pageOf(rel);
  ok(h.includes('<meta property="og:image" content="https://sunny-cloud01.github.io/oh-my-kiddo/assets/og.png">'), `${rel}：没有 og:image`);
  ok(/<meta property="og:title" content="[^"]+">/.test(h) && /<meta property="og:description" content="[^"]+">/.test(h), `${rel}：og:title / og:description 缺了`);
  ok(h.includes('<meta name="twitter:card" content="summary_large_image">'), `${rel}：没有 twitter:card`);
}
{
  const png = fs.readFileSync(path.join(SITE, 'assets', 'og.png'));
  ok(png.readUInt32BE(16) === 1280 && png.readUInt32BE(20) === 640, 'assets/og.png 不是 1280×640');
}

let red = 0;
for (const q of done) {
  const md = read(path.join(ENTRIES, `${q.id}.md`));
  const L = md.split('\n');
  const rel = `q/${q.id}.html`;
  if (!fs.existsSync(path.join(SITE, rel))) { fails.push(`${q.id}：没有 ${rel}`); continue; }
  const html = pageOf(rel);
  const art = (html.match(new RegExp(`<article class="entry[^"]*" id="${q.id}"[\\s\\S]*?</article>`)) || [])[0];
  if (!art) { fails.push(`${q.id}：${rel} 里没有这一条`); continue; }
  const one = (name) => {
    const m = marks(art, `${q.id}:${name}`);
    ok(m.length === 1, `${q.id}：「${name}」在网页上出现 ${m.length} 次，应为 1 次`);
    return m.length ? visible(m[0]) : '';
  };
  same(one('问题'), q.q, `${q.id}：问题和 registry.json 不一样`);
  same(one('标题'), strip(md.match(/^### (.+)$/m)[1]), `${q.id}：标题不逐字`);
  for (const name of ['怎么做', '成本', '备注', '依据', '依据类型', '家长经验（C）', '有效期']) {
    const want = field(L, name);
    if (want === null) { ok(marks(art, `${q.id}:${name}`).length === 0, `${q.id}：Markdown 没有「${name}」，网页却有`); continue; }
    same(one(name), want, `${q.id}：「${name}」不逐字`);
  }
  // 来源（2026-12-07 起）：网址不单列，挂在它前面那段字上（标题或「附件 1」）。拿掉网址后逐字比；链接按原文网址的顺序一个不少，
  // 挂链接的字要在它那个网址前面那一段里；找不出字挂的才显示短网址
  {
    const m = marks(art, `${q.id}:来源`);
    ok(m.length === 1, `${q.id}：「来源」在网页上出现 ${m.length} 次，应为 1 次`);
    const raw = (L.find((l) => l.startsWith('- 来源：')) || '').slice('- 来源：'.length);
    const urls = [...raw.matchAll(/<(https?:[^>]+)>/g)];
    const hrefs = [];
    const html = (m[0] || '').replace(/<a class="src-a" href="([^"]+)" title="([^"]+)">([^<]*)<\/a>|<a class="url" href="([^"]+)" title="([^"]+)" data-full>([^<]*)<\/a>/g, (_, h1, t1, x1, h2, t2, x2) => {
      const u = decode(h1 || h2), t = decode(x1 || x2);
      ok(decode(t1 || t2) === u, `${q.id}：来源链接的 title 和 href 不一样`);
      const k = hrefs.length;
      hrefs.push(u);
      const seg = urls[k] ? raw.slice(k ? urls[k - 1].index + urls[k - 1][0].length : 0, urls[k].index) : '';
      if (h1) { ok(seg.includes(t), `${q.id}：来源链接的字「${t}」不在它那个网址前面`); return x1; }
      const bare = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
      ok(bare.startsWith(t.replace(/….*$/s, '')) && t.length <= bare.length, `${q.id}：短网址「${t}」不是从 ${u} 截出来的`);
      return '';
    });
    ok(JSON.stringify(hrefs) === JSON.stringify(urls.map((x) => x[1])), `${q.id}：来源的链接和原文的网址对不上（少了、多了或顺序不对）`);
    same(visible(html).replace(/\s+(?=[；]|$)/g, ''), strip(raw.replace(/\s*<https?:[^>]+>/g, '')), `${q.id}：「来源」不逐字（拿掉网址后）`);
    // 括号里的分号不算（这里另写一遍，不用 lib 的 splitSources）
    const n = [...field(L, '来源')].reduce((a, c) => { if (c === '（' || c === '(') a.d++; else if ((c === '）' || c === ')') && a.d) a.d--; else if (c === '；' && !a.d) a.n++; return a; }, { d: 0, n: 1 }).n;
    ok(new RegExp(`（${n} 条来源）`).test(art) && art.includes(`data-count="${n}"`), `${q.id}：「依据和来源」写的条数不是 ${n}`);
  }
  // 标题下的标签：从 <!-- 成本标签 --> 换算（这里另写一遍对照表，不用构建脚本的）
  {
    const MAP = { 钱: { 0: '不花钱', 少: '花钱少', 多: '花钱多' }, 时间: { 少: '省时间', 中: '要花点时间', 多: '费时间' }, 毅力: { 否: '不用毅力', 些: '要一点毅力', 是: '要毅力' }, 收益: { 大: '收益大', 中: '收益中', 小: '收益小' }, 口径: { 死亡率: '按死亡率算', 金钱: '按金钱算', 时间: '按时间算', 自由: '按自由算', 待定: '' } };
    const kv = Object.fromEntries((md.match(/<!-- 成本标签: (.*?) -->/) || [, ''])[1].split(/\s+/).filter(Boolean).map((x) => x.split('=')));
    const want = ['钱', '时间', '毅力', '收益', '口径'].map((k) => MAP[k][kv[k]]).filter((x) => x !== '');
    ok(!want.includes(undefined), `${q.id}：成本标签有不认识的值`);
    const got = [...art.matchAll(/<li class="badge tag" data-tag="[^"]+"[^>]*>([^<]*)<\/li>/g)].map((x) => x[1]);
    same(got.join('、'), want.join('、'), `${q.id}：标题下的成本标签和 <!-- 成本标签 --> 对不上`);
    const layersGot = [...art.matchAll(/<li class="badge layer[^"]*">([^<]*)<\/li>/g)].map((x) => x[1]).join('、');
    same(layersGot, q.layers.split('').map((l) => ({ '①': '红线', '②': '原则', '③': '经验' })[l]).join('、'), `${q.id}：层的标签不对`);
    ok(new RegExp(`<span class="badge grade grade-${field(L, '证据等级').trim()[0]}"`).test(art), `${q.id}：证据等级标签不对`);
  }
  same(one('证据等级'), field(L, '证据等级').trim(), `${q.id}：证据等级（含括号说明）不逐字`);
  same(one('复核'), field(L, '复核').trim(), `${q.id}：复核日期不对`);
  same(one('页脚'), strip(md.match(/^> (本条不是.*)$/m)[1]), `${q.id}：页脚免责行不逐字`);
  const qs = quotes(L);
  const got = qs.map((_, i) => marks(art, `${q.id}:原文${i + 1}`).map(visible)[0]);
  ok(marks(art, `${q.id}:原文\\d+`).length === qs.length, `${q.id}：原文块 ${marks(art, `${q.id}:原文\\d+`).length} 段，Markdown 有 ${qs.length} 段`);
  qs.forEach((want, i) => same(got[i] ?? '', want, `${q.id}：第 ${i + 1} 段原文不逐字`));
  if (q.layers.includes('①')) {
    red++;
    ok(qs.length > 0, `${q.id}：红线条目没有原文`);
    same(one('红线'), '红线：' + strip(md.match(/^> 红线：(.+)$/m)[1]), `${q.id}：红线说明行不逐字`);
    same(one('未经医生审核'), NOT_REVIEWED, `${q.id}：缺「${NOT_REVIEWED}」`);
    const tip = art.match(/<p class="call120">[\s\S]*?<\/p>/);
    ok(!!tip, `${q.id}：红线条目顶上没有 120 提示`);
    if (tip) {
      same(visible((tip[0].match(/<span data-120>([\s\S]*?)<\/span>/) || [])[1] || ''), first120, `${q.id}：120 提示和 TRIAGE.md「一、打 120」第一行不一样`);
      same(visible((tip[0].match(/<span data-hk>([\s\S]*?)<\/span>/) || [])[1] || ''), HK, `${q.id}：120 提示里的「${HK}」不对`);
      ok(art.indexOf(tip[0]) < art.indexOf(`<!--f:${q.id}:怎么做-->`), `${q.id}：120 提示应在「怎么做」前面`);
      ok(!/href="tel:/i.test(tip[0]), `${q.id}：120 提示不能是 tel: 链接`);
    }
  } else {
    ok(!/class="call120"/.test(art), `${q.id}：不是红线条目，却有 120 提示`);
  }
}
const redWant = done.filter((q) => /^> 红线：/m.test(read(path.join(ENTRIES, `${q.id}.md`)))).length;
ok(red === redWant, `红线条目 ${red} 条，Markdown 里有「> 红线：」的是 ${redWant} 条`);
// 每条一页：q/ 里每页正好一条；关卡页列出这一关的每一条，行的锚点就是编号（以前分享的 stage-NN.html#Qxxx 还能落到这一行），链到条目页
for (const q of done) {
  const n = (pageOf(`q/${q.id}.html`).match(/<article class="entry/g) || []).length;
  ok(n === 1, `q/${q.id}.html 里有 ${n} 条，应为 1 条`);
  ok(new RegExp(`<li id="${q.id}"><a class="q-card" href="q/${q.id}.html">`).test(pageOf(stageFile(q.stage))), `${stageFile(q.stage)} 没列出 ${q.id}，或者没链到 q/${q.id}.html`);
}
for (const n of Object.keys(reg.stages)) {
  const rows = (pageOf(stageFile(Number(n))).match(/<li id="Q\d{3}"><a class="q-card"/g) || []).length;
  ok(rows === done.filter((q) => q.stage === Number(n)).length, `${stageFile(Number(n))} 列了 ${rows} 条，题库里这一关有 ${done.filter((q) => q.stage === Number(n)).length} 条`);
}
// 四个视图：registry.json 视图和题库这一行逐字一样；TRIAGE.md 视图列的是速查表里「出自」这一条的行
{
  const triRows = [];
  let lvl = null;
  for (const line of triMd.split('\n')) {
    if (/^### [一二三四]、/.test(line)) { lvl = line; continue; }
    if (line.startsWith('## ')) lvl = null;
    if (!lvl || !line.startsWith('| ') || /^\|\s*情况\s*\|/.test(line)) continue;
    const c = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
    if (c[1]) triRows.push(c[1]);
  }
  for (const q of done) {
    const h = pageOf(`q/${q.id}.html`);
    for (const k of ['read', 'json', 'triage', 'status']) ok(h.includes(`id="panel-${k}" role="tabpanel"`) && h.includes(`id="tab-${k}"`), `q/${q.id}.html：缺「${k}」视图`);
    const json = (h.match(/<section class="panel" id="panel-json"[\s\S]*?<pre class="code"><code>([\s\S]*?)<\/code><\/pre>/) || [])[1];
    same(decode(json || ''), JSON.stringify(reg.questions.find((x) => x.id === q.id), null, 2), `q/${q.id}.html：registry.json 视图和题库不一样`);
    const panel = (h.match(/<section class="panel" id="panel-triage"[\s\S]*?<\/section>/) || [''])[0];
    const want = triRows.filter((f) => new RegExp(`\\b${q.id}\\b`).test(f)).length;
    ok((panel.match(/<tr><td><span class="lv /g) || []).length === want, `q/${q.id}.html：TRIAGE.md 视图应列 ${want} 行`);
  }
}
ok(GROUPS.flatMap((g) => g.stages).sort((a, b) => a - b).join() === Object.keys(reg.stages).map(Number).sort((a, b) => a - b).join(), '4 类没正好盖住 16 关');
ok(read(path.join(SITE, 'assets', 'site.js')).includes("location.replace('q/'"), 'site.js：旧链接 stage-NN.html#Qxxx 没转到条目页');
{
  const css = read(path.join(SITE, 'assets', 'site.css'));
  const rule = (sel) => (css.match(new RegExp('(^|\\n)' + sel.replace(/\./g, '\\.') + ' \\{([^}]*)\\}')) || [])[2] || '';
  ok(!/max-width/.test(rule('.grid')) && !/max-width/.test(rule('.main')), 'site.css：三栏又被限宽了（要铺满整屏）');
  ok(!/nowrap/.test(rule('.t-from')), 'site.css：「出自」一格不许 nowrap，十几个编号会把「情况」挤成竖缝');
}

// ---------- 3：速查表、免责声明 ----------
{
  const rows = [], nums = [];
  let sec = null, inLv = false;
  for (const line of triMd.split('\n')) {
    if (line.startsWith('## ')) { sec = line.slice(3).trim(); inLv = false; continue; }
    if (/^### [一二三四]、/.test(line)) { inLv = true; continue; }
    if (!line.startsWith('| ') || /^\|\s*(情况|数字)\s*\|/.test(line) || line.startsWith('|---')) continue;
    const c = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
    if (sec === '共用数字') { nums.push(...c.map(strip)); continue; }
    if (!inLv) continue;
    if (/^\*\*[^*]+\*\*$/.test(c[0]) && !c[1]) continue;
    rows.push(strip(c[0]));
  }
  const html = pageOf('triage.html');
  const gotRows = marks(html, 'TRIAGE:row').map(visible);
  ok(gotRows.length === rows.length, `速查表 ${gotRows.length} 行，TRIAGE.md 有 ${rows.length} 行`);
  rows.forEach((r, i) => same(gotRows[i] ?? '', r, `速查表第 ${i + 1} 行不逐字`));
  const gotNums = marks(html, 'TRIAGE:num').map(visible);
  ok(gotNums.length === nums.length, `共用数字 ${gotNums.length} 格，TRIAGE.md 有 ${nums.length} 格`);
  nums.forEach((r, i) => same(gotNums[i] ?? '', r, `共用数字第 ${i + 1} 格不逐字`));
  for (const line of triMd.split('\n').filter((l) => /^(这张表汇总|拿不准是哪种|在家观察的，一出现|下面几处|发现这张表)/.test(l) || l.startsWith('- '))) {
    ok(visible(html).includes(strip(line.replace(/^- /, ''))), `速查页缺这一段：${line.slice(0, 20)}…`);
  }
}
{
  const disc = read(path.join(ROOT, 'DISCLAIMER.md')).split('\n').filter((l) => l.trim() && !/^# /.test(l))
    .map((l) => strip(l.replace(/^#{2,4} /, '').replace(/^\s*[-*] /, ''))).join('');
  const m = marks(pageOf('about.html'), 'DISCLAIMER:all');
  ok(m.length === 1, '关于页没有免责声明全文');
  if (m.length) same(visible(m[0]).replace(/\n/g, ''), disc, '免责声明不逐字');
  ok(/id="disclaimer"/.test(pageOf('about.html')), '关于页没有 #disclaimer 锚点');
}

// ---------- 4、5、6：每一页 ----------
const htmlFiles = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p); else htmlFiles.push(path.relative(SITE, p));
  }
})(SITE);
const ids = {};
const idsOf = (rel) => (ids[rel] ??= new Set([...pageOf(rel).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
for (const rel of htmlFiles) {
  const s = read(path.join(SITE, rel));
  if (/\.(js|css|svg)$/.test(rel)) {
    ok(!/https?:\/\/(?!creativecommons\.org|www\.w3\.org\/2000\/svg)/.test(s.replace(/\/\/.*$/gm, '')) || rel === 'search-index.js', `${rel}：引用了外部地址`);
    ok(!/document\.cookie|localStorage|sessionStorage|navigator\.sendBeacon|fetch\(|XMLHttpRequest/.test(s), `${rel}：用了 cookie、存储或联网`);
    ok(!/@import|url\(\s*['"]?https?:/.test(s), `${rel}：CSS 引了外部资源`);
    continue;
  }
  if (!rel.endsWith('.html')) continue;
  const v = visible(s.replace(/<script[\s\S]*?<\/script>/g, ''));
  ok(s.includes(`<span data-notice>${NOTICE}</span>`), `${rel}：没有「${NOTICE}」`);
  ok(/href="(\.\.\/)?about\.html#disclaimer"/.test(s), `${rel}：没有免责声明链接`);
  ok(!v.includes('**') && !/\]\(/.test(v) && !/\.md\)/.test(v) && !/\[Q\d{3}\]/.test(v), `${rel}：网页上漏出了 Markdown 记号`);
  ok(!/\]\(Q\d{3}|\*\*/.test(s.replace(/<script[\s\S]*?<\/script>/g, '')), `${rel}：HTML 里有 Markdown 记号`);
  ok(!/<script[^>]+src="https?:/i.test(s) && !/<link[^>]+rel="stylesheet"[^>]+href="https?:/i.test(s), `${rel}：引了外部脚本或样式`);
  ok(!/href="tel:/i.test(s), `${rel}：有 tel: 链接`);
  ok(!/<iframe|<img[^>]+src="https?:/i.test(s), `${rel}：嵌了外部内容`);
  for (const m of s.matchAll(/github\.com\/([\w-]+)\/([\w-]+)/g)) {
    if (m[1] === 'sunny-cloud01') ok(m[2] === 'oh-my-kiddo', `${rel}：仓库链接应指向 oh-my-kiddo，现在是 ${m[2]}`);
  }
  ok(!/\/Users\/|57block|[\w.+-]+@[\w-]+\.[\w.]+/.test(s.replace(/noreply@[\w.]+/g, '')), `${rel}：出现了本机路径或邮箱`);
  // 站内链接和锚点
  for (const m of s.matchAll(/href="([^"]+)"/g)) {
    const h = decode(m[1]);
    if (/^(https?:|mailto:)/.test(h)) continue;
    const [p, frag] = h.split('#');
    const target = p ? path.normalize(path.join(path.dirname(rel), p)) : rel;
    if (!fs.existsSync(path.join(SITE, target))) { fails.push(`${rel}：链接 ${h} 指向的文件不存在`); continue; }
    if (frag && target.endsWith('.html')) ok(idsOf(target).has(decodeURIComponent(frag)), `${rel}：链接 ${h} 的锚点不存在`);
  }
  for (const m of s.matchAll(/src="([^"]+)"/g)) ok(fs.existsSync(path.join(SITE, path.dirname(rel), m[1])), `${rel}：${m[1]} 不存在`);
}
ok(read(path.join(SITE, 'search-index.js')).startsWith('// 生成物'), 'search-index.js 不对');
ok(JSON.parse(read(path.join(SITE, 'search-index.js')).replace(/^\/\/.*\n/, '').replace(/^window\.YW_INDEX=/, '').replace(/;\s*$/, '')).length === done.length, '搜索索引条数不对');

console.log(`${fails.length ? '✗' : '✓'} 网站检查：通过 ${passed} 项${fails.length ? `，没过 ${fails.length} 项：` : ''}`);
for (const f of fails.slice(0, 60)) console.log('  - ' + f);
if (fails.length > 60) console.log(`  …还有 ${fails.length - 60} 项`);
process.exit(fails.length ? 1 : 0);
