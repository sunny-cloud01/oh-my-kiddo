#!/usr/bin/env node
// 检查：问题有没有被删、状态合不合法、条目格式齐不齐。
//   node tools/check.mjs           只检查
//   node tools/check.mjs --write   检查通过后，重新生成 registry.json（镜像）和 STATUS.md（看板）
//   node tools/check.mjs --strict  连不上 GitHub 也算失败（自动检查用）
import fs from 'node:fs';
import path from 'node:path';
import {
  fetchAll, questions, stagesFromLabels, lintEntry, lintGroups, commentTags, approvedAfterCheck, gitShow, snapshot, renderStatus,
  ENTRIES, REG, STATUS_FILE, OPEN_STATUSES, HANDOFF_LABEL, STATUSES,
} from './lib.mjs';

const write = process.argv.includes('--write');
const strict = process.argv.includes('--strict');
const errs = [];

// 上一次提交时的镜像：用来发现被删的问题
const prevText = gitShow('registry.json') ?? (fs.existsSync(REG) ? fs.readFileSync(REG, 'utf8') : null);
const prev = prevText ? JSON.parse(prevText) : null;

let issues;
let stages;
try {
  issues = fetchAll();
  stages = stagesFromLabels();
} catch (e) {
  const msg = e.stderr?.toString().trim() || e.message;
  if (strict) {
    console.error('✗ 连不上 GitHub：' + msg);
    process.exit(1);
  }
  console.warn('⚠ 连不上 GitHub，只检查本地条目格式：' + msg);
  if (prev) {
    for (const q of prev.questions.filter((x) => x.status === '核对' || x.status === '完成')) {
      errs.push(...lintEntry({ id: q.id, layers: q.layers.split('') }, { final: q.status === '完成' }));
    }
  }
  report();
}

const qs = questions(issues);
const ids = new Set();

// 1. 编号：格式、不重复、从 Q001 连续、上次有的这次都还在
// 读者开的反馈 issue（纠错、投稿、提新问题）不进题库，这里不管；维护者分拣后用 q.mjs add 收进来
// 改进任务：编号格式、不重复；关闭的要写理由
{
  const seen = new Set();
  for (const x of issues.filter((i) => i.isTask)) {
    if (!x.taskId) { errs.push(`#${x.number}「${x.title}」：带改进任务标签，但标题不是「T编号 任务」格式`); continue; }
    if (seen.has(x.taskId)) errs.push(`${x.taskId}：编号重复`);
    seen.add(x.taskId);
    if (!x.open && !x.comments.some((c) => /关闭。理由：\S/.test(c.body))) errs.push(`${x.taskId}（#${x.number}）：关了，但没写关闭理由（用 q.mjs task close）`);
  }
}
for (const q of qs) {
  if (ids.has(q.id)) errs.push(`${q.id}：编号重复`);
  ids.add(q.id);
}
const max = Math.max(0, ...qs.map((q) => Number(q.id.slice(1))));
for (let n = 1; n <= max; n++) {
  const id = 'Q' + String(n).padStart(3, '0');
  if (!ids.has(id)) errs.push(`${id}：不见了（中间断号，可能被删了）`);
}
if (prev) {
  for (const p of prev.questions) if (!ids.has(p.id)) errs.push(`${p.id}「${p.q}」：上次提交时还在，现在没了`);
  if (qs.length < prev.questions.length) errs.push(`问题总数从 ${prev.questions.length} 变成 ${qs.length}，只许增加`);
}
const handoffs = issues.filter((i) => i.isHandoff);
if (handoffs.length !== 1) errs.push(`带「${HANDOFF_LABEL}」的 issue 应该正好一个，现在 ${handoffs.length} 个`);

// 2. 标签和开关状态要对得上
for (const q of qs) {
  const t = `${q.id}（#${q.number}）`;
  if (q.statusLabels.length !== 1) { errs.push(`${t}：状态标签要正好一个，现在是 ${q.statusLabels.join('、') || '没有'}`); continue; }
  if (!STATUSES.includes(q.status)) errs.push(`${t}：不认识的状态「${q.status}」`);
  if (q.stageLabels.length !== 1) errs.push(`${t}：关卡标签要正好一个`);
  if (!q.layers.length) errs.push(`${t}：至少要一个层标签`);
  const open = OPEN_STATUSES.includes(q.status);
  if (open && !q.open) errs.push(`${t}：状态是「${q.status}」，issue 却关着`);
  if (!open && q.open) errs.push(`${t}：状态是「${q.status}」，issue 却开着`);
  if (q.status === '完成' && q.stateReason !== 'COMPLETED') errs.push(`${t}：完成的要以「completed」关闭`);
  if ((q.status === '合并' || q.status === '搁置') && q.stateReason !== 'NOT_PLANNED') errs.push(`${t}：${q.status}的要以「not planned」关闭`);

  const bodies = q.comments.map((c) => c.body);
  if (q.status === '合并') {
    const m = bodies.map((b) => b.match(/合并到 (Q\d{3})/)).filter(Boolean).pop();
    if (!m) errs.push(`${t}：合并了，但评论里找不到「合并到 Q编号」`);
    else {
      const target = qs.find((x) => x.id === m[1]);
      if (!target) errs.push(`${t}：合并去向 ${m[1]} 不存在`);
      else if (target.status === '合并') errs.push(`${t}：合并去向 ${m[1]} 自己也合并出去了`);
    }
  }
  if ((q.status === '合并' || q.status === '搁置') && !bodies.some((b) => /理由：\S/.test(b))) errs.push(`${t}：${q.status}了，但没写理由`);

  // 3. 条目：核对和完成的必须有条目且格式齐
  if (q.status === '核对' || q.status === '完成') errs.push(...lintEntry(q, { final: q.status === '完成' }));
  if (q.status === '完成') {
    const tags = commentTags(q);
    if (!tags.includes('核对')) errs.push(`${t}：完成了，但没有 [核对] 记录`);
    if (!approvedAfterCheck(q)) errs.push(`${t}：完成了，但最后一次 [核对] 之后没有 [决定]`);
  }
}

// 3b. 月龄和同题（跨条目，T19）：只看已进核对或完成的条目
errs.push(...lintGroups(qs.filter((q) => q.status === '核对' || q.status === '完成').map((q) => q.id)));

// 4. 条目文件都要对得上一个问题
if (fs.existsSync(ENTRIES)) {
  for (const f of fs.readdirSync(ENTRIES)) {
    if (f === 'TEMPLATE.md' || !f.endsWith('.md')) continue;
    const id = path.basename(f, '.md');
    if (!ids.has(id)) errs.push(`entries/${f}：没有对应的问题`);
  }
}

if (!errs.length && write) {
  fs.writeFileSync(REG, JSON.stringify(snapshot(issues, stages), null, 2) + '\n');
  fs.writeFileSync(STATUS_FILE, renderStatus(issues, stages));
}
report();

function report() {
  if (errs.length) {
    console.error(`✗ 检查没过，${errs.length} 处：`);
    for (const e of errs) console.error('  - ' + e);
    process.exit(1);
  }
  console.log(`✓ 检查通过${issues ? `：${questions(issues).length} 个问题` : '（仅本地）'}${write && issues ? '，已更新 registry.json 和 STATUS.md' : ''}`);
  process.exit(0);
}
