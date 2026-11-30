#!/usr/bin/env node
// 离线检查条目格式，不连 GitHub。给贡献者本地自查和 PR 自动检查用。
//   node tools/lint.mjs              检查 entries/ 下所有条目
//   node tools/lint.mjs Q003 Q010    只检查这几条
// 层（①②③）从 registry.json 里读；新条目还没进题库的，按「②」检查，并提醒维护者先建问题。
import fs from 'node:fs';
import path from 'node:path';
import { lintEntry, lintPending, lintGroups, REG, ENTRIES } from './lib.mjs';

const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
const byId = Object.fromEntries(reg.questions.map((q) => [q.id, q]));
const args = process.argv.slice(2).filter((a) => /^Q\d{3}$/.test(a));
const ids = args.length
  ? args
  : fs.readdirSync(ENTRIES).filter((f) => /^Q\d{3}\.md$/.test(f)).map((f) => path.basename(f, '.md')).sort();

const errs = [];
const notes = [];
const pending = [];
for (const id of ids) {
  const q = byId[id];
  if (!q) notes.push(`${id}：题库里还没有这个问题，按「②」层检查；合并前请维护者用 q.mjs add 建问题`);
  const layers = (q?.layers || '②').split('');
  errs.push(...lintEntry({ id, layers }, { final: q?.status === '完成' }));
  pending.push(...lintPending({ id, layers }));
}
// T19：月龄和同题（跨条目），总是对全部条目查，免得只查一条时漏掉组里的另一条
{
  const all = fs.readdirSync(ENTRIES).filter((f) => /^Q\d{3}\.md$/.test(f)).map((f) => path.basename(f, '.md'));
  errs.push(...lintGroups(all));
}
// T17：同一段「> 原文」一字不差出现在两个条目里，提醒改成只在一处照抄、别处引用（只提醒，不报错）
{
  const seen = new Map();
  for (const id of ids) {
    const p = path.join(ENTRIES, `${id}.md`);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/^> 原文：(.{40,})$/gm)) {
      const key = m[1].replace(/\s+/g, '');
      if (seen.has(key) && seen.get(key) !== id) pending.push(`${id}：有一段原文和 ${seen.get(key)} 一字不差，考虑只在一处照抄（T17）`);
      else seen.set(key, id);
    }
  }
}
for (const n of notes) console.log('ℹ ' + n);
if (pending.length) {
  const show = process.argv.includes('--pending');
  console.log(`ℹ 新规则还没迁移完的提醒 ${pending.length} 处${show ? '：' : '（加 --pending 看明细）'}`);
  if (show) for (const n of pending) console.log('  - ' + n);
}
if (errs.length) {
  console.error(`✗ 条目格式没过，${errs.length} 处：`);
  for (const e of errs) console.error('  - ' + e);
  process.exit(1);
}
console.log(`✓ 条目格式通过：${ids.length} 条`);
