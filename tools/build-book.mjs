#!/usr/bin/env node
// 由条目生成两份给读者看的文件，别手改：
//   CONTENTS.md  目录：按关卡列出每条的结论、层、证据等级
//   BOOK.md      合订本：所有已完成条目按关卡排好，一页读完
// 用法：node tools/build-book.mjs（提交前钩子会自动跑）
import fs from 'node:fs';
import path from 'node:path';
import { REG, ROOT, ENTRIES } from './lib.mjs';

const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
const LAYER = { '①': '红线', '②': '原则', '③': '经验' };
const DISCLAIMER = '> **这不是医疗建议，未经医生审核，不能代替医生的诊断和治疗。** 孩子出现危险信号（叫不醒、抽搐、呼吸困难、嘴唇发紫等），**立刻打 120 或去最近的急诊**，别先翻这本书。详见 [DISCLAIMER.md](DISCLAIMER.md)。';

function entry(id) {
  const p = path.join(ENTRIES, `${id}.md`);
  if (!fs.existsSync(p)) return null;
  const text = fs.readFileSync(p, 'utf8');
  const title = (text.match(/^### (.+)$/m) || [])[1] || '';
  const grade = (text.match(/^- 证据等级：([ABC])/m) || [])[1] || '';
  const reviewed = (text.match(/^- 复核：(\S+)/m) || [])[1] || '';
  const app = (text.match(/^<!-- 应用: (.*) -->$/m) || [])[1] || '';
  const [lo, hi] = ((app.match(/(?:^|\s)月龄=(\d+-\d+)/) || [])[1] || '').split('-').map(Number);
  const age = Number.isFinite(lo) ? ageName(lo, hi) : '';
  const urg = (app.match(/(?:^|\s)紧急=(\S+)/) || [])[1] || '';
  const group = (app.match(/(?:^|\s)同题=(Q\d{3})/) || [])[1] || '';
  return { text, title, grade, reviewed, age, urg, group };
}

// 月龄范围 → 给人看的年龄段（问题为核心改版：不满 1 岁 / 1 到 3 岁；跨两段的写「0 到 3 岁」）
function ageName(lo, hi) {
  if (hi <= 12) return lo === 0 ? '不满 1 岁' : `${lo} 到 ${hi} 个月`;
  if (lo >= 12) return lo === 12 && hi === 36 ? '1 到 3 岁' : `${lo} 到 ${hi} 个月`;
  return lo === 0 && hi === 36 ? '0 到 3 岁' : `${lo} 到 ${hi} 个月`;
}

const byStage = {};
for (const q of reg.questions) (byStage[q.stage] ||= []).push(q);
const done = reg.questions.filter((q) => q.status === '完成');

// 目录
const c = [];
c.push('# 目录', '', '> 由 `node tools/build-book.mjs` 从条目生成，别手改。想一页读完，看 [BOOK.md](BOOK.md)。', '', DISCLAIMER, '');
c.push(`共 ${reg.questions.length} 个问题，已完成 ${done.length} 条。层：红线 = 照抄官方原文的就医红线；原则 = 有指南或研究支持的做法；经验 = 家长经验或公认做法。证据等级见 [README](README.md#证据等级怎么看)。年龄：这条按哪个年龄段写；同一个问题不同年龄答案不同的，各写一条，用「同题」连起来。紧急：家长来问时手上的事有多急（马上 / 今天 / 平时）。`, '');
for (const [n, name] of Object.entries(reg.stages)) {
  c.push(`## 第 ${n} 关 ${name}`, '', '| 编号 | 问题 | 结论 | 年龄 | 紧急 | 层 | 证据 |', '|---|---|---|---|---|---|---|');
  for (const q of byStage[n] || []) {
    const e = entry(q.id);
    const layers = q.layers.split('').map((l) => LAYER[l]).join(' + ');
    const concl = q.status === '完成' && e ? `[${e.title}](entries/${q.id}.md)` : `（${q.status}）`;
    const ageCell = e?.age ? (e.group ? `${e.age}（同题 ${e.group}）` : e.age) : '';
    c.push(`| ${q.id} | ${q.q} | ${concl} | ${ageCell} | ${e?.urg || ''} | ${layers} | ${q.status === '完成' ? e?.grade ?? '' : ''} |`);
  }
  c.push('');
}
fs.writeFileSync(path.join(ROOT, 'CONTENTS.md'), c.join('\n'));

// 合订本
const b = [];
b.push('# Oh My Kiddo · 合订本', '', '> 由 `node tools/build-book.mjs` 从 `entries/` 生成，别手改；要改内容请改 `entries/` 里的条目。', '', DISCLAIMER, '');
b.push(`收录已完成条目 ${done.length} 条。每条的格式：标题是结论；「怎么做」是照着能做的话；「依据」和「来源」可以逐条查到原文；「复核」是最近一次核对日期。`, '');
b.push('## 本书目录', '');
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
for (const [n, name] of Object.entries(reg.stages)) b.push(`- [第 ${n} 关 ${name}](#${slug(`第 ${n} 关 ${name}`)})`);
b.push('');
for (const [n, name] of Object.entries(reg.stages)) {
  const qs = (byStage[n] || []).filter((q) => q.status === '完成');
  if (!qs.length) continue;
  b.push(`## 第 ${n} 关 ${name}`, '');
  for (const q of qs) {
    const e = entry(q.id);
    if (!e) continue;
    const body = e.text.replace(/^<!--[\s\S]*?-->\n?/gm, '').replace(/^> 本条不是医疗建议.*$/m, '').replace(/\]\((Q\d{3})\.md\)/g, (_, id) => `](#${id.toLowerCase()})`).trim();
    const tagline = [e.age, e.urg && `紧急：${e.urg}`, e.group && `同一问题的另一年龄版本见 [${e.group}](#${e.group.toLowerCase()})`].filter(Boolean).join(' · ');
    b.push(`<a id="${q.id.toLowerCase()}"></a>`, '', `**${q.id}｜${q.q}**`, '', tagline ? `*${tagline}*` : '', '', body, '', '---', '');
  }
}
fs.writeFileSync(path.join(ROOT, 'BOOK.md'), b.join('\n'));
console.log(`✓ 已生成 CONTENTS.md（${reg.questions.length} 问）和 BOOK.md（${done.length} 条）`);
