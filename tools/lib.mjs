// 共用：读写 GitHub Issues、条目格式检查、进度看板。只用 Node 自带模块 + gh 命令行。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REG = path.join(ROOT, 'registry.json');
export const ENTRIES = path.join(ROOT, 'entries');
export const STATUS_FILE = path.join(ROOT, 'STATUS.md');

export const STATUSES = ['待办', '问你', '起草', '核对', '完成', '合并', '搁置'];
export const OPEN_STATUSES = ['待办', '问你', '起草', '核对'];
export const ACTIVE = ['问你', '起草', '核对'];
// 允许的状态变化。合并、搁置用各自的命令。
export const FLOW = {
  待办: ['问你', '起草'],
  问你: ['起草'],
  起草: ['核对', '问你'],
  核对: ['完成', '起草'],
  完成: ['起草'],
  搁置: ['待办'],
  合并: [],
};
// 往回走必须写理由
export const BACKWARD = new Set(['起草>问你', '核对>起草', '完成>起草', '搁置>待办']);
export const TAGS = ['经验', '起草', '核对', '问题', '决定', '交接', '备注', '审视'];
// 改进任务：跨多条条目的修改（比如「全书术语加解释」），不进题库，标题是「T编号 任务」
export const TASK_LABEL = '类型:改进';
export const TASK_RE = /^(T\d{2}) (.+)$/;
export const LAYER_LABELS = { '①': '层:① 红线', '②': '层:② 原则', '③': '层:③ 经验' };
export const HANDOFF_LABEL = '元:交接';
export const MINE_LABEL = '你提过';
export const ID_RE = /^(Q\d{3}) (.+)$/;
export const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT }).toString().trim();
  const m = url.match(/github\.com[:/](.+?)(\.git)?$/);
  if (!m) throw new Error(`看不懂 origin 地址：${url}`);
  return m[1];
}

// 用仓库主人的账号调 gh（本机可能登了多个账号，这样不用切换默认账号）
let TOKEN = null;
function ownerToken() {
  if (process.env.GITHUB_ACTIONS) return process.env.GH_TOKEN;
  if (TOKEN) return TOKEN;
  const owner = repo().split('/')[0];
  try {
    TOKEN = execFileSync('gh', ['auth', 'token', '--hostname', 'github.com', '--user', owner], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    throw new Error(`本机 gh 没登录 ${owner}。先跑：gh auth login --hostname github.com --git-protocol https --web（浏览器里登 ${owner}）`);
  }
  return TOKEN;
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// GitHub 对连续发评论有「次级限流」（submitted too quickly / secondary rate limit）：
// 被拒的请求不会生效，等一会儿原样重发即可；写操作之间留 1 秒，少撞限流。
export function gh(args) {
  const write = !(args[0] === 'api' && args[1] === 'graphql' && args.includes('--paginate')) && !['view', 'list', 'status'].includes(args[1]);
  for (let attempt = 0; ; attempt++) {
    if (write) pause(1000);
    try {
      return execFileSync('gh', args, {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 << 20,
        env: { ...process.env, GH_TOKEN: ownerToken() },
      }).toString();
    } catch (e) {
      const msg = String(e.stderr || e.message);
      if (attempt < 24 && /submitted too quickly|secondary rate limit/i.test(msg)) {
        const wait = Math.min(60000 * (attempt + 1), 300000);
        process.stderr.write(`GitHub 限流，${wait / 1000} 秒后重试……\n`);
        pause(wait);
        continue;
      }
      throw e;
    }
  }
}

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function stageLabel(n, name) {
  return `关卡:${String(n).padStart(2, '0')} ${name}`;
}

export function layerLabels(layer) {
  return Object.entries(LAYER_LABELS).filter(([k]) => layer.includes(k)).map(([, v]) => v);
}

export function issueBody({ stage, stageName, layer, hints, refs }) {
  return [
    `**关卡**：第 ${stage} 关 ${stageName}`,
    `**层**：${layer}`,
    `**可能的出处（未核实）**：${hints}`,
    `**原书 / 样例**：${refs}`,
    '',
    '条目写好后放在仓库 `entries/` 下，文件名就是这个问题的编号。讨论用评论，每条评论第一行写标签：`## [经验]` `[起草]` `[核对]` `[问题]` `[决定]` `[备注]`。',
  ].join('\n');
}

export function comment(tag, text) {
  if (!TAGS.includes(tag)) throw new Error(`标签只能是：${TAGS.join(' / ')}`);
  const t = String(text || '').trim();
  if (!t) throw new Error('内容不能为空');
  return `## [${tag}] ${today()}\n\n${t}`;
}

export function stagesFromLabels() {
  const names = JSON.parse(gh(['label', 'list', '-R', repo(), '--limit', '200', '--json', 'name']) || '[]').map((x) => x.name);
  const stages = {};
  for (const n of names) {
    const m = n.match(/^关卡:(\d+) (.+)$/);
    if (m) stages[Number(m[1])] = m[2];
  }
  return stages;
}

const QUERY = `query($owner:String!,$name:String!,$endCursor:String){repository(owner:$owner,name:$name){issues(first:50,after:$endCursor,orderBy:{field:CREATED_AT,direction:ASC}){pageInfo{hasNextPage endCursor} nodes{number title state stateReason labels(first:30){nodes{name}} comments(last:100){nodes{body createdAt authorAssociation author{login}}}}}}}`;

// 拉下全部 issue，整理成统一结构
export function fetchAll() {
  const [owner, name] = repo().split('/');
  const out = gh(['api', 'graphql', '--paginate', '-F', `owner=${owner}`, '-F', `name=${name}`, '-f', `query=${QUERY}`, '--jq', '.data.repository.issues.nodes[] | @json']);
  const issues = out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((n) => {
    const labels = n.labels.nodes.map((x) => x.name);
    const m = n.title.match(ID_RE);
    const statusLabels = labels.filter((l) => l.startsWith('状态:'));
    const stageL = labels.filter((l) => l.startsWith('关卡:'));
    return {
      number: n.number,
      title: n.title,
      // 只有带关卡标签的「Q编号 问题」才算题库里的问题；别的 issue（读者反馈、纠错、投稿）不进题库
      id: m && stageL.length ? m[1] : null,
      q: m ? m[2] : n.title,
      open: n.state === 'OPEN',
      stateReason: n.stateReason,
      labels,
      statusLabels,
      status: statusLabels.length === 1 ? statusLabels[0].slice(3) : null,
      stageLabels: stageL,
      stage: stageL.length === 1 ? Number(stageL[0].match(/^关卡:(\d+)/)[1]) : null,
      layers: Object.keys(LAYER_LABELS).filter((k) => labels.includes(LAYER_LABELS[k])),
      mine: labels.includes(MINE_LABEL),
      isHandoff: labels.includes(HANDOFF_LABEL),
      isTask: labels.includes(TASK_LABEL),
      taskId: labels.includes(TASK_LABEL) ? (n.title.match(TASK_RE) || [])[1] || null : null,
      // 只认维护者和协作者写的流程评论；读者在 Q 问题下的评论照常显示，但不算 [核对] / [决定]
      comments: n.comments.nodes.filter((c) => TRUSTED.includes(c.authorAssociation)),
      allComments: n.comments.nodes,
    };
  });
  return issues;
}

export function feedback(issues) {
  return issues.filter((i) => !i.id && !i.isHandoff && !i.isTask);
}

export function tasks(issues) {
  return issues.filter((i) => i.isTask).sort((a, b) => (a.taskId || '').localeCompare(b.taskId || ''));
}

export function findTask(issues, id) {
  const t = issues.find((i) => i.taskId === id);
  if (!t) throw new Error(`没有 ${id}`);
  return t;
}

export function nextTaskId(issues) {
  const max = Math.max(0, ...tasks(issues).map((t) => Number((t.taskId || 'T0').slice(1))));
  return 'T' + String(max + 1).padStart(2, '0');
}

export function questions(issues) {
  return issues.filter((i) => i.id).sort((a, b) => a.id.localeCompare(b.id));
}

export function findQ(issues, id) {
  const q = issues.find((i) => i.id === id);
  if (!q) throw new Error(`没有 ${id}`);
  return q;
}

export function handoffIssue(issues) {
  const h = issues.filter((i) => i.isHandoff);
  if (h.length !== 1) throw new Error(`带「${HANDOFF_LABEL}」标签的 issue 应该正好一个，现在 ${h.length} 个`);
  return h[0];
}

export function nextId(issues) {
  const max = Math.max(0, ...questions(issues).map((q) => Number(q.id.slice(1))));
  return 'Q' + String(max + 1).padStart(3, '0');
}

export function commentTags(q) {
  return q.comments.map((c) => (c.body.match(/^## \[(.+?)\]/) || [])[1]).filter(Boolean);
}

// 最后一个 [问题] 之后没有 [决定] 或 [经验]，就算还在等你回答
export function hasOpenQuestion(q) {
  const tags = commentTags(q);
  const lastQ = tags.lastIndexOf('问题');
  return lastQ !== -1 && Math.max(tags.lastIndexOf('决定'), tags.lastIndexOf('经验')) < lastQ;
}

// 完成的门槛：最后一次 [核对] 之后，你给过 [决定]
export function approvedAfterCheck(q) {
  const tags = commentTags(q);
  const lastCheck = tags.lastIndexOf('核对');
  return lastCheck !== -1 && tags.lastIndexOf('决定') > lastCheck;
}

export function lastHandoff(issues) {
  const h = issues.find((i) => i.isHandoff);
  const c = h?.comments.filter((x) => x.body.startsWith('## [交接]'));
  return c?.length ? c[c.length - 1].body : null;
}

export function entryPath(id) {
  return path.join(ENTRIES, `${id}.md`);
}

// 条目格式检查。返回问题清单，空数组表示通过。
// 「来源」一行按「；」分成几条：括号里的分号不算（「说明书（第三方转录；药监局范本没找到）」是一条）
export function splitSources(line) {
  const out = [];
  let depth = 0, cur = '';
  for (const c of line) {
    if (c === '（' || c === '(') depth++;
    else if ((c === '）' || c === ')') && depth > 0) depth--;
    if (c === '；' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function lintEntry(q, { final = false } = {}) {
  const p = entryPath(q.id);
  if (!fs.existsSync(p)) return [`${q.id}：缺条目文件 entries/${q.id}.md`];
  const t = fs.readFileSync(p, 'utf8');
  const errs = [];
  const need = (re, what) => {
    if (!re.test(t)) errs.push(`${q.id}：条目缺「${what}」`);
  };
  need(/^### .+/m, '### 标题');
  need(/^<!-- 成本标签: .*钱=.*时间=.*毅力=.*收益=.*-->/m, '成本标签（钱 / 时间 / 毅力 / 收益）');
  need(/^<!-- 应用: .*月龄=.*情况=.*类别=.*-->/m, '应用标签（月龄 / 情况 / 类别）');
  need(/^<!-- 应用: .* 紧急=(马上|今天|平时)( \S+)* -->$/m, '应用标签里的紧急程度（紧急=马上 / 今天 / 平时，T18）');
  need(/^- 怎么做：\S/m, '怎么做');
  need(/^- 依据：\S/m, '依据');
  need(/^- 证据等级：[ABC]\b/m, '证据等级（A / B / C）');
  need(/^- 来源：\S/m, '来源');
  need(/^- 复核：\d{4}-\d{2}-\d{2}/m, '复核日期');
  if (q.layers.includes('①')) {
    need(/^> 原文/m, '红线层要照抄官方原文（> 原文…）');
    need(/未经医生审核/, '红线层要标「未经医生审核」');
  }
  if (q.layers.length === 1 && q.layers[0] === '③') need(/^- 证据等级：C\b/m, '纯经验条目证据等级只能是 C');
  const plain = (t.match(/^- 怎么做：[\s\S]*?(?=^- 依据|^> 原文)/m) || [''])[0] + (t.match(/^- 家长经验.*$/m) || [''])[0];
  const bold = (plain.match(/\*\*[^*]+\*\*/g) || []).length;
  if (bold < 3 || bold > 8) errs.push(`${q.id}：「怎么做」和家长经验里加粗 ${bold} 处，要 3 到 8 处`);
  if (!/^- 来源：.*<https?:\/\//m.test(t)) errs.push(`${q.id}：来源里至少要有一个链接 <https://…>`);
  // 提到别的条目要用链接 [Q005](Q005.md)，而且那一条得存在
  for (const m of t.matchAll(/\]\((Q\d{3})\.md\)/g)) {
    if (!fs.existsSync(entryPath(m[1]))) errs.push(`${q.id}：链接到的 ${m[1]} 不存在`);
  }
  const bare = t.split('\n').filter((l) => !l.startsWith('### ') && !l.startsWith('<!--'))
    .join('\n').replace(/\[[^\]]*\]\([^)]*\)|<https?:[^>]*>/g, '').match(/(?<![A-Za-z0-9])Q\d{3}(?!\d)/g);
  if (bare) errs.push(`${q.id}：提到 ${[...new Set(bare)].join('、')} 没加链接，跑一下 node tools/link-refs.mjs`);
  if (!/DISCLAIMER\.md/.test(t)) errs.push(`${q.id}：条目末尾缺免责声明那一行（见 entries/TEMPLATE.md）`);
  // 有效期：写了就要格式对；过期报错
  const exp = t.match(/^- 有效期：(.*)$/m);
  if (exp) {
    const m = exp[1].match(/^核对到 \d{4}-\d{2}；(\d{4}-\d{2}-\d{2}) 之后需复核/);
    if (!m) errs.push(`${q.id}：有效期格式应为「核对到 YYYY-MM；YYYY-MM-DD 之后需复核」`);
    else if (m[1] < today()) errs.push(`${q.id}：有效期 ${m[1]} 已过，要复核`);
  }
  const title = (t.match(/^### (.+)$/m) || [, ''])[1];
  if ([...title].length > 40) errs.push(`${q.id}：标题 ${[...title].length} 字，不能超过 40 字`);
  if (!/^- 依据类型：\S/m.test(t)) errs.push(`${q.id}：缺「依据类型」一行`);
  if (q.layers.includes('①') && !/^> 红线：\S/m.test(t)) errs.push(`${q.id}：红线条目缺「> 红线：」说明行（写明照抄的是什么）`);
  if (!q.layers.includes('①') && /^> 红线：/m.test(t)) errs.push(`${q.id}：有「> 红线：」说明行，Issue 却没有层① 标签（网站和小程序会把它当普通条目，不显示 120 提示）；用 node tools/q.mjs layer 补上，或删掉这一行`);
  const types = t.match(/^- 依据类型：(.*)$/m);
  if (types && !types[1].split('、').every((x) => EVIDENCE_TYPES.includes(x.trim()))) errs.push(`${q.id}：依据类型只能是 ${EVIDENCE_TYPES.join('、')}，用「、」隔开`);
  if (final && /待核/.test(t)) errs.push(`${q.id}：完成的条目里还有「待核」`);
  return errs;
}

export const EVIDENCE_TYPES = ['法规标准', '指南共识', '研究', '科普', '经验'];

// 还在迁移中的要求：只提醒、不报错（T14 标题字数；有效期快到期）
// 跨条目检查：月龄范围和「同题」（问题为核心改版，T19）。
// 同一个问题在不同年龄答案不同时，各年龄版本是独立条目，年龄版本在标签行写 同题=最早那条的编号。
// 规则：月龄写成 起-止（0 到 36 之间，起 < 止）；同题 指向的条目必须存在、自己不能再写同题；
// 同一组里各条的月龄不能重叠。返回问题清单，空数组表示通过。
export function lintGroups(ids) {
  const errs = [];
  const info = new Map();
  for (const id of ids) {
    const p = entryPath(id);
    if (!fs.existsSync(p)) continue;
    const line = (fs.readFileSync(p, 'utf8').match(/^<!-- 应用: (.*) -->$/m) || [])[1] || '';
    const age = /(?:^|\s)月龄=(\d+)-(\d+)(?:\s|$)/.exec(line);
    const group = (/(?:^|\s)同题=(\S+)(?:\s|$)/.exec(line) || [])[1] || null;
    if (!age) { errs.push(`${id}：月龄要写成「起-止」，比如 0-12、12-36`); continue; }
    const lo = Number(age[1]), hi = Number(age[2]);
    if (!(lo >= 0 && hi <= 36 && lo < hi)) errs.push(`${id}：月龄 ${lo}-${hi} 不对，要在 0 到 36 之间、起比止小`);
    if (group && !/^Q\d{3}$/.test(group)) errs.push(`${id}：同题=${group} 要写成 Q 编号`);
    info.set(id, { lo, hi, group });
  }
  const heads = new Map();
  for (const [id, x] of info) {
    if (!x.group) continue;
    const head = info.get(x.group);
    if (x.group === id) { errs.push(`${id}：同题不能指向自己`); continue; }
    if (!head) { errs.push(`${id}：同题=${x.group} 这条不存在`); continue; }
    if (head.group) errs.push(`${id}：同题=${x.group}，但 ${x.group} 自己也写了同题；一组只认最早那条`);
    if (!heads.has(x.group)) heads.set(x.group, [[x.group, head]]);
    heads.get(x.group).push([id, x]);
  }
  for (const members of heads.values()) {
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
      const [a, x] = members[i], [b, y] = members[j];
      if (x.lo < y.hi && y.lo < x.hi) errs.push(`${b}：和同一组的 ${a} 月龄重叠（${y.lo}-${y.hi} 和 ${x.lo}-${x.hi}）`);
    }
  }
  return errs;
}

export function lintPending(q) {
  const p = entryPath(q.id);
  if (!fs.existsSync(p)) return [];
  const t = fs.readFileSync(p, 'utf8');
  const out = [];

  const exp = t.match(/^- 有效期：核对到 \d{4}-\d{2}；(\d{4}-\d{2}-\d{2})/m);
  if (exp) {
    const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    if (exp[1] >= today() && exp[1] <= soon) out.push(`${q.id}：有效期 ${exp[1]} 快到了，30 天内要复核`);
  }
  return out;
}

export function gitShow(rel) {
  try {
    return execFileSync('git', ['show', `HEAD:${rel}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  } catch {
    return null;
  }
}

export function snapshot(issues, stages) {
  return {
    note: '由 node tools/check.mjs --write 从 GitHub Issues 生成的镜像，用来发现被删的问题，也是离线备份。别手改。',
    stages,
    questions: questions(issues).map((q) => ({ id: q.id, issue: q.number, q: q.q, stage: q.stage, layers: q.layers.join(''), status: q.status })),
  };
}

export function renderStatus(issues, stages) {
  const qs = questions(issues);
  const count = (s) => qs.filter((q) => q.status === s).length;
  const live = qs.filter((q) => q.status !== '合并');
  const done = count('完成');
  const pct = live.length ? Math.round((done / live.length) * 100) : 0;
  const filled = Math.round(pct / 5);
  const lines = [];
  lines.push('# 进度看板', '', '> 由 `node tools/check.mjs --write` 从 GitHub Issues 生成，别手改。', '');
  lines.push(`${'■'.repeat(filled)}${'□'.repeat(20 - filled)} ${pct}%（完成 ${done} / 有效 ${live.length}）`, '');
  lines.push(STATUSES.map((s) => `${s} ${count(s)}`).join(' · '), '');
  const fb = feedback(issues).filter((i) => i.open);
  lines.push(`读者反馈待分拣：${fb.length} 个${fb.length ? '（' + fb.map((i) => `#${i.number}`).join('、') + '）' : ''}`, '');
  const ts = tasks(issues);
  if (ts.length) {
    lines.push('## 改进任务', '', '| 编号 | issue | 任务 | 状态 | 等你回答 |', '|---|---|---|---|---|');
    for (const x of ts) lines.push(`| ${x.taskId || '？'} | #${x.number} | ${x.q.replace(TASK_RE, '$2')} | ${x.open ? '进行中' : '已关闭'} | ${hasOpenQuestion(x) ? '是' : ''} |`);
    lines.push('');
  }

  lines.push('## 按关卡', '', '| 关 | 名称 | 总数 | 完成 | 进行中 | 待办 |', '|---|---|---|---|---|---|');
  for (const [n, name] of Object.entries(stages)) {
    const s = qs.filter((q) => String(q.stage) === n && q.status !== '合并');
    const c = (f) => s.filter(f).length;
    lines.push(`| ${n} | ${name} | ${s.length} | ${c((q) => q.status === '完成')} | ${c((q) => ACTIVE.includes(q.status))} | ${c((q) => q.status === '待办')} |`);
  }

  const active = qs.filter((q) => ACTIVE.includes(q.status));
  lines.push('', '## 进行中', '');
  if (!active.length) lines.push('（无）');
  for (const q of active) lines.push(`- ${q.id}（#${q.number}）【${q.status}】${q.q}`);

  const open = qs.filter(hasOpenQuestion);
  lines.push('', '## 等你回答', '');
  if (!open.length) lines.push('（无）');
  for (const q of open) lines.push(`- ${q.id}（#${q.number}）${q.q}：看最后一条 [问题]，没回就按默认答案做`);


  lines.push('', '## 全部问题', '', '| 编号 | issue | 关 | 问题 | 层 | 状态 |', '|---|---|---|---|---|---|');
  for (const q of qs) lines.push(`| ${q.id} | #${q.number} | ${q.stage} | ${q.mine ? '✋ ' : ''}${q.q} | ${q.layers.join('')} | ${q.status} |`);
  return lines.join('\n') + '\n';
}
