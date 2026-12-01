#!/usr/bin/env node
// 把书变成静态网站，放进 site/（构建产物，不进仓库；GitHub Pages 用 .github/workflows/pages.yml 发布）。
//
//   node tools/build-site.mjs        生成 site/
//   node tools/test-site.mjs         逐字核对网站和 Markdown（不过就别发布）
//   python3 -m http.server 8790 -d site    本地预览
//
// 规矩：Markdown 是唯一真源，网站只换排版、不改字（标题、说人话、红线说明、原文、速查表、免责声明都逐字照搬）；
// 只用 Node 自带模块；不联网；页面不引外部字体、脚本、统计，不写 cookie。
// 网址：第 N 关是 stage-NN.html，条目在关卡页里的锚点是 #Q005；q/Q005.html 是永久短链，跳到条目当前所在的关卡页。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, REG, ENTRIES, lintEntry, EVIDENCE_TYPES } from './lib.mjs';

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
const INLINE_RE = /\*\*([^*]+)\*\*|\[(Q\d{3})\]\((?:\.\.\/|\.\/)?(?:entries\/)?Q\d{3}\.md\)|<(https?:[^>]+)>|\[([^\]]+)\]\(([^)]+)\)/g;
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
    else out.push({ t: 'link', v: m[4], href: m[5] });
    i = re.lastIndex;
  }
  if (i < s.length) out.push({ t: 'text', v: s.slice(i) });
  return out;
}
// 去掉 Markdown 标记后的纯文本（测试和搜索用）
export const stripMd = (s) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[(Q\d{3})\]\([^)]*\)/g, '$1').replace(/<(https?:[^>]+)>/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');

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
const FIELD_RE = /^- (成本|说人话|依据|证据等级|依据类型|来源|复核|有效期|备注|家长经验（C）)：(.*)$/;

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
  for (const name of ['成本', '说人话', '依据', '证据等级', '依据类型', '来源', '复核', '有效期', '备注', '家长经验（C）']) {
    const f = fieldLines(text, name);
    if (f) fields[name] = f;
  }
  for (const k of ['成本', '说人话', '依据', '证据等级', '依据类型', '来源', '复核', '备注']) if (!fields[k]) die(`${q.id}：解析不出「${k}」`);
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
  const known = /^(### |<!--|- (成本|说人话|依据|证据等级|依据类型|来源|复核|有效期|备注|家长经验（C）)：|> (原文：|红线：|本条不是)|>( |$)|\s+\S|$)/;
  for (const line of text.split('\n')) if (!known.test(line) && line !== NOT_REVIEWED) die(`${q.id}：不认识的行「${line.slice(0, 30)}…」`);
  // 引用行（「>」开头）都要有去处：红线说明、页脚，或者某个原文块；漏一行就停
  const qLines = text.split('\n').filter((l) => /^>( |$)/.test(l));
  const placed = qLines.filter((l) => /^> (红线：|本条不是)/.test(l)).length + quotes.reduce((a, x) => a + x.split('\n').length, 0);
  if (placed !== qLines.length) die(`${q.id}：有 ${qLines.length - placed} 行引用没进任何原文块`);
  const tree = (k) => ({ lead: inline(fields[k][0]), ...listTree(fields[k].slice(1)) });
  return {
    id: q.id, q: q.q, stage: q.stage, layers, isRed, title, titleC: inline(title), redNote, quotes,
    plain: tree('说人话'), basis: tree('依据'), notes: tree('备注'),
    cost: inline(fields['成本'].join('')), costRaw: fields['成本'].join(''), tags: costBadges(text, q.id), ...appTags(text, q.id),
    grade, gradeRaw: evRaw, gradeNote: evRaw.slice(1), types: fields['依据类型'][0],
    sources: fields['来源'][0].split('；'),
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
  const refHref = (id, ctx) => {
    const st = stageOf(id);
    if (st == null) die(`链接到的 ${id} 不在网站里`);
    return st === ctx.stage ? `#${id}` : `${ctx.prefix || ''}${stageFile(st)}#${id}`;
  };
  const inl = (nodes, ctx) => nodes.map((n) => {
    let s;
    if (n.t === 'text') return esc(n.v).replace(/\n/g, '<br>');
    if (n.t === 'bold') return `<strong>${esc(n.v).replace(/\n/g, '<br>')}</strong>`;
    if (n.t === 'ref') s = `<a href="${esc(refHref(n.id, ctx))}">${n.id}</a>`;
    else if (n.t === 'url') s = ctx.shortUrls ? `<a class="url" href="${esc(n.v)}" title="${esc(n.v)}" data-full>${esc(shortUrl(n.v))}</a>` : `<a class="url" href="${esc(n.v)}">${esc(n.v)}</a>`;
    else s = `<a href="${esc(href(n.href, ctx))}">${esc(n.v)}</a>`;
    return n.b ? `<strong>${s}</strong>` : s;
  }).join('');
  const md = (s, ctx) => inl(inline(s), ctx);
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
  return { href, refHref, inl, md, tree, items, blocksHtml };
}

// 字段外面包一层注释记号，test-site.mjs 靠它把这一段取出来逐字比对
const mark = (id, field, html) => `<!--f:${id}:${field}-->${html}<!--/f-->`;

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

// 来源里的网址：显示短的，链接是全的
export function shortUrl(u) {
  const x = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (x.length <= 36) return x;
  const [host, ...rest] = x.split('/');
  const first = rest.find(Boolean) || '';
  return `${host}/${first.length > 14 ? first.slice(0, 12) + '…' : first}${rest.length > 1 ? '/…' : ''}`;
}

// 成本：「难在……」那半句单独一行（字不变，只分两段排）
function costHtml(e, R, ctx) {
  const raw = e.costRaw;
  const i = raw.search(/(?<=[。，；])难在/);
  const left = i < 0 ? raw : raw.slice(0, i);
  if (i >= 0 && ((left.match(/\*\*/g) || []).length % 2 || /\[[^\]]*$/.test(left))) die(`${e.id}：成本在「难在」处拆开会拆坏 Markdown`);
  return i < 0 ? `<p class="cost-main">${R.md(raw, ctx)}</p>` : `<p class="cost-main">${R.md(left, ctx)}</p><p class="cost-hard">${R.md(raw.slice(i), ctx)}</p>`;
}

// 一条的版式：头（编号、结论、#）→ 问题 → 一排标签 → 红线的 120 提示 → 说人话（主块）
// → 左标签右内容的表（成本、家长经验、原文、有效期、备注）→ 折起来的依据和来源 → 页脚
function entryHtml(e, R, ctx, tip) {
  const id = e.id;
  const parts = [];
  parts.push(`<article class="entry${e.isRed ? ' is-red' : ''}" id="${id}" aria-labelledby="${id}-t">`);
  parts.push(`<header class="entry-head"><div class="entry-hrow"><span class="qid">${id}</span><h2 class="entry-title" id="${id}-t">${mark(id, '标题', R.inl(e.titleC, ctx))}</h2><a class="permalink" href="#${id}" title="本条链接" aria-label="${id} 本条链接">#</a></div>`);
  parts.push(`<p class="entry-q">${mark(id, '问题', esc(e.q))}</p>`);
  const layerBadges = e.layers.map((l) => `<li class="badge layer layer-${l === '①' ? 'red' : l === '②' ? 'principle' : 'exp'}">${LAYER[l]}</li>`).join('');
  const tagBadges = e.tags.map((t) => `<li class="badge tag" data-tag="${t.k}" title="${esc(TAG_MEANING[t.k])}">${t.label}</li>`).join('');
  const ageBadge = `<li class="badge age" title="这一条按哪个年龄段写">${esc(e.age)}</li>`;
  const urgBadge = URG_BADGES[e.urg] ? `<li class="badge urg urg-${e.urg === '马上' ? 'now' : 'today'}" title="家长来问时手上的事有多急">${URG_BADGES[e.urg]}</li>` : '';
  parts.push(`<ul class="badges" aria-label="标签">${ageBadge}${urgBadge}${layerBadges}<li>${gradeBadge(e.grade)}</li>${tagBadges}<li class="badge reviewed">复核 ${mark(id, '复核', esc(e.reviewed))}</li></ul>`);
  // 同题：同一个问题的其他年龄版本，互相链接
  const kin = (e.siblings || []).map((x) => `<a href="${esc(R.refHref(x.id, ctx))}">${esc(x.age)}看 ${x.id}</a>`);
  if (kin.length) parts.push(`<p class="entry-kin">同一个问题，另一个年龄的答案：${kin.join('；')}</p>`);
  parts.push(`</header>`);
  if (e.isRed) parts.push(call120Html(tip));
  parts.push(`<section class="plain" aria-labelledby="${id}-p"><h3 class="plain-label" id="${id}-p">说人话</h3>${mark(id, '说人话', R.tree(e.plain, ctx))}</section>`);
  const row = (cls, label, inner, sub = '') => `<div class="kv-row kv-${cls}"><dt>${label}${sub ? `<span class="kv-sub">${sub}</span>` : ''}</dt><dd>${inner}</dd></div>`;
  const rows = [];
  rows.push(row('cost', '成本', mark(id, '成本', costHtml(e, R, ctx))));
  if (e.experience) rows.push(row('exp', '家长经验（C）', mark(id, '家长经验（C）', R.tree(e.experience, ctx)), '一家人的经历'));
  if (e.isRed || e.quotes.length) {
    rows.push(row('quoted', '原文', [
      e.isRed ? `<p class="redline-note">${mark(id, '红线', `红线：${R.md(e.redNote, ctx)}`)}</p>` : '',
      e.quotes.map((q, i) => `<blockquote class="quote">${mark(id, `原文${i + 1}`, renderQuote(q, R, ctx))}</blockquote>`).join(''),
      e.isRed ? `<p class="not-reviewed">${mark(id, '未经医生审核', NOT_REVIEWED)}</p>` : '',
    ].join(''), e.isRed ? '照抄官方原文' : ''));
  }
  if (e.validity) rows.push(row('validity', '有效期', `<p>${mark(id, '有效期', R.md(e.validity, ctx))}</p>`));
  rows.push(row('notes', '备注', mark(id, '备注', R.tree(e.notes, ctx))));
  parts.push(`<dl class="kv">${rows.join('')}</dl>`);
  const n = e.sources.length;
  const sec = (label, inner) => `<section class="f"><h4>${label}</h4>${inner}</section>`;
  parts.push(`<details class="more"><summary><span class="more-k">依据和来源</span><span class="more-count">（${n} 条来源）</span></summary><div class="more-body">`);
  parts.push(sec('依据', mark(id, '依据', R.tree(e.basis, ctx))));
  parts.push(sec('证据等级', `<p>${mark(id, '证据等级', `<strong>${e.grade}</strong>${esc(e.gradeNote)}`)}</p><p class="types">依据类型：${mark(id, '依据类型', esc(e.types))}</p>`));
  const srcCtx = { ...ctx, shortUrls: true };
  parts.push(sec(`来源（${n} 条）`, mark(id, '来源', `<ol class="sources" data-count="${n}">${e.sources.map((x, i) => `<li>${R.md(x, srcCtx)}${i < n - 1 ? '；' : ''}</li>`).join('')}</ol>`)));
  parts.push(`</div></details>`);
  parts.push(`<p class="entry-foot">${mark(id, '页脚', R.md(e.footer, ctx))}</p>`);
  parts.push(`</article>`);
  return parts.join('\n');
}

// ---------- 页面外壳 ----------
function tocHtml(reg, entriesByStage, ctx, current) {
  const P = ctx.prefix || '';
  return GROUPS.map((g) => `<div class="toc-group"><p class="toc-group-name">${esc(g.name)}</p><ul>${g.stages.map((n) => {
    const here = n === current;
    const list = here ? `<ol class="toc-entries">${entriesByStage[n].map((e) => `<li><a href="#${e.id}" data-spy="${e.id}"><span class="toc-qid">${e.id}</span><span>${esc(e.q)}</span></a></li>`).join('')}</ol>` : '';
    return `<li${here ? ' class="is-current"' : ''}><a class="toc-stage" href="${P}${stageFile(n)}"${here ? ' aria-current="page"' : ''}><span class="toc-n">${n}</span><span>${esc(reg.stages[n])}</span></a>${list}</li>`;
  }).join('')}</ul></div>`).join('');
}

// 外壳：左边一栏是书的目录（窄屏变成抽屉），右边是正文。每页顶上都有免责一行。
function page({ title, desc, body, ctx, toc, here = '', head = '', scripts = [], url = '' }) {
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
  const links = [['index.html', '封面和目录', 'home'], ['triage.html', '去医院速查', 'triage'], ['about.html', '怎么读和免责声明', 'about']];
  return `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f2f5ef">
<meta name="referrer" content="no-referrer">
${share}
<link rel="icon" href="${P}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${P}assets/site.css">
<script>document.documentElement.classList.add('js')</script>
${head}</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<header class="mbar">
<a class="mbar-brand" href="${P}index.html">Oh My Kiddo</a>
<a class="mbar-menu" href="#sidebar" aria-controls="sidebar" aria-expanded="false">目录</a>
</header>
<div class="shell">
<aside class="sidebar" id="sidebar" aria-label="目录和导航">
<div class="sb-top">
<a class="sb-brand" href="${P}index.html">Oh My Kiddo</a>
<p class="sb-tag">0–3 岁有据可查的养娃手册</p>
<a class="sb-close" href="#">关闭目录</a>
</div>
<form class="sb-search" action="${P}search.html" method="get" role="search">
<label class="vh" for="sb-q">搜索全书</label>
<input id="sb-q" name="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索全书">
</form>
<nav class="sb-links" aria-label="常用">
${links.map(([h, t, k]) => `<a href="${P}${h}"${k === here ? ' aria-current="page"' : ''}>${t}</a>`).join('\n')}
</nav>
<nav class="toc" aria-label="全书目录">${toc}</nav>
</aside>
<div class="content">
<p class="notice"><span data-notice>${esc(NOTICE)}</span><a href="${P}about.html#disclaimer">免责声明</a></p>
<main id="main" tabindex="-1">
${body}
</main>
<footer class="site-foot">
<p>Oh My Kiddo：0–3 岁有据可查的养娃手册。内容按 <a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans">CC BY 4.0</a> 许可发布，网页由仓库里的 Markdown 自动生成，只换排版，不改字。</p>
<p>原文、出处和修改记录在 <a href="${REPO_URL}">GitHub 仓库</a>；发现错误请<a href="${REPO_URL}/issues">提 Issue</a>。本站不用 cookie，不统计访问，不加载外部字体或脚本。</p>
</footer>
</div>
</div>
<a class="scrim" href="#" tabindex="-1" aria-hidden="true"></a>
<script src="${P}assets/site.js" defer></script>
${scripts.map((x) => `<script src="${P}${x}" defer></script>`).join('\n')}
</body>
</html>
`;
}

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
  const groups = new Map();
  for (const e of entries) {
    const head = e.group || e.id;
    if (e.group && !byId[e.group]) die(`${e.id}：同题=${e.group} 不在已完成的条目里`);
    if (!groups.has(head)) groups.set(head, []);
    groups.get(head).push(e);
  }
  for (const list of groups.values()) for (const e of list) e.siblings = list.filter((x) => x !== e);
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

  const files = new Map();
  const put = (rel, s) => files.set(rel, s);
  const top = { prefix: '', stage: null };

  // 首页
  const tagline = (readme.match(/<p align="center"><b>(.+?)<\/b><br>(.+?)<\/p>/) || []);
  if (!tagline[1]) die('README.md：找不到标语那一段');
  const allToc = tocHtml(reg, byStage, top, null);
  const homeBody = `
<header class="cover">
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
<p class="contents-sub">${stageNums.length} 关，${entries.length} 个问题。每关一页，点问题直接到那一条；标「红线」的条目照抄官方原文。</p>
${GROUPS.map((g) => `<section class="c-group" aria-label="${esc(g.name)}"><h3>${esc(g.name)}</h3>${g.stages.map((n) => `<div class="c-stage"><h4><a href="${stageFile(n)}">第 ${n} 关　${esc(reg.stages[n])}</a></h4><ol class="c-entries">${byStage[n].map((e) => `<li><a href="${stageFile(n)}#${e.id}"><span class="c-qid">${e.id}</span><span class="c-q">${esc(e.q)}</span>${e.isRed ? '<span class="c-red">红线</span>' : ''}</a></li>`).join('')}</ol></div>`).join('')}</section>`).join('\n')}
</section>`;
  put('index.html', page({ title: `Oh My Kiddo：${tagline[1]}`, desc: tagline[2], body: homeBody, ctx: top, toc: allToc, here: 'home', url: 'index.html' }));

  // 关卡页
  order.forEach((n, i) => {
    const ctx = { prefix: '', stage: n };
    const g = GROUPS.find((x) => x.stages.includes(n));
    const prev = order[i - 1], next = order[i + 1];
    const list = byStage[n];
    const body = `
<header class="stage-head">
<h1>第 ${n} 关　${esc(reg.stages[n])}</h1>
<p class="stage-sub">属于「${esc(g.name)}」，${list.length} 个问题。</p>
<nav class="stage-toc" aria-label="本关问题"><ol>${list.map((e) => `<li><a href="#${e.id}"><span class="toc-qid">${e.id}</span><span>${esc(e.q)}</span></a></li>`).join('')}</ol></nav>
</header>
${list.map((e) => entryHtml(e, R, ctx, tip)).join('\n')}
<nav class="pager" aria-label="上一关和下一关">
${prev ? `<a class="pager-prev" href="${stageFile(prev)}"><span class="pager-k">上一关</span><span>第 ${prev} 关　${esc(reg.stages[prev])}</span></a>` : '<span></span>'}
${next ? `<a class="pager-next" href="${stageFile(next)}"><span class="pager-k">下一关</span><span>第 ${next} 关　${esc(reg.stages[next])}</span></a>` : '<span></span>'}
</nav>`;
    put(stageFile(n), page({ title: `第 ${n} 关 ${reg.stages[n]}｜Oh My Kiddo`, desc: `Oh My Kiddo 第 ${n} 关「${reg.stages[n]}」：${list.map((e) => e.q).join('；').slice(0, 120)}`, body, ctx, toc: tocHtml(reg, byStage, ctx, n), url: stageFile(n) }));
  });

  // 永久短链 q/Q005.html → 条目所在关卡页
  for (const e of entries) {
    const target = `../${stageFile(e.stage)}#${e.id}`;
    put(`q/${e.id}.html`, `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e.id} ${esc(e.title)}｜Oh My Kiddo</title>
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<link rel="canonical" href="${esc(target)}">
<link rel="stylesheet" href="../assets/site.css">
</head>
<body>
<main class="redirect">
<p class="notice"><span data-notice>${esc(NOTICE)}</span><a href="../about.html#disclaimer">免责声明</a></p>
<p>${e.id}：<a href="${esc(target)}">${esc(e.title)}</a></p>
</main>
</body>
</html>
`);
  }

  // 速查页
  const tctx = { prefix: '', stage: null };
  const fromLinks = (cell) => cell ? R.md(cell, tctx) : '';
  const levelHtml = (lv, i) => `<section class="t-level t-level-${i + 1}" id="level-${i + 1}" aria-labelledby="level-${i + 1}-h">
<h2 id="level-${i + 1}-h">${esc(lv.title)}</h2>
<div class="table-wrap"><table class="t-table"><thead><tr><th scope="col">情况</th><th scope="col">出自</th></tr></thead>
${lv.groups.map((gr) => `<tbody>${gr.name ? `<tr class="t-group"><th scope="rowgroup" colspan="2">${esc(gr.name)}</th></tr>` : ''}${gr.rows.map((r) => `<tr><td>${mark('TRIAGE', 'row', R.md(r.raw, tctx))}</td><td class="t-from">${fromLinks(r.from)}</td></tr>`).join('')}</tbody>`).join('\n')}
</table></div>
</section>`;
  const triageBody = `
<header class="page-head">
<h1>${esc(triage.title)}</h1>
<p>${R.md(triage.intro, tctx)}</p>
<p>${R.md(triage.unsure, tctx)}</p>
<nav class="t-jump" aria-label="四档"><span class="t-jump-k">跳到</span><ol>${triage.levels.map((lv, i) => `<li><a href="#level-${i + 1}">${esc(lv.name)}</a></li>`).join('')}</ol></nav>
</header>
${triage.levels.map(levelHtml).join('\n')}
<p class="t-foot">${R.md(triage.footnote, tctx)}</p>
<section class="t-numbers" aria-labelledby="numbers-h">
<h2 id="numbers-h">共用数字</h2>
<div class="table-wrap"><table class="n-table"><thead><tr><th scope="col">数字</th><th scope="col">用在哪</th><th scope="col">出处条目</th><th scope="col">原始出处</th></tr></thead><tbody>
${triage.numbers.map((c) => `<tr>${c.map((x, j) => `<td data-label="${['数字', '用在哪', '出处条目', '原始出处'][j]}">${mark('TRIAGE', 'num', R.md(x, tctx))}</td>`).join('')}</tr>`).join('\n')}
</tbody></table></div>
</section>
<section aria-labelledby="exc-h">
<h2 id="exc-h">几处有意的不同</h2>
<p>${R.md(triage.exceptionsLead, tctx)}</p>
<ul>${triage.exceptions.map((x) => `<li>${R.md(x, tctx)}</li>`).join('')}</ul>
<p>${R.md(triage.closing, tctx)}</p>
</section>`;
  put('triage.html', page({ title: '去医院速查｜Oh My Kiddo', desc: '全书就医分档汇总：打 120、马上去医院、尽快去、在家观察。', body: triageBody, ctx: tctx, toc: allToc, here: 'triage', url: 'triage.html' }));

  // 关于页：怎么读、证据等级和层、靠不住的地方、免责声明、许可
  const actx = { prefix: '', stage: null };
  const aboutPart = (id, h, md) => `<section id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(h)}</h2>\n${R.blocksHtml(blocks(md), actx, 1)}</section>`;
  const disc = blocks(disclaimerMd);
  const discTitle = disc.find((b) => b.k === 'h' && b.level === 1);
  const aboutBody = `
<header class="page-head">
<h1>怎么读这本书</h1>
<p>下面几段照搬仓库首页的说明和免责声明。</p>
<nav class="t-jump" aria-label="本页"><span class="t-jump-k">本页</span><ol><li><a href="#about">这是什么</a></li><li><a href="#howto">这本书怎么用</a></li><li><a href="#evidence">证据等级和层</a></li><li><a href="#badges">条目顶上的标签</a></li><li><a href="#reliability">靠谱和靠不住的地方</a></li><li><a href="#disclaimer">免责声明</a></li><li><a href="#license">许可</a></li></ol></nav>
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
  put('about.html', page({ title: '怎么读和免责声明｜Oh My Kiddo', desc: '怎么读这本书、证据等级 A/B/C、红线/原则/经验三层，以及免责声明。', body: aboutBody, ctx: actx, toc: allToc, here: 'about', url: 'about.html' }));

  // 搜索
  const index = entries.map((e) => ({
    id: e.id, q: e.q, t: stripMd(e.title), s: e.stage, sn: reg.stages[e.stage], u: `${stageFile(e.stage)}#${e.id}`, r: e.isRed ? 1 : 0,
    b: ['说人话', '家长经验（C）', '备注', '成本'].map((k) => fieldLines(e.text, k) || [])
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
  put('search.html', page({ title: '搜索｜Oh My Kiddo', desc: `在全书 ${entries.length} 个问题里搜索，离线，在你的设备上完成。`, body: searchBody, ctx: top, toc: allToc, scripts: ['search-index.js', 'assets/search.js'], url: 'search.html' }));

  // 404：Pages 对任何不存在的路径都返回它，链接写相对首页的（网站在项目子路径下，不能用 / 开头）
  put('404.html', page({ title: '找不到这一页｜Oh My Kiddo', desc: '找不到这一页', ctx: top, toc: allToc, body: `<header class="page-head"><h1>找不到这一页</h1><p>可能是链接写错了。请从<a href="index.html#toc">目录</a>找，或者<a href="search.html">搜索</a>。</p></header>` }));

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
