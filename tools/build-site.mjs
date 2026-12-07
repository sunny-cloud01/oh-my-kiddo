#!/usr/bin/env node
// 把书变成静态网站，放进 site/（构建产物，不进仓库；GitHub Pages 用 .github/workflows/pages.yml 发布）。
//
//   node tools/build-site.mjs        生成 site/
//   node tools/test-site.mjs         逐字核对网站和 Markdown（不过就别发布）
//   python3 -m http.server 8790 -d site    本地预览
//
// 规矩：Markdown 是唯一真源，网站只换排版、不改字（标题、「怎么做」、红线说明、原文、速查表、免责声明都逐字照搬）；
// 只用 Node 自带模块；不联网；页面不引外部字体、脚本、统计，不写 cookie。
// 网址：每条一页 q/Q005.html（也是永久链接）；第 N 关是 stage-NN.html，列出这一关的问题（行的锚点 #Q005 留着，
// 以前分享出去的 stage-NN.html#Q005 由 site.js 转到 q/Q005.html）。
// 版式（2026-12-02 维护者给的稿子）：顶栏（品牌、版本、搜索、GitHub、贡献）+ 左栏目录（仓库文件、全书目录）
// + 中间正文（条目页有 阅读视图 / registry.json / TRIAGE.md 速查 / STATUS.md 看板 四个视图）+ 右栏元数据。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, REG, ENTRIES, lintEntry, EVIDENCE_TYPES, splitSources } from './lib.mjs';

export const REPO_URL = 'https://github.com/sunny-cloud01/oh-my-kiddo';
// 网站发布地址，分享卡片（og:url、og:image）要用绝对地址。
export const SITE_URL = 'https://sunny-cloud01.github.io/oh-my-kiddo/';
export const OUT = path.join(ROOT, 'site');
export const NOTICE = '不是医疗建议，未经医生审核；紧急情况打 120。';
export const HK = '香港 999、台湾 119、海外打当地急救电话';
export const NOT_REVIEWED = '本条未经医生审核。';
// 分组：书的关卡怎么在目录里归类。0 到 1 岁新增的第 17–19 关放在最前面（T19）；
// 0 到 1 岁其他条目在原来的关卡里，靠条目上的年龄标签区分。
export const GROUPS = [
  { name: '刚出生', stages: [17, 18, 19] },
  { name: '生病了', stages: [1, 2, 3, 4, 5, 6, 7] },
  { name: '吃睡拉撒', stages: [8, 9, 10, 14] },
  { name: '安全和长大', stages: [11, 12, 13] },
  { name: '情绪和爸妈', stages: [15, 16] },
];
const LAYER = { '①': '红线', '②': '原则', '③': '经验' };
// 应用标签 → 年龄、紧急程度、同题（问题为核心改版，T18、T19）
export const URG_BADGES = { 马上: '马上关注', 今天: '及时处理', 平时: null };
export function ageName(lo, hi) {
  if (hi <= 12) return lo === 0 ? '不满 1 岁' : `${lo} 到 ${hi} 个月`;
  if (lo >= 12) return lo === 12 && hi === 36 ? '1 到 3 岁' : `${lo} 到 ${hi} 个月`;
  return lo === 0 && hi === 36 ? '0 到 3 岁' : `${lo} 到 ${hi} 个月`;
}
export function appTags(text, id = '') {
  const line = (text.match(/^<!-- 应用: (.*) -->$/m) || [])[1];
  if (!line) die(`${id}：没有应用标签`);
  const kv = Object.fromEntries(line.split(/\s+/).filter(Boolean).map((x) => x.split('=')));
  const m = /^(\d+)-(\d+)$/.exec(kv['月龄'] || '');
  if (!m) die(`${id}：月龄标签读不出来`);
  if (!(kv['紧急'] in URG_BADGES)) die(`${id}：紧急程度「${kv['紧急']}」不认识`);
  return { age: ageName(Number(m[1]), Number(m[2])), urg: kv['紧急'], group: kv['同题'] || null };
}

const read = (p) => fs.readFileSync(p, 'utf8');
const die = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const pad = (n) => String(n).padStart(2, '0');
export const stageFile = (n) => `stage-${pad(n)}.html`;
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- 行内（粗体里的链接已处理） ----------
const INLINE_RE = /\*\*([^*]+)\*\*|\[(Q\d{3})\]\((?:\.\.\/|\.\/)?(?:entries\/)?Q\d{3}\.md\)|<(https?:[^>]+)>|\[([^\]]+)\]\(([^)]+)\)|`([^`\n]+)`/g;
export function inline(s) {
  const out = [];
  const re = new RegExp(INLINE_RE.source, 'g');
  let i = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > i) out.push({ t: 'text', v: s.slice(i, m.index) });
    if (m[1] !== undefined) {
      for (const n of inline(m[1])) out.push(n.t === 'text' ? { t: 'bold', v: n.v } : { ...n, b: true });
    } else if (m[2]) out.push({ t: 'ref', id: m[2] });
    else if (m[3]) out.push({ t: 'url', v: m[3] });
    else if (m[6] !== undefined) out.push({ t: 'code', v: m[6] });
    else out.push({ t: 'link', v: m[4], href: m[5] });
    i = re.lastIndex;
  }
  if (i < s.length) out.push({ t: 'text', v: s.slice(i) });
  return out;
}
// 去掉 Markdown 标记后的纯文本（测试和搜索用）
export const stripMd = (s) => s.replace(/`([^`\n]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[(Q\d{3})\]\([^)]*\)/g, '$1').replace(/<(https?:[^>]+)>/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');

function listTree(lines) {
  const root = { kids: [] };
  const stack = [{ ind: -1, node: root }];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const m = raw.match(/^(\s*)(?:([-*])|(\d+)\.)\s+(.*)$/);
    if (!m) {
      const last = stack[stack.length - 1].node;
      last.text = (last.text || '') + '\n' + raw.trim();
      continue;
    }
    const ind = m[1].length;
    while (stack[stack.length - 1].ind >= ind) stack.pop();
    const node = { text: m[4], n: m[3] || null, kids: [] };
    stack[stack.length - 1].node.kids.push(node);
    stack.push({ ind, node });
  }
  const conv = (n) => {
    const b = { c: inline(n.text), n: n.n };
    if (n.kids.length) { b.items = n.kids.map(conv); b.ordered = n.kids.every((k) => k.n); }
    return b;
  };
  return { items: root.kids.map(conv), ordered: root.kids.length > 0 && root.kids.every((k) => k.n) };
}

// ---------- 条目 ----------
const FIELD_RE = /^- (成本|怎么做|依据|证据等级|依据类型|来源|复核|有效期|备注|家长经验（C）)：(.*)$/;

// 原文块：「> 原文：」或「> 原文（标注）：」开头，后面以「> 」或单独的「>」接续（Q083 的表格那段中间有空的「>」行，出处在最后一行）
export function quoteBlocks(text) {
  const L = text.split('\n');
  const out = [];
  for (let i = 0; i < L.length; i++) {
    // 也可能带标注：「> 原文（幼儿期，……）：」（Q087），标注留在块里一起显示
    const m = L[i].match(/^> 原文((?:（.*?）)?)：/);
    if (!m) continue;
    let raw = (m[1] ? m[1] + '：' : '') + L[i].slice(m[0].length);
    while (i + 1 < L.length && /^>( |$)/.test(L[i + 1]) && !/^> (原文(（.*?）)?：|本条不是|红线：)/.test(L[i + 1])) raw += '\n' + L[++i].replace(/^> ?/, '');
    out.push(raw);
  }
  return out;
}

export function fieldLines(text, name) {
  const L = text.split('\n');
  const i = L.findIndex((l) => l.startsWith(`- ${name}：`));
  if (i < 0) return null;
  const lines = [L[i].slice(`- ${name}：`.length)];
  for (let j = i + 1; j < L.length; j++) {
    if (/^\s+\S/.test(L[j])) lines.push(L[j]);
    else if (L[j].trim() === '' && /^\s+\S/.test(L[j + 1] || '')) continue;
    else break;
  }
  return lines;
}

export function parseEntry(q, text) {
  const fields = {};
  for (const name of ['成本', '怎么做', '依据', '证据等级', '依据类型', '来源', '复核', '有效期', '备注', '家长经验（C）']) {
    const f = fieldLines(text, name);
    if (f) fields[name] = f;
  }
  for (const k of ['成本', '怎么做', '依据', '证据等级', '依据类型', '来源', '复核', '备注']) if (!fields[k]) die(`${q.id}：解析不出「${k}」`);
  const title = (text.match(/^### (.+)$/m) || [])[1];
  if (!title) die(`${q.id}：没有 ### 标题`);
  const layers = q.layers.split('');
  const isRed = layers.includes('①');
  const evRaw = fields['证据等级'][0].trim();
  const grade = evRaw.slice(0, 1);
  if (!'ABC'.includes(grade)) die(`${q.id}：证据等级不是 A/B/C`);
  const types = fields['依据类型'][0].split('、').map((x) => x.trim());
  if (!types.every((x) => EVIDENCE_TYPES.includes(x))) die(`${q.id}：依据类型不认识：${types.join('、')}`);
  const footer = (text.match(/^> (本条不是.*)$/m) || [])[1];
  if (!footer) die(`${q.id}：没有页脚免责行`);
  const redNote = (text.match(/^> 红线：(.+)$/m) || [])[1] || null;
  const quotes = quoteBlocks(text);
  if (isRed) {
    if (!redNote) die(`${q.id}：红线条目缺「> 红线：」`);
    if (!quotes.length) die(`${q.id}：红线条目没有原文块`);
    if (!new RegExp(`^${NOT_REVIEWED}$`, 'm').test(text)) die(`${q.id}：红线条目缺单独一行「${NOT_REVIEWED}」`);
  }
  // 正文里出现、上面没处理到的行，宁可报错也不悄悄丢字
  const known = /^(### |<!--|- (成本|怎么做|依据|证据等级|依据类型|来源|复核|有效期|备注|家长经验（C）)：|> (原文：|红线：|本条不是)|>( |$)|\s+\S|$)/;
  for (const line of text.split('\n')) if (!known.test(line) && line !== NOT_REVIEWED) die(`${q.id}：不认识的行「${line.slice(0, 30)}…」`);
  // 引用行（「>」开头）都要有去处：红线说明、页脚，或者某个原文块；漏一行就停
  const qLines = text.split('\n').filter((l) => /^>( |$)/.test(l));
  const placed = qLines.filter((l) => /^> (红线：|本条不是)/.test(l)).length + quotes.reduce((a, x) => a + x.split('\n').length, 0);
  if (placed !== qLines.length) die(`${q.id}：有 ${qLines.length - placed} 行引用没进任何原文块`);
  const tree = (k) => ({ lead: inline(fields[k][0]), ...listTree(fields[k].slice(1)) });
  return {
    id: q.id, q: q.q, stage: q.stage, layers, isRed, title, titleC: inline(title), redNote, quotes,
    plain: tree('怎么做'), basis: tree('依据'), notes: tree('备注'),
    cost: inline(fields['成本'].join('')), costRaw: fields['成本'].join(''), tags: costBadges(text, q.id), ...appTags(text, q.id),
    grade, gradeRaw: evRaw, gradeNote: evRaw.slice(1), types: fields['依据类型'][0],
    sources: splitSources(fields['来源'][0]),
    reviewed: fields['复核'][0].trim(),
    validity: fields['有效期']?.[0] || null,
    experience: fields['家长经验（C）'] ? tree('家长经验（C）') : null,
    footer,
    refs: [...new Set([...text.matchAll(/\[(Q\d{3})\]\((?:\.\.\/|\.\/)?(?:entries\/)?Q\d{3}\.md\)/g)].map((x) => x[1]))].filter((x) => x !== q.id),
    text,
  };
}

// ---------- 速查表（保留原行） ----------
export function parseTriage(md) {
  const L = md.split('\n');
  const levels = [], numbers = [], exceptions = [];
  let section = null, cur = null, group = null;
  let intro = null, unsure = null, footnote = null, closing = null, exceptionsLead = null;
  for (const line of L) {
    if (line.startsWith('## ')) { section = line.slice(3).trim(); cur = null; continue; }
    const lv = line.match(/^### ([一二三四])、(.+)$/);
    if (lv) {
      cur = { title: line.slice(4), name: lv[2], groups: [] };
      group = { name: null, rows: [] };
      cur.groups.push(group);
      levels.push(cur);
      continue;
    }
    if (!section && line.startsWith('这张表汇总')) intro = line;
    if (!section && line.startsWith('拿不准是哪种')) unsure = line;
    if (line.startsWith('在家观察的，一出现')) footnote = line;
    if (section === '几处有意的不同') {
      if (line.startsWith('下面几处')) exceptionsLead = line;
      else if (line.startsWith('- ')) exceptions.push(line.slice(2));
      else if (line.startsWith('发现这张表')) closing = line;
    }
    if (!line.startsWith('| ') || /^\|\s*(情况|数字)\s*\|/.test(line) || line.startsWith('|---')) continue;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (section === '共用数字') { numbers.push(cells); continue; }
    if (!cur) continue;
    if (/^\*\*[^*]+\*\*$/.test(cells[0]) && !cells[1]) {
      group = { name: cells[0].replace(/\*\*/g, ''), rows: [] };
      cur.groups.push(group);
      continue;
    }
    group.rows.push({ raw: cells[0], from: cells[1] });
  }
  for (const lv of levels) lv.groups = lv.groups.filter((g) => g.rows.length);
  if (levels.length !== 4) die(`TRIAGE.md：应该有四档，读到 ${levels.length} 档`);
  for (const [k, v] of Object.entries({ intro, unsure, footnote, closing, exceptionsLead })) if (!v) die(`TRIAGE.md：找不到 ${k} 那一段`);
  return { title: (md.match(/^# (.+)$/m) || [])[1], intro, unsure, footnote, levels, numbers, exceptionsLead, exceptions, closing };
}

// ---------- 简单的 Markdown 块（免责声明、README 段落） ----------
export function blocks(md) {
  const out = [];
  let list = null;
  for (const line of md.split('\n')) {
    if (!line.trim()) { list = null; continue; }
    if (/^<!--.*-->$/.test(line.trim())) continue;
    const h = line.match(/^(#{1,4}) (.+)$/);
    if (h) { list = null; out.push({ k: 'h', level: h[1].length, raw: h[2] }); continue; }
    if (/^\|[-| ]+\|$/.test(line.trim())) continue;
    if (line.startsWith('| ')) {
      list = null;
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const last = out[out.length - 1];
      if (last && last.k === 'table') last.rows.push(cells); else out.push({ k: 'table', head: cells, rows: [] });
      continue;
    }
    const li = line.match(/^\s*(?:[-*]|(\d+)\.) (.+)$/);
    if (li) {
      const kind = li[1] ? 'ol' : 'ul';
      if (!list || list.k !== kind) { list = { k: kind, items: [] }; out.push(list); }
      list.items.push(li[2]);
      continue;
    }
    if (line.startsWith('> ')) { list = null; out.push({ k: 'quote', raw: line.slice(2) }); continue; }
    if (line.startsWith('```')) die('blocks()：不支持代码块，换一段');
    list = null;
    out.push({ k: 'p', raw: line });
  }
  return out;
}
export function mdSection(md, heading, file = 'README.md') {
  const L = md.split('\n');
  const i = L.findIndex((l) => l === heading);
  if (i < 0) die(`${file}：找不到「${heading}」`);
  const level = heading.match(/^#+/)[0].length;
  let j = i + 1;
  while (j < L.length && !(new RegExp(`^#{1,${level}} `).test(L[j]))) j++;
  return L.slice(i + 1, j).join('\n').replace(/\n+---\s*$/, '');
}

// ---------- 渲染 ----------
// README 里的锚点 → 关于页的段落
const ABOUT_ANCHORS = { '怎么保证靠谱以及靠不住的地方': 'reliability', '证据等级怎么看': 'evidence', '这本书怎么用': 'howto' };

export function makeRenderer(stageOf) {
  // from: 当前页面的关卡号（null 表示不是关卡页），prefix: 相对网站根的前缀
  const href = (h, ctx) => {
    const P = ctx.prefix || '';
    let m;
    if (/^https?:\/\//.test(h)) return h;
    if ((m = h.match(/^(?:\.\.\/)?DISCLAIMER\.md(#.*)?$/))) return `${P}about.html#disclaimer`;
    if ((m = h.match(/^(?:\.\.\/)?TRIAGE\.md(#.*)?$/))) return `${P}triage.html`;
    if ((m = h.match(/^(?:\.\.\/)?README\.md(?:#(.*))?$/))) return `${P}about.html${m[1] && ABOUT_ANCHORS[decodeURIComponent(m[1])] ? '#' + ABOUT_ANCHORS[decodeURIComponent(m[1])] : ''}`;
    if ((m = h.match(/^(?:\.\.\/)?(?:entries\/)?(Q\d{3})\.md$/))) return refHref(m[1], ctx);
    if ((m = h.match(/^\.\.\/\.\.\/(issues.*)$/))) return `${REPO_URL}/${m[1]}`;
    if ((m = h.match(/^(?:\.\.\/)?([\w./-]+?)(#.*)?$/))) {
      const p = m[1];
      const isDir = p.endsWith('/') || !/\.\w+$/.test(p) && !['LICENSE'].includes(p.split('/').pop());
      return `${REPO_URL}/${isDir ? 'tree' : 'blob'}/main/${p.replace(/\/$/, '')}${m[2] || ''}`;
    }
    die(`不认识的链接：${h}`);
  };
  // 条目一页一条：根目录的页面链到 q/Q005.html，q/ 里的页面链到 Q005.html，链到自己就是 #Q005
  const refHref = (id, ctx) => {
    if (stageOf(id) == null) die(`链接到的 ${id} 不在网站里`);
    if (id === ctx.entry) return `#${id}`;
    return ctx.inQ ? `${id}.html` : `${ctx.prefix || ''}q/${id}.html`;
  };
  const inl = (nodes, ctx) => nodes.map((n) => {
    let s;
    if (n.t === 'text') return esc(n.v).replace(/\n/g, '<br>');
    if (n.t === 'bold') return `<strong>${esc(n.v).replace(/\n/g, '<br>')}</strong>`;
    if (n.t === 'code') return `<code>${esc(n.v)}</code>`;
    if (n.t === 'ref') s = `<a href="${esc(refHref(n.id, ctx))}">${n.id}</a>`;
    else if (n.t === 'url') s = `<a class="url" href="${esc(n.v)}">${esc(n.v)}</a>`;
    else s = `<a href="${esc(href(n.href, ctx))}">${/^`[^`]+`$/.test(n.v) ? `<code>${esc(n.v.slice(1, -1))}</code>` : esc(n.v)}</a>`;
    return n.b ? `<strong>${s}</strong>` : s;
  }).join('');
  const md = (s, ctx) => inl(inline(s), ctx);
  // 来源一条：网址不单列，挂在它前面那段字上（标题，或括号里的「附件 1」），点字就打开；网址留在 href 和悬停提示里。
  // 字一个不改：只去掉网址和它前面的空白。前面那段找不出字的，照旧显示短网址。
  const src = (s, ctx) => {
    const nodes = inline(s);
    return nodes.map((n, k) => {
      if (n.t === 'url') {
        const prev = nodes[k - 1];
        const a = prev && prev.t === 'text' && !prev.b ? srcAnchor(prev.v) : null;
        if (a) return `${esc(a.before)}<a class="src-a" href="${esc(n.v)}" title="${esc(n.v)}">${esc(a.anchor)}</a>${esc(a.after)}`;
        return `<a class="url" href="${esc(n.v)}" title="${esc(n.v)}" data-full>${esc(shortUrl(n.v))}</a>`;
      }
      if (n.t === 'text' && !n.b && nodes[k + 1] && nodes[k + 1].t === 'url' && srcAnchor(n.v)) return ''; // 已经并进下一个网址那段
      return inl([n], ctx);
    }).join('');
  };
  // 列表树：不在标签之间留空白，测试才能逐字比对
  const items = (list, ctx) => {
    const tag = list.ordered ? 'ol' : 'ul';
    return `<${tag}>${list.items.map((x) => `<li${list.ordered && x.n ? ` value="${x.n}"` : ''}>${inl(x.c, ctx)}${x.items ? items({ items: x.items, ordered: x.ordered }, ctx) : ''}</li>`).join('')}</${tag}>`;
  };
  const tree = (t, ctx) => `${t.lead.length ? `<p>${inl(t.lead, ctx)}</p>` : ''}${t.items.length ? items(t, ctx) : ''}`;
  const blocksHtml = (bs, ctx, shift = 1) => bs.map((b) => {
    if (b.k === 'h') { const l = Math.min(6, b.level + shift); return `<h${l}>${md(b.raw, ctx)}</h${l}>`; }
    if (b.k === 'p') return `<p>${md(b.raw, ctx)}</p>`;
    if (b.k === 'quote') return `<blockquote><p>${md(b.raw, ctx)}</p></blockquote>`;
    if (b.k === 'ul' || b.k === 'ol') return `<${b.k}>${b.items.map((x) => `<li>${md(x, ctx)}</li>`).join('')}</${b.k}>`;
    if (b.k === 'table') return `<div class="table-wrap"><table><thead><tr>${b.head.map((c) => `<th scope="col">${md(c, ctx)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${md(c, ctx)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    return '';
  }).join('\n');
  return { href, refHref, inl, md, src, tree, items, blocksHtml };
}

// 字段外面包一层注释记号，test-site.mjs 靠它把这一段取出来逐字比对
const mark = (id, field, html) => `<!--f:${id}:${field}-->${html}<!--/f-->`;

// ---------- 图标（内嵌 SVG，不加载图标字体） ----------
const svg = (d, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
export const ICON = {
  kid: svg('<circle cx="12" cy="12.5" r="7.5"/><path d="M12 5c-1.6 0-2.1 1.6-1 2.4M9.5 12h.01M14.5 12h.01M10 15.2c1.2.8 2.8.8 4 0"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
  code: svg('<path d="m9 8-4 4 4 4M15 8l4 4-4 4"/>'),
  edit: svg('<path d="M5 19h3.5L18 9.5 14.5 6 5 15.5z"/><path d="m13 7.5 3.5 3.5"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="m7 7 10 10M17 7 7 17"/>'),
  alert: svg('<path d="M12 4 3 19.5h18z"/><path d="M12 10v4.5M12 17h.01"/>'),
  prev: svg('<path d="m14 6-6 6 6 6"/>'),
  next: svg('<path d="m10 6 6 6-6 6"/>'),
};

function renderQuote(raw, R, ctx) {
  // 多行（Q083）按行排；单行把末尾「——出处」单独成一行，文字不变
  const lines = raw.split('\n');
  if (lines.length === 1) {
    const i = raw.lastIndexOf('」——');
    if (i >= 0) return `<p>${R.md(raw.slice(0, i + 1), ctx)}</p><p class="q-src">${R.md(raw.slice(i + 1), ctx)}</p>`;
    return `<p>${R.md(raw, ctx)}</p>`;
  }
  let html = '', ul = false;
  for (const l of lines) {
    if (l.startsWith('- ')) { if (!ul) { html += '<ul>'; ul = true; } html += `<li>${R.md(l.slice(2), ctx)}</li>`; continue; }
    if (ul) { html += '</ul>'; ul = false; }
    if (!l.trim()) continue;
    html += `<p${l.startsWith('——') ? ' class="q-src"' : ''}>${R.md(l, ctx)}</p>`;
  }
  return html + (ul ? '</ul>' : '');
}

export function call120Html(tip) {
  return `<p class="call120"><strong>打 120：</strong><span data-120>${esc(tip.line)}</span>（<span data-hk>${esc(HK)}</span>）</p>`;
}

function gradeBadge(g) {
  return `<span class="badge grade grade-${g}" title="证据等级 ${g}：只表示证据有多硬，不表示危险程度">证据 ${g}</span>`;
}

// 成本标签 → 标题下的小标签。是界面上的词，不是医疗内容；对照表也写在关于页「条目顶上的标签」。
export const TAG_BADGES = {
  钱: { 0: '不花钱', 少: '花钱少', 多: '花钱多' },
  时间: { 少: '省时间', 中: '要花点时间', 多: '费时间' },
  毅力: { 否: '不用毅力', 些: '要一点毅力', 是: '要毅力' },
  收益: { 大: '收益大', 中: '收益中', 小: '收益小' },
  口径: { 死亡率: '按死亡率算', 金钱: '按金钱算', 时间: '按时间算', 自由: '按自由算', 待定: null },
};
export const TAG_MEANING = { 钱: '要花多少钱', 时间: '要花多少时间', 毅力: '要不要坚持、跟自己或家人较劲', 收益: '做了能避免多大的麻烦或风险', 口径: '收益按什么算（比如急救类按「死亡率」）' };
export function costBadges(text, id = '') {
  const m = text.match(/<!-- 成本标签: (.*?) -->/);
  if (!m) die(`${id}：没有成本标签`);
  const kv = Object.fromEntries(m[1].split(/\s+/).filter(Boolean).map((x) => x.split('=')));
  const out = [];
  for (const k of ['钱', '时间', '毅力', '收益', '口径']) {
    if (!(k in kv)) die(`${id}：成本标签缺「${k}」`);
    if (!(kv[k] in TAG_BADGES[k])) die(`${id}：成本标签「${k}=${kv[k]}」不认识，先在 TAG_BADGES 里加上`);
    if (TAG_BADGES[k][kv[k]]) out.push({ k, v: kv[k], label: TAG_BADGES[k][kv[k]] });
  }
  return out;
}

// 来源里网址前面那段字：挂哪几个字。往回找到「. 」、没配对的左括号、分号或这段字的开头为止，成对的括号跳过；
// 末尾的空白去掉（和网址一起不显示），末尾的英文句点、冒号留在链接外面；开头一段成对括号（「（中文全文没读到），」）不挂。
// 找出来的是期刊卷期页（「中华儿科杂志, 54(10):723-727」）时，改挂它前面的文章标题。返回 null：找不出能挂的字。
const segStart = (body, end) => {
  for (let i = end - 1, depth = 0; i >= 0; i--) {
    const c = body[i];
    if (c === '）' || c === ')') depth++;
    else if (c === '（' || c === '(') { if (depth === 0) return i + 1; depth--; }
    else if (depth === 0 && (c === '；' || (c === ' ' && body[i - 1] === '.'))) return i + 1;
  }
  return 0;
};
const JOURNAL = /\d\(\d+\)|,\s*\d+:\s*\d|,\s*\d{4};/;
export function srcAnchor(text) {
  const body = text.replace(/\s+$/, '');
  let end = body.length;
  while (end > 0 && /[.:：]/.test(body[end - 1])) end--;
  let start = segStart(body, end);
  const trim = () => {
    for (;;) {
      const lead = body.slice(start, end).match(/^(?:[\s、，,：:]+|（[^（）]*）[，、]?)/);
      if (!lead || !lead[0]) return;
      start += lead[0].length;
    }
  };
  trim();
  if (JOURNAL.test(body.slice(start, end)) && body.slice(start - 2, start) === '. ') {
    const tEnd = start - 2;
    const tStart = segStart(body, tEnd);
    if (/[\p{L}\p{N}]/u.test(body.slice(tStart, tEnd))) { start = tStart; end = tEnd; trim(); }
  }
  const anchor = body.slice(start, end);
  if (!/[\p{L}\p{N}]/u.test(anchor)) return null;
  return { before: body.slice(0, start), anchor, after: body.slice(end) };
}

// 来源里的网址：显示短的，链接是全的
export function shortUrl(u) {
  const x = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (x.length <= 36) return x;
  const [host, ...rest] = x.split('/');
  const first = rest.find(Boolean) || '';
  return `${host}/${first.length > 14 ? first.slice(0, 12) + '…' : first}${rest.length > 1 ? '/…' : ''}`;
}

// 成本：「难在……」那半句单独一格（字不变，只分两段排）。两格的小标题「花多少」「难在哪」由 CSS 画，不进正文。
function costHtml(e, R, ctx) {
  const raw = e.costRaw;
  const i = raw.search(/(?<=[。，；])难在/);
  const left = i < 0 ? raw : raw.slice(0, i);
  if (i >= 0 && ((left.match(/\*\*/g) || []).length % 2 || /\[[^\]]*$/.test(left))) die(`${e.id}：成本在「难在」处拆开会拆坏 Markdown`);
  return i < 0 ? `<p class="cost-main">${R.md(raw, ctx)}</p>` : `<p class="cost-main">${R.md(left, ctx)}</p><p class="cost-hard">${R.md(raw.slice(i), ctx)}</p>`;
}

const URG_CLASS = { 马上: 'now', 今天: 'today' };
const LEVEL_CLASS = ['lv-120', 'lv-now', 'lv-soon', 'lv-home'];

// ---------- 条目页：中间的阅读区 ----------
// 头（源文件、关卡、层和证据 → 结论 → 问题 → 标签）→ 四个视图：阅读视图 / registry.json / TRIAGE.md 速查 / STATUS.md 看板。
// 没有 JavaScript 时四个视图从上到下全部显示；有 JavaScript 时变成标签页。
function entryMain(e, R, ctx, D) {
  const id = e.id;
  const P = ctx.prefix;
  const parts = [];
  parts.push(`<article class="entry${e.isRed ? ' is-red' : ''}" id="${id}" aria-labelledby="${id}-t">`);
  const layerBadges = e.layers.map((l) => `<li class="badge layer layer-${l === '①' ? 'red' : l === '②' ? 'principle' : 'exp'}">${LAYER[l]}</li>`).join('');
  parts.push(`<header class="e-head"><div class="crumb"><a class="mono" href="${REPO_URL}/blob/main/entries/${id}.md">entries/${id}.md</a><a class="crumb-stage" href="${P}${stageFile(e.stage)}">第 ${e.stage} 关　${esc(D.reg.stages[e.stage])}</a><ul class="badges badges-crumb" aria-label="层和证据等级">${layerBadges}<li>${gradeBadge(e.grade)}</li></ul></div>`);
  parts.push(`<h1 class="e-title" id="${id}-t">${mark(id, '标题', R.inl(e.titleC, ctx))}</h1>`);
  parts.push(`<p class="e-q"><span class="e-q-k">问</span>${mark(id, '问题', esc(e.q))}</p>`);
  const tagBadges = e.tags.map((t) => `<li class="badge tag" data-tag="${t.k}" title="${esc(TAG_MEANING[t.k])}">${t.label}</li>`).join('');
  const ageBadge = `<li class="badge age" title="这一条按哪个年龄段写">${esc(e.age)}</li>`;
  const urgBadge = URG_BADGES[e.urg] ? `<li class="badge urg urg-${URG_CLASS[e.urg]}" title="家长来问时手上的事有多急">${URG_BADGES[e.urg]}</li>` : '';
  parts.push(`<ul class="badges" aria-label="标签">${ageBadge}${urgBadge}${tagBadges}<li class="badge reviewed">复核 ${mark(id, '复核', esc(e.reviewed))}</li></ul>`);
  const kin = (e.siblings || []).map((x) => `<a href="${esc(R.refHref(x.id, ctx))}">${esc(x.age)}看 ${x.id}</a>`);
  if (kin.length) parts.push(`<p class="e-kin">同一个问题，另一个年龄的答案：${kin.join('；')}</p>`);
  parts.push(`</header>`);

  parts.push(`<div class="tabs" role="tablist" aria-label="这一条的四种看法">${[['read', '阅读视图'], ['json', 'registry.json'], ['triage', 'TRIAGE.md 速查'], ['status', 'STATUS.md 看板']].map(([k, t], i) => `<button type="button" role="tab" id="tab-${k}" aria-controls="panel-${k}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${t}</button>`).join('')}</div>`);

  // 阅读视图
  const r = [];
  r.push(`<section class="panel" id="panel-read" role="tabpanel" aria-labelledby="tab-read"><h2 class="panel-h">阅读视图</h2>`);
  if (e.isRed) r.push(call120Html(D.tip));
  r.push(`<section class="card verdict" aria-labelledby="${id}-p"><h2 class="card-h" id="${id}-p">怎么做</h2><div class="plain">${mark(id, '怎么做', R.tree(e.plain, ctx))}</div>`);
  r.push(`<div class="facts3"><div class="cost">${mark(id, '成本', costHtml(e, R, ctx))}</div><div class="fact fact-foot"><span class="fact-k">免责</span><p>${mark(id, '页脚', R.md(e.footer, ctx))}</p></div></div></section>`);
  if (e.experience) r.push(`<section class="card"><h2 class="card-h">家长经验（C）<span class="card-sub">一家人的经历，不是建议</span></h2>${mark(id, '家长经验（C）', R.tree(e.experience, ctx))}</section>`);
  r.push(`<section class="chain" aria-labelledby="${id}-c"><h2 class="sec-h" id="${id}-c">依据和原文</h2>`);
  if (e.isRed) r.push(`<div class="card ev-card"><div class="ev-top"><span class="mono ev-k">红线说明</span><span class="pill pill-ok">照抄原文</span></div><p class="redline-note">${mark(id, '红线', `红线：${R.md(e.redNote, ctx)}`)}</p></div>`);
  e.quotes.forEach((q, i) => r.push(`<div class="card ev-card"><div class="ev-top"><span class="mono ev-k">原文 ${i + 1}</span>${e.isRed ? '<span class="pill pill-ok">照抄原文</span>' : ''}</div><blockquote class="quote">${mark(id, `原文${i + 1}`, renderQuote(q, R, ctx))}</blockquote></div>`));
  if (e.isRed) r.push(`<p class="not-reviewed">${mark(id, '未经医生审核', NOT_REVIEWED)}</p>`);
  const n = e.sources.length;
  r.push(`<div class="card ev-card"><div class="ev-top"><span class="mono ev-k">依据</span><span class="pill grade-pill grade-pill-${e.grade}">证据 ${e.grade}</span></div>${mark(id, '依据', R.tree(e.basis, ctx))}</div>`);
  r.push(`<div class="card ev-card"><div class="ev-top"><span class="mono ev-k">证据等级</span></div><p>${mark(id, '证据等级', `<strong>${e.grade}</strong>${esc(e.gradeNote)}`)}</p><p class="types">依据类型：${mark(id, '依据类型', esc(e.types))}</p></div>`);
  r.push(`<div class="card ev-card"><div class="ev-top"><span class="mono ev-k">来源</span><span class="ev-count">（${n} 条来源）</span></div>${mark(id, '来源', `<ol class="sources" data-count="${n}">${e.sources.map((x, i) => `<li>${R.src(x, ctx)}${i < n - 1 ? '<span class="sep">；</span>' : ''}</li>`).join('')}</ol>`)}</div>`);
  r.push(`</section>`);
  if (e.validity) r.push(`<section class="card"><h2 class="card-h">有效期</h2><p>${mark(id, '有效期', R.md(e.validity, ctx))}</p></section>`);
  r.push(`<section class="card"><h2 class="card-h">备注</h2>${mark(id, '备注', R.tree(e.notes, ctx))}</section>`);
  r.push(`</section>`);
  parts.push(r.join('\n'));

  // registry.json：题库里的这一行原样；条目文件头上的两行注释（年龄、紧急程度、同题、成本标签）原样
  const regRow = D.reg.questions.find((x) => x.id === id);
  const tagLines = e.text.split('\n').filter((l) => /^<!-- (应用|成本标签): .* -->$/.test(l));
  parts.push(`<section class="panel" id="panel-json" role="tabpanel" aria-labelledby="tab-json"><h2 class="panel-h">registry.json</h2>
<p class="panel-lede">题库 <a class="mono" href="${REPO_URL}/blob/main/registry.json">registry.json</a> 里的这一行（编号、Issue、问题、关卡、层、状态）：</p>
<pre class="code"><code>${esc(JSON.stringify(regRow, null, 2))}</code></pre>
<p class="panel-lede"><a class="mono" href="${REPO_URL}/blob/main/entries/${id}.md">entries/${id}.md</a> 头上的标签行（年龄、紧急程度、同题，成本标签）：</p>
<pre class="code"><code>${esc(tagLines.join('\n'))}</code></pre>
</section>`);

  // TRIAGE.md 速查：速查表里「出自」这一条的行
  const rows = [];
  D.triage.levels.forEach((lv, li) => lv.groups.forEach((g) => g.rows.forEach((row) => {
    if (row.from && new RegExp(`\\b${id}\\b`).test(row.from)) rows.push({ lv, li, g, row });
  })));
  parts.push(`<section class="panel" id="panel-triage" role="tabpanel" aria-labelledby="tab-triage"><h2 class="panel-h">TRIAGE.md 速查</h2>
<div class="alert"><span class="alert-ic">${ICON.alert}</span><div><p class="alert-h">打 120：${esc(D.tip.line)}</p><p>出现危险信号先打 120，别先翻手册。全书的就医分档在<a href="${P}triage.html">去医院速查</a>。</p></div></div>
${rows.length ? `<p class="panel-lede">去医院速查里「出自」${id} 的 ${rows.length} 行：</p><div class="table-wrap"><table class="t-mini"><thead><tr><th scope="col">分档</th><th scope="col">情况</th><th scope="col">出自</th></tr></thead><tbody>${rows.map((x) => `<tr><td><span class="lv ${LEVEL_CLASS[x.li]}">${esc(x.lv.name)}</span>${x.g.name ? `<span class="lv-g">${esc(x.g.name)}</span>` : ''}</td><td>${R.md(x.row.raw, ctx)}</td><td class="t-from">${R.md(x.row.from, ctx)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="panel-lede">去医院速查里没有「出自」${id} 的行。</p>`}
</section>`);

  // STATUS.md 看板：全书进度 + 这一条在题库里的状态
  parts.push(`<section class="panel" id="panel-status" role="tabpanel" aria-labelledby="tab-status"><h2 class="panel-h">STATUS.md 看板</h2>
<p class="panel-lede">${id} 在题库里的状态：<strong>${esc(regRow.status)}</strong>，对应 <a href="${REPO_URL}/issues/${regRow.issue}">Issue #${regRow.issue}</a>，最近一次复核 ${esc(e.reviewed)}。</p>
${D.statusKpis}
${D.statusTable(ctx)}
<p class="panel-lede">完整看板在 <a href="${P}status.html">STATUS.md · 核对看板</a>。</p>
</section>`);

  // 同一关的上一条、下一条
  const list = D.byStage[e.stage];
  const k = list.indexOf(e);
  const prev = list[k - 1], next = list[k + 1];
  parts.push(`<nav class="pager" aria-label="这一关的上一条和下一条">${prev ? `<a class="pager-prev" href="${R.refHref(prev.id, ctx)}">${ICON.prev}<span><span class="pager-k">上一条 ${prev.id}</span><span>${esc(prev.q)}</span></span></a>` : '<span></span>'}${next ? `<a class="pager-next" href="${R.refHref(next.id, ctx)}"><span><span class="pager-k">下一条 ${next.id}</span><span>${esc(next.q)}</span></span>${ICON.next}</a>` : '<span></span>'}</nav>`);
  parts.push(`</article>`);
  return parts.join('\n');
}

// ---------- 条目页：右边的元数据 ----------
function entryInspector(e, ctx, D) {
  const P = ctx.prefix;
  const regRow = D.reg.questions.find((x) => x.id === e.id);
  const row = (k, v, cls = '') => `<div><dt>${k}</dt><dd${cls ? ` class="${cls}"` : ''}>${v}</dd></div>`;
  return `<section class="insp-sec" aria-labelledby="insp-meta"><h2 class="insp-h" id="insp-meta">这一条的信息</h2><dl class="meta">
${row('条目编号', e.id, 'mono')}
${row('所属关卡', `<a href="${P}${stageFile(e.stage)}">第 ${e.stage} 关 · ${esc(D.reg.stages[e.stage])}</a>`)}
${row('年龄段', esc(e.age))}
${row('紧急程度', URG_BADGES[e.urg] || '日常了解')}
${row('层', e.layers.map((l) => LAYER[l]).join('、'))}
${row('证据等级', `${e.grade} · ${{ A: '研究数据 / 法规标准', B: '指南共识 / 研究支持', C: '公认做法 / 家长经验' }[e.grade]}`, `ok grade-${e.grade}`)}
${row('复核日期', esc(e.reviewed), 'mono')}
${e.validity ? row('有效期', '有，见阅读视图') : ''}
${row('来源', `${e.sources.length} 条`)}
${row('内容许可', '<a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans">CC BY 4.0</a>')}
${row('Issue', `<a href="${REPO_URL}/issues/${regRow.issue}">#${regRow.issue}</a>`, 'mono')}
</dl></section>
<section class="insp-sec" aria-labelledby="insp-help"><h2 class="insp-h" id="insp-help">纠错和审读</h2>
<div class="insp-box"><p class="insp-strong">还没有医生审核过</p><p>发现错误，或者你是医生、药师、护士、愿意审读，请到这一条的 Issue 留言。</p></div>
<a class="btn btn-ghost btn-block" href="${REPO_URL}/issues/${regRow.issue}">${ICON.edit}<span>纠错 / 专业审读（Issue #${regRow.issue}）</span></a>
</section>`;
}

// ---------- 左栏：仓库文件 + 全书目录（当前关卡展开到条目） ----------
function navHtml(D, ctx, cur = {}) {
  const P = ctx.prefix;
  const core = [
    ['triage.html', 'TRIAGE.md', '去医院速查', 'triage'],
    ['index.html#toc', 'CONTENTS.md', `目录 · ${D.entries.length} 问`, 'home'],
    ['sources.html', 'sources.md', '出处库', 'sources'],
    ['status.html', 'STATUS.md', '核对看板', 'status'],
    ['about.html', 'README.md', '怎么读和免责声明', 'about'],
  ];
  const coreHtml = core.map(([h, f, t, k]) => `<a href="${P}${h}"${k === cur.here ? ' aria-current="page"' : ''}><span class="nav-file">${f}</span><span class="nav-t">${t}</span></a>`).join('');
  const tree = GROUPS.map((g) => `<div class="nav-group"><p class="nav-g">${esc(g.name)}</p><ul>${g.stages.map((n) => {
    const here = n === cur.stage;
    const entries = here ? `<ol class="nav-entries">${D.byStage[n].map((e) => `<li><a href="${ctx.inQ ? '' : `${P}q/`}${e.id}.html"${e.id === cur.entry ? ' aria-current="page"' : ` title="${esc(e.q)}"`}><span class="nav-qid">${e.id}</span><span class="nav-eq">${esc(e.q)}</span></a></li>`).join('')}</ol>` : '';
    return `<li${here ? ' class="is-current"' : ''}><a class="nav-stage" href="${P}${stageFile(n)}"${here && !cur.entry ? ' aria-current="page"' : ''}><span class="nav-n">${n}</span><span>${esc(D.reg.stages[n])}</span><span class="nav-count">${D.byStage[n].length}</span></a>${entries}</li>`;
  }).join('')}</ul></div>`).join('');
  return `<div class="nav-sec"><p class="nav-h">仓库文件</p><nav class="nav-core" aria-label="仓库文件">${coreHtml}</nav></div>
<div class="nav-sec"><p class="nav-h">条目（entries/）</p><nav class="nav-tree" aria-label="全书目录">${tree}</nav></div>`;
}

// ---------- 页面外壳：顶栏 + 左栏目录 / 中间正文 / 右栏元数据 ----------
function page({ title, desc, body, ctx, nav, insp = '', head = '', scripts = [], url = '', kind = '', D }) {
  const P = ctx.prefix || '';
  // 分享卡片：微信、X、Slack 等抓 og:* 和 twitter:*，图片和网址都得是绝对地址。
  const share = `<meta property="og:type" content="website">
<meta property="og:site_name" content="Oh My Kiddo">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
${url ? `<meta property="og:url" content="${SITE_URL}${url === 'index.html' ? '' : url}">\n<link rel="canonical" href="${SITE_URL}${url === 'index.html' ? '' : url}">\n` : ''}<meta property="og:image" content="${SITE_URL}assets/og.png">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="Oh My Kiddo：0 到 3 岁，有据可查的养娃手册">
<meta property="og:locale" content="zh_CN">
<meta name="twitter:card" content="summary_large_image">`;
  return `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f7f9fb">
<meta name="referrer" content="no-referrer">
${share}
<link rel="icon" href="${P}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${P}assets/site.css">
<script>document.documentElement.classList.add('js')</script>
${head}</head>
<body${kind ? ` data-page="${kind}"` : ''}>
<a class="skip" href="#main">跳到正文</a>
<header class="topbar">
<a class="tb-menu" href="#sidebar" aria-controls="sidebar" aria-expanded="false">${ICON.menu}<span class="vh">目录</span></a>
<div class="brand"><a class="brand-home" href="${P}index.html"><span class="brand-ic">${ICON.kid}</span><span class="brand-name">oh-my-kiddo</span></a><span class="ver mono" title="当前版本">v${esc(D.version)}</span></div>
<form class="tb-search" action="${P}search.html" method="get" role="search">${ICON.search}<label class="vh" for="tb-q">搜索全书</label><input id="tb-q" name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索问题、结论或条目编号（Q073）"></form>
<div class="tb-actions"><a class="tb-search-btn" href="${P}search.html" aria-label="搜索">${ICON.search}</a><a class="btn btn-ghost tb-gh" href="${REPO_URL}">${ICON.code}<span>GitHub 仓库</span></a><a class="btn btn-primary" href="${REPO_URL}/blob/main/CONTRIBUTING.md">参与贡献</a></div>
</header>
<p class="notice"><span data-notice>${esc(NOTICE)}</span><a href="${P}about.html#disclaimer">免责声明</a></p>
<div class="grid${insp ? ' has-insp' : ''}">
<aside class="nav" id="sidebar" aria-label="目录和导航">
<div class="nav-top"><span class="nav-top-t">目录</span><a class="nav-close" href="#">${ICON.close}<span class="vh">关闭目录</span></a></div>
${nav}
</aside>
<main id="main" class="main" tabindex="-1">
${body}
</main>
${insp ? `<aside class="insp" aria-label="这一页的信息">\n${insp}\n</aside>` : ''}
</div>
<footer class="site-foot">
<p>Oh My Kiddo：0–3 岁有据可查的养娃手册。内容按 <a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans">CC BY 4.0</a> 许可发布，网页由仓库里的 Markdown 自动生成，只换排版，不改字。</p>
<p>原文、出处和修改记录在 <a href="${REPO_URL}">GitHub 仓库</a>；发现错误请<a href="${REPO_URL}/issues">提 Issue</a>。本站不用 cookie，不统计访问，不加载外部字体或脚本。</p>
</footer>
<a class="scrim" href="#" tabindex="-1" aria-hidden="true"></a>
<script src="${P}assets/site.js" defer></script>
${scripts.map((x) => `<script src="${P}${x}" defer></script>`).join('\n')}
</body>
</html>
`;
}

// 右栏「本页」：页内锚点
const outline = (title, items) => `<section class="insp-sec"><h2 class="insp-h">${esc(title)}</h2><ol class="outline">${items.map(([h, t, n]) => `<li><a href="${h}"><span>${t}</span>${n != null ? `<span class="outline-n">${n}</span>` : ''}</a></li>`).join('')}</ol></section>`;

// ---------- 主流程 ----------
export function build({ write = true } = {}) {
  const reg = JSON.parse(read(REG));
  const done = reg.questions.filter((q) => q.status === '完成');
  const stageNums = Object.keys(reg.stages).map(Number).sort((a, b) => a - b);
  const grouped = new Set(GROUPS.flatMap((g) => g.stages));
  const missing = stageNums.filter((n) => !grouped.has(n));
  if (missing.length) die(`第 ${missing.join('、')} 关没放进任何分组（GROUPS）`);
  // 题库里还没有的关卡（比如合并 0 到 1 岁之前）不显示
  for (const g of GROUPS) g.stages = g.stages.filter((n) => n in reg.stages);
  const order = GROUPS.flatMap((g) => g.stages);

  const lintErrs = done.flatMap((q) => lintEntry({ ...q, layers: q.layers.split('') }, { final: true }));
  if (lintErrs.length) die('条目格式检查没过：\n  ' + lintErrs.join('\n  '));

  const entries = done.map((q) => parseEntry(q, read(path.join(ENTRIES, `${q.id}.md`))));
  const byId = Object.fromEntries(entries.map((e) => [e.id, e]));
  // 同题：把同一组的各年龄版本挂到彼此身上
  const sameQ = new Map();
  for (const e of entries) {
    const head = e.group || e.id;
    if (e.group && !byId[e.group]) die(`${e.id}：同题=${e.group} 不在已完成的条目里`);
    if (!sameQ.has(head)) sameQ.set(head, []);
    sameQ.get(head).push(e);
  }
  for (const list of sameQ.values()) for (const e of list) e.siblings = list.filter((x) => x !== e);
  const byStage = Object.fromEntries(stageNums.map((n) => [n, entries.filter((e) => e.stage === n)]));
  const R = makeRenderer((id) => byId[id]?.stage ?? null);
  for (const e of entries) for (const r of e.refs) if (!byId[r]) die(`${e.id}：引用的 ${r} 不在网站里`);

  const triageMd = read(path.join(ROOT, 'TRIAGE.md'));
  const triage = parseTriage(triageMd);
  const readme = read(path.join(ROOT, 'README.md'));
  const disclaimerMd = read(path.join(ROOT, 'DISCLAIMER.md'));
  if (!readme.includes(HK)) die(`README.md 里找不到「${HK}」`);
  if (!disclaimerMd.includes('不是医疗建议')) die('DISCLAIMER.md 内容不对');
  const tip = { line: triage.levels[0].groups[0].rows[0].raw };
  if (/[*[\]]/.test(tip.line)) die('TRIAGE.md「打 120」第一行里有 Markdown 标记，120 提示要纯文字');
  const version = (read(path.join(ROOT, 'CITATION.cff')).match(/^version:\s*(\S+)/m) || [])[1];
  if (!version) die('CITATION.cff：读不出 version');

  // 看板的数字全从题库和条目里数，不手写
  const ageCount = (a) => entries.filter((e) => e.age === a).length;
  const red = entries.filter((e) => e.isRed).length;
  const statusKpis = `<div class="kpis">
<div class="kpi"><span class="kpi-k">已完成条目</span><span class="kpi-v">${done.length} / ${reg.questions.length}</span><span class="kpi-s ok">${Math.round((done.length / reg.questions.length) * 100)}% 的问题写完并过了核对</span></div>
<div class="kpi"><span class="kpi-k">年龄段</span><span class="kpi-v">${ageCount('不满 1 岁')} + ${ageCount('1 到 3 岁')}${ageCount('0 到 3 岁') ? ` + ${ageCount('0 到 3 岁')}` : ''}</span><span class="kpi-s">不满 1 岁 · 1 到 3 岁${ageCount('0 到 3 岁') ? ' · 0 到 3 岁通用' : ''}</span></div>
<div class="kpi"><span class="kpi-k">红线条目</span><span class="kpi-v warn">${red} 条</span><span class="kpi-s">照抄官方原文；全书还没有医生审核过</span></div>
</div>`;
  const statusTable = (ctx) => `<div class="table-wrap"><table class="t-mini"><thead><tr><th scope="col">分组</th><th scope="col">关卡</th><th scope="col">条目数</th><th scope="col">状态</th></tr></thead><tbody>${GROUPS.map((g) => {
    const qs = reg.questions.filter((q) => g.stages.includes(q.stage));
    const ok = qs.filter((q) => q.status === '完成').length;
    return `<tr><td>${esc(g.name)}</td><td>${g.stages.map((n) => `<a href="${ctx.prefix}${stageFile(n)}">${n}</a>`).join('、')}</td><td class="num">${ok}</td><td><span class="pill ${ok === qs.length ? 'pill-ok' : 'pill-warn'}">${ok === qs.length ? '已完成' : `完成 ${ok} / ${qs.length}`}</span></td></tr>`;
  }).join('')}</tbody></table></div>`;
  const D = { reg, entries, byStage, stageNums, triage, tip, version, statusKpis, statusTable };

  const files = new Map();
  const put = (rel, s) => files.set(rel, s);
  const top = { prefix: '', stage: null };
  const topNav = (here) => navHtml(D, top, { here });
  const facts = `<section class="insp-sec"><h2 class="insp-h">这本书</h2><dl class="meta">
<div><dt>版本</dt><dd class="mono">v${esc(version)}</dd></div>
<div><dt>问题</dt><dd>${entries.length} 个，${stageNums.length} 关</dd></div>
<div><dt>红线条目</dt><dd>${red} 条</dd></div>
<div><dt>证据 A / B / C</dt><dd class="mono">${['A', 'B', 'C'].map((g) => entries.filter((e) => e.grade === g).length).join(' / ')}</dd></div>
<div><dt>内容许可</dt><dd><a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans">CC BY 4.0</a></dd></div>
<div><dt>源文件</dt><dd><a href="${REPO_URL}">GitHub 仓库</a></dd></div>
</dl></section>`;

  // 首页
  const tagline = (readme.match(/<p align="center"><b>(.+?)<\/b><br>(.+?)<\/p>/) || []);
  if (!tagline[1]) die('README.md：找不到标语那一段');
  const homeBody = `
<header class="cover">
<p class="crumb"><span class="mono">README.md</span></p>
<h1>Oh My Kiddo</h1>
<p class="cover-sub">${esc(tagline[1])}</p>
<p class="cover-intro">${esc(tagline[2])}</p>
</header>
${call120Html(tip)}
<form class="search-form" action="search.html" method="get" role="search">
<label for="home-q">在全书里搜问题、结论或症状</label>
<div class="search-row"><input id="home-q" name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="比如：发烧 夜里"><button type="submit">搜索</button></div>
</form>
<p class="cover-links">先查去不去医院，看<a href="triage.html">去医院速查</a>；第一次来，先读<a href="about.html">怎么读和免责声明</a>。</p>
<section class="contents" id="toc" aria-labelledby="toc-h">
<h2 id="toc-h">目录</h2>
<p class="contents-sub">${stageNums.length} 关，${entries.length} 个问题。每个问题一页；标「红线」的条目照抄官方原文。</p>
${GROUPS.map((g) => `<section class="c-group" aria-label="${esc(g.name)}"><h3>${esc(g.name)}</h3>${g.stages.map((n) => `<div class="c-stage"><h4><a href="${stageFile(n)}">第 ${n} 关　${esc(reg.stages[n])}</a></h4><ol class="c-entries">${byStage[n].map((e) => `<li><a href="q/${e.id}.html"><span class="c-qid">${e.id}</span><span class="c-q">${esc(e.q)}</span>${e.isRed ? '<span class="c-red">红线</span>' : ''}</a></li>`).join('')}</ol></div>`).join('')}</section>`).join('\n')}
</section>`;
  put('index.html', page({ title: `Oh My Kiddo：${tagline[1]}`, desc: tagline[2], body: homeBody, ctx: top, nav: topNav('home'), insp: facts + `<section class="insp-sec"><h2 class="insp-h">进度</h2>${statusKpis}<p class="insp-more"><a href="status.html">看完整看板</a></p></section>`, url: 'index.html', kind: 'home', D }));

  // 关卡页：这一关的问题列表，点进去是每一条自己的页面
  order.forEach((n, i) => {
    const ctx = { prefix: '', stage: n };
    const g = GROUPS.find((x) => x.stages.includes(n));
    const prev = order[i - 1], next = order[i + 1];
    const list = byStage[n];
    const body = `
<header class="page-head">
<p class="crumb"><span class="mono">CONTENTS.md</span><span>${esc(g.name)}</span></p>
<h1>第 ${n} 关　${esc(reg.stages[n])}</h1>
<p class="lede">属于「${esc(g.name)}」，${list.length} 个问题。点问题看全文、依据和出处。</p>
</header>
<ol class="q-list">${list.map((e) => `<li id="${e.id}"><a class="q-card" href="q/${e.id}.html"><span class="q-top"><span class="mono q-id">${e.id}</span>${e.isRed ? '<span class="pill pill-red">红线</span>' : ''}${URG_BADGES[e.urg] ? `<span class="pill urg-${URG_CLASS[e.urg]}">${URG_BADGES[e.urg]}</span>` : ''}<span class="pill grade-pill grade-pill-${e.grade}">证据 ${e.grade}</span><span class="q-age">${esc(e.age)}</span></span><span class="q-q">${esc(e.q)}</span><span class="q-t">${esc(stripMd(e.title))}</span></a></li>`).join('')}</ol>
<nav class="pager" aria-label="上一关和下一关">
${prev ? `<a class="pager-prev" href="${stageFile(prev)}">${ICON.prev}<span><span class="pager-k">上一关</span><span>第 ${prev} 关　${esc(reg.stages[prev])}</span></span></a>` : '<span></span>'}
${next ? `<a class="pager-next" href="${stageFile(next)}"><span><span class="pager-k">下一关</span><span>第 ${next} 关　${esc(reg.stages[next])}</span></span>${ICON.next}</a>` : '<span></span>'}
</nav>`;
    const insp = `<section class="insp-sec"><h2 class="insp-h">这一关</h2><dl class="meta">
<div><dt>关卡</dt><dd>第 ${n} 关</dd></div>
<div><dt>分组</dt><dd>${esc(g.name)}</dd></div>
<div><dt>问题</dt><dd>${list.length} 个</dd></div>
<div><dt>红线条目</dt><dd>${list.filter((e) => e.isRed).length} 条</dd></div>
<div><dt>马上关注</dt><dd>${list.filter((e) => e.urg === '马上').length} 个</dd></div>
<div><dt>证据 A / B / C</dt><dd class="mono">${['A', 'B', 'C'].map((x) => list.filter((e) => e.grade === x).length).join(' / ')}</dd></div>
</dl></section>`;
    put(stageFile(n), page({ title: `第 ${n} 关 ${reg.stages[n]}｜Oh My Kiddo`, desc: `Oh My Kiddo 第 ${n} 关「${reg.stages[n]}」：${list.map((e) => e.q).join('；').slice(0, 120)}`, body, ctx, nav: navHtml(D, ctx, { stage: n }), insp, url: stageFile(n), kind: 'stage', D }));
  });

  // 条目页 q/Q005.html：一页一条（也是永久链接；以前是跳到关卡页的短链）
  for (const e of entries) {
    const ctx = { prefix: '../', stage: e.stage, inQ: true, entry: e.id };
    put(`q/${e.id}.html`, page({
      title: `${e.id} ${stripMd(e.title)}｜Oh My Kiddo`, desc: `${e.q}：${stripMd(e.title)}`,
      body: entryMain(e, R, ctx, D), ctx, nav: navHtml(D, ctx, { stage: e.stage, entry: e.id }), insp: entryInspector(e, ctx, D),
      url: `q/${e.id}.html`, kind: 'entry', D,
    }));
  }

  // 速查页
  const tctx = { prefix: '', stage: null };
  const fromLinks = (cell) => cell ? R.md(cell, tctx) : '';
  const levelHtml = (lv, i) => `<section class="t-level t-level-${i + 1}" id="level-${i + 1}" aria-labelledby="level-${i + 1}-h">
<h2 id="level-${i + 1}-h"><span class="lv ${LEVEL_CLASS[i]}">${esc(lv.name)}</span><span class="t-level-t">${esc(lv.title)}</span></h2>
<div class="table-wrap"><table class="t-table"><thead><tr><th scope="col">情况</th><th scope="col">出自</th></tr></thead>
${lv.groups.map((gr) => `<tbody>${gr.name ? `<tr class="t-group"><th scope="rowgroup" colspan="2">${esc(gr.name)}</th></tr>` : ''}${gr.rows.map((r) => `<tr><td>${mark('TRIAGE', 'row', R.md(r.raw, tctx))}</td><td class="t-from">${fromLinks(r.from)}</td></tr>`).join('')}</tbody>`).join('\n')}
</table></div>
</section>`;
  const triageBody = `
<header class="page-head">
<p class="crumb"><span class="mono">TRIAGE.md</span></p>
<h1>${esc(triage.title)}</h1>
<p>${R.md(triage.intro, tctx)}</p>
<p>${R.md(triage.unsure, tctx)}</p>
<nav class="t-jump" aria-label="四档"><span class="t-jump-k">跳到</span><ol>${triage.levels.map((lv, i) => `<li><a href="#level-${i + 1}">${esc(lv.name)}</a></li>`).join('')}</ol></nav>
</header>
${triage.levels.map(levelHtml).join('\n')}
<p class="t-foot">${R.md(triage.footnote, tctx)}</p>
<section class="t-numbers" id="numbers" aria-labelledby="numbers-h">
<h2 id="numbers-h">共用数字</h2>
<div class="table-wrap"><table class="n-table"><thead><tr><th scope="col">数字</th><th scope="col">用在哪</th><th scope="col">出处条目</th><th scope="col">原始出处</th></tr></thead><tbody>
${triage.numbers.map((c) => `<tr>${c.map((x, j) => `<td data-label="${['数字', '用在哪', '出处条目', '原始出处'][j]}">${mark('TRIAGE', 'num', R.md(x, tctx))}</td>`).join('')}</tr>`).join('\n')}
</tbody></table></div>
</section>
<section id="exceptions" aria-labelledby="exc-h">
<h2 id="exc-h">几处有意的不同</h2>
<p>${R.md(triage.exceptionsLead, tctx)}</p>
<ul>${triage.exceptions.map((x) => `<li>${R.md(x, tctx)}</li>`).join('')}</ul>
<p>${R.md(triage.closing, tctx)}</p>
</section>`;
  const rowsOf = (lv) => lv.groups.reduce((a, g) => a + g.rows.length, 0);
  put('triage.html', page({ title: '去医院速查｜Oh My Kiddo', desc: '全书就医分档汇总：打 120、马上去医院、尽快去、在家观察。', body: triageBody, ctx: tctx, nav: topNav('triage'), insp: outline('四档', [...triage.levels.map((lv, i) => [`#level-${i + 1}`, esc(lv.name), rowsOf(lv)]), ['#numbers', '共用数字', triage.numbers.length], ['#exceptions', '几处有意的不同', null]]), url: 'triage.html', kind: 'triage', D }));

  // 关于页：怎么读、证据等级和层、靠不住的地方、免责声明、许可
  const actx = { prefix: '', stage: null };
  const aboutPart = (id, h, md) => `<section id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(h)}</h2>\n${R.blocksHtml(blocks(md), actx, 1)}</section>`;
  const disc = blocks(disclaimerMd);
  const discTitle = disc.find((b) => b.k === 'h' && b.level === 1);
  const aboutParts = [['about', '这是什么'], ['howto', '这本书怎么用'], ['evidence', '证据等级和层'], ['badges', '条目顶上的标签'], ['reliability', '靠谱和靠不住的地方'], ['disclaimer', '免责声明'], ['license', '许可']];
  const aboutBody = `
<header class="page-head">
<p class="crumb"><span class="mono">README.md</span><span class="mono">DISCLAIMER.md</span></p>
<h1>怎么读这本书</h1>
<p>下面几段照搬仓库首页的说明和免责声明。</p>
<nav class="t-jump" aria-label="本页"><span class="t-jump-k">本页</span><ol>${aboutParts.map(([h, t]) => `<li><a href="#${h}">${t}</a></li>`).join('')}</ol></nav>
</header>
${aboutPart('about', '这是什么', mdSection(readme, '## 这是什么'))}
${aboutPart('howto', '这本书怎么用', mdSection(readme, '## 这本书怎么用'))}
${aboutPart('evidence', '证据等级怎么看', mdSection(readme, '## 证据等级怎么看'))}
<section id="badges" aria-labelledby="badges-h"><h2 id="badges-h">条目顶上的标签</h2>
<p>每条标题下面有一排小标签：这一条按哪个年龄段写（不满 1 岁、1 到 3 岁，或者都适用的「0 到 3 岁」）；家长来问时手上的事有多急（「马上关注」是事情正在发生，「及时处理」是孩子正病着、几个小时内要拿主意，不赶时间的「日常了解」不标）；这一条属于哪一层（红线、原则、经验），证据等级，最近一次复核的日期，再加上从条目的成本标签换算来的几个词，方便一眼看出要花多少钱和时间、要不要坚持、能避免多大的麻烦。成本标签是条目作者的粗略估计，不是医疗内容；「口径」待定的条目不显示这一项。</p>
<div class="table-wrap"><table><thead><tr><th scope="col">标签</th><th scope="col">说的是</th><th scope="col">可能的词</th></tr></thead><tbody>
${Object.entries(TAG_BADGES).map(([k, m]) => `<tr><td>${k}</td><td>${esc(TAG_MEANING[k])}</td><td>${Object.values(m).filter(Boolean).join('、')}</td></tr>`).join('')}
</tbody></table></div>
</section>
${aboutPart('reliability', '怎么保证靠谱，以及靠不住的地方', mdSection(readme, '## 怎么保证靠谱，以及靠不住的地方'))}
<section id="disclaimer" class="disclaimer" aria-labelledby="disclaimer-h"><h2 id="disclaimer-h">${R.md(discTitle.raw, actx)}</h2>
${mark('DISCLAIMER', 'all', R.blocksHtml(disc.filter((b) => b !== discTitle), actx, 1))}</section>
${aboutPart('license', '许可', mdSection(readme, '## 许可'))}`;
  put('about.html', page({ title: '怎么读和免责声明｜Oh My Kiddo', desc: '怎么读这本书、证据等级 A/B/C、红线/原则/经验三层，以及免责声明。', body: aboutBody, ctx: actx, nav: topNav('about'), insp: outline('本页', aboutParts.map(([h, t]) => [`#${h}`, t, null])), url: 'about.html', kind: 'about', D }));

  // 出处库：sources.md 原样排版
  const sourcesMd = read(path.join(ROOT, 'sources.md'));
  const sb = blocks(sourcesMd);
  const sTitle = sb.find((b) => b.k === 'h' && b.level === 1);
  const sHeads = sb.filter((b) => b.k === 'h' && b.level === 2);
  const slug = (t) => `s-${sHeads.findIndex((b) => b.raw === t) + 1}`;
  const sBody = sb.filter((b) => b !== sTitle).map((b) => {
    if (b.k === 'h' && b.level === 2) return `<h2 id="${slug(b.raw)}">${R.md(b.raw, actx)}</h2>`;
    return R.blocksHtml([b], actx, 1);
  }).join('\n');
  const tablesAfter = (h) => { const i = sb.indexOf(h); const j = sb.findIndex((b, k) => k > i && b.k === 'h' && b.level === 2); return sb.slice(i + 1, j < 0 ? undefined : j).filter((b) => b.k === 'table').reduce((a, t) => a + t.rows.length, 0); };
  put('sources.html', page({ title: '出处库｜Oh My Kiddo', desc: '全书用到的指南、法规、科普和研究出处。', body: `<header class="page-head"><p class="crumb"><span class="mono">sources.md</span></p><h1>${R.md(sTitle.raw, actx)}</h1></header>\n<div class="md-page">${sBody}</div>`, ctx: actx, nav: topNav('sources'), insp: outline('本页', sHeads.map((h) => [`#${slug(h.raw)}`, esc(stripMd(h.raw)), tablesAfter(h) || null])), url: 'sources.html', kind: 'sources', D }));

  // 核对看板：数字从题库里数，下面是 STATUS.md 原样
  const statusMd = read(path.join(ROOT, 'STATUS.md'));
  const stb = blocks(statusMd);
  const stTitle = stb.find((b) => b.k === 'h' && b.level === 1);
  put('status.html', page({ title: '核对看板｜Oh My Kiddo', desc: '全书进度：哪些问题写完了、核对到哪一步。', body: `<header class="page-head"><p class="crumb"><span class="mono">STATUS.md</span></p><h1>${R.md(stTitle.raw, actx)}</h1></header>\n${statusKpis}\n${statusTable(actx)}\n<div class="md-page">${R.blocksHtml(stb.filter((b) => b !== stTitle), actx, 0)}</div>`, ctx: actx, nav: topNav('status'), insp: facts, url: 'status.html', kind: 'status', D }));

  // 搜索
  const index = entries.map((e) => ({
    id: e.id, q: e.q, t: stripMd(e.title), s: e.stage, sn: reg.stages[e.stage], u: `q/${e.id}.html`, r: e.isRed ? 1 : 0,
    b: ['怎么做', '家长经验（C）', '备注', '成本'].map((k) => fieldLines(e.text, k) || [])
      .map((ls) => ls.map((l) => stripMd(l).replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim()).join(' ')).join(' '),
  }));
  put('search-index.js', `// 生成物，别手改：node tools/build-site.mjs\nwindow.YW_INDEX=${JSON.stringify(index)};\n`);
  const searchBody = `
<header class="page-head">
<h1>搜索</h1>
<form class="search-form" action="search.html" method="get" role="search" id="search-form">
<label for="q">搜问题、结论或症状，几个词用空格隔开</label>
<div class="search-row"><input id="q" name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="比如：烫伤 水疱"><button type="submit">搜索</button></div>
</form>
<noscript><p class="note">搜索要用到浏览器里的 JavaScript（不联网，在你的设备上搜）。关掉了的话，请用<a href="index.html#toc">目录</a>。</p></noscript>
</header>
<p class="search-status" id="search-status" role="status" aria-live="polite"></p>
<ol class="results" id="results"></ol>`;
  put('search.html', page({ title: '搜索｜Oh My Kiddo', desc: `在全书 ${entries.length} 个问题里搜索，离线，在你的设备上完成。`, body: searchBody, ctx: top, nav: topNav('search'), scripts: ['search-index.js', 'assets/search.js'], url: 'search.html', kind: 'search', D }));

  // 404：Pages 对任何不存在的路径都返回它，链接写相对首页的（网站在项目子路径下，不能用 / 开头）
  put('404.html', page({ title: '找不到这一页｜Oh My Kiddo', desc: '找不到这一页', ctx: top, nav: topNav(''), kind: '404', D, body: `<header class="page-head"><h1>找不到这一页</h1><p>可能是链接写错了。请从<a href="index.html#toc">目录</a>找，或者<a href="search.html">搜索</a>。</p></header>` }));

  // 静态资源
  const assets = path.join(ROOT, 'tools', 'site');
  for (const f of fs.readdirSync(assets)) put(`assets/${f}`, read(path.join(assets, f)));
  // 分享卡片图：和仓库的 GitHub 社交预览图是同一张（1280×640），二进制原样拷。
  put('assets/og.png', fs.readFileSync(path.join(ROOT, 'assets', 'social-preview.png')));
  put('.nojekyll', '');

  if (write) {
    fs.rmSync(OUT, { recursive: true, force: true });
    for (const [rel, s] of files) {
      const p = path.join(OUT, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, s);
    }
  }
  return { entries, byId, triage, tip, files, reg };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = build();
  const bytes = [...r.files.values()].reduce((a, s) => a + Buffer.byteLength(s), 0);
  console.log(`✓ site/：${r.entries.length} 条（红线 ${r.entries.filter((e) => e.isRed).length}），${r.files.size} 个文件，${(bytes / 1024).toFixed(0)} KB`);
  console.log('  下一步：node tools/test-site.mjs，然后 python3 -m http.server 8790 -d site');
}
