#!/usr/bin/env node
// GitHub Issues 唯一的写入口。用法：node tools/q.mjs help
import fs from 'node:fs';
import {
  gh, repo, fetchAll, questions, findQ, nextId, handoffIssue, commentTags, hasOpenQuestion, approvedAfterCheck, lastHandoff,
  lintEntry, comment, issueBody, stageLabel, layerLabels, stagesFromLabels,
  STATUSES, FLOW, BACKWARD, OPEN_STATUSES, MINE_LABEL, LAYER_LABELS,
  tasks, findTask, nextTaskId, TASK_LABEL,
} from './lib.mjs';

const HELP = `用法：
  node tools/q.mjs status                     进度总览、等你回答的、最近交接、接下来做哪几个
  node tools/q.mjs next [5]                   按顺序列出接下来要做的
  node tools/q.mjs show Q009                  看一个问题和它的全部评论
  node tools/q.mjs add --stage 2 --layer ② [--hints 出处] [--refs 原书] [--mine] "问题文本"
  node tools/q.mjs move Q009 起草 [--reason 理由]          改状态（往回走必须写理由）
  node tools/q.mjs note Q009 --tag 经验 --body "内容"       记一笔（或 --file 路径）
  node tools/q.mjs merge Q015 --into Q014 --reason 理由    合并：关闭但不删除
  node tools/q.mjs shelve Q097 --reason 理由               搁置：关闭但不删除
  node tools/q.mjs layer Q146 ①②③ --reason 理由            改层标签（改前按新层检查条目）
  node tools/q.mjs handoff --body "十行以内"               收工交接
  node tools/q.mjs batch --file ops.json [--out ids.json]  批量：只拉一次 Issues，按顺序做 add / move / note / shelve，
                                                          每一步的检查和单条命令一样；add 按问题文本去重，可以重跑

改进任务（跨多条条目的修改，不进题库）：
  node tools/q.mjs task add "标题" --file 正文.md          新建，编号 T01、T02…
  node tools/q.mjs task list                              列出全部任务
  node tools/q.mjs task note T01 --tag 问题 --body "…"     记一笔（或 --file）
  node tools/q.mjs task close T01 --reason 理由            做完或不做，都要写理由

状态：${STATUSES.join(' → ')}（合并、搁置是旁路）
标签：经验 起草 核对 问题 决定 交接 备注 审视（审视 = 独立审视或读者提出、待处理的问题）`;

function parse(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) out._.push(a);
    else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) out[a.slice(2)] = true;
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}

function bodyOf(o) {
  if (typeof o.file === 'string') return fs.readFileSync(o.file, 'utf8');
  if (typeof o.body === 'string') return o.body;
  throw new Error('要 --body "内容" 或 --file 路径');
}

const R = repo();
const post = (n, text) => gh(['issue', 'comment', String(n), '-R', R, '--body', text]);
const relabel = (n, from, to) => gh(['issue', 'edit', String(n), '-R', R, '--remove-label', `状态:${from}`, '--add-label', `状态:${to}`]);

function upcoming(qs, n) {
  return ['核对', '起草', '问你', '待办'].flatMap((s) => qs.filter((q) => q.status === s)).slice(0, n);
}

function reason(o) {
  if (typeof o.reason !== 'string' || !o.reason.trim()) throw new Error('要 --reason 写理由');
  return o.reason.trim();
}

const [cmd, ...rest] = process.argv.slice(2);
const o = parse(rest);

try {
  switch (cmd) {
    case 'status': {
      const issues = fetchAll();
      const qs = questions(issues);
      console.log(STATUSES.map((s) => `${s} ${qs.filter((q) => q.status === s).length}`).join(' · '), `｜共 ${qs.length}`);
      const open = qs.filter(hasOpenQuestion);
      if (open.length) console.log('等你回答：', open.map((q) => q.id).join(' '));
      const h = lastHandoff(issues);
      console.log('\n最近交接：\n' + (h || '（还没有）'));
      console.log('\n接下来：');
      for (const q of upcoming(qs, 5)) console.log(`  ${q.id}（#${q.number}）【${q.status}】${q.q}`);
      const ts = tasks(issues).filter((x) => x.open);
      if (ts.length) {
        console.log('\n改进任务（进行中）：');
        for (const x of ts) console.log(`  ${x.taskId}（#${x.number}）${hasOpenQuestion(x) ? '【等你回答】' : ''}${x.q.replace(/^T\d{2} /, '')}`);
      }
      break;
    }
    case 'next': {
      for (const q of upcoming(questions(fetchAll()), Number(o._[0] || 5))) console.log(`${q.id}（#${q.number}）【${q.status}】第${q.stage}关 ${q.layers.join('')} ${q.q}`);
      break;
    }
    case 'show': {
      const q = findQ(fetchAll(), o._[0]);
      process.stdout.write(gh(['issue', 'view', String(q.number), '-R', R, '--comments']));
      console.log(fs.existsSync(`entries/${q.id}.md`) ? `\n条目：entries/${q.id}.md` : '\n条目：还没有');
      break;
    }
    case 'add': {
      const text = o._.join(' ').trim();
      if (!text || !o.stage || typeof o.layer !== 'string') throw new Error('要 --stage 关卡号 --layer 层 "问题文本"');
      const stages = stagesFromLabels();
      const name = stages[Number(o.stage)];
      if (!name) throw new Error(`没有第 ${o.stage} 关`);
      const layers = layerLabels(o.layer);
      if (!layers.length) throw new Error('层要包含 ① ② ③ 中的至少一个');
      const id = nextId(fetchAll());
      const labels = ['状态:待办', stageLabel(Number(o.stage), name), ...layers, ...(o.mine ? [MINE_LABEL] : [])];
      const body = issueBody({ stage: o.stage, stageName: name, layer: o.layer, hints: o.hints || '待查', refs: o.refs || '—' });
      const url = gh(['issue', 'create', '-R', R, '--title', `${id} ${text}`, '--body', body, '--label', labels.join(',')]).trim();
      console.log(`已新增 ${id}：${url}`);
      break;
    }
    case 'move': {
      const [id, to] = o._;
      const q = findQ(fetchAll(), id);
      if (!STATUSES.includes(to)) throw new Error(`状态只能是：${STATUSES.join(' / ')}`);
      if (to === '合并' || to === '搁置') throw new Error('合并用 merge，搁置用 shelve');
      if (!q.status) throw new Error(`${id} 的状态标签不对（${q.statusLabels.join('、') || '没有'}），先跑 check 看看`);
      if (!FLOW[q.status].includes(to)) throw new Error(`${id} 现在是「${q.status}」，不能直接改成「${to}」。能去：${FLOW[q.status].join(' / ') || '无'}`);
      const back = BACKWARD.has(`${q.status}>${to}`);
      const why = back ? reason(o) : typeof o.reason === 'string' ? o.reason : '';
      if (to === '核对' || to === '完成') {
        const errs = lintEntry(q, { final: to === '完成' });
        if (errs.length) throw new Error('条目没过检查：\n  ' + errs.join('\n  '));
      }
      if (to === '完成') {
        const tags = commentTags(q);
        if (!tags.includes('核对')) throw new Error('还没有 [核对]：先派独立子代理核对出处');
        if (!approvedAfterCheck(q)) throw new Error('最后一次 [核对] 之后还没有 [决定]：要你看过核对结果、说「行」才算完成');
      }
      post(q.number, comment('备注', `状态：${q.status} → ${to}${why ? `。理由：${why}` : ''}`));
      relabel(q.number, q.status, to);
      if (to === '完成') gh(['issue', 'close', String(q.number), '-R', R, '--reason', 'completed']);
      if (!q.open && OPEN_STATUSES.includes(to)) gh(['issue', 'reopen', String(q.number), '-R', R]);
      console.log(`${id}：${q.status} → ${to}`);
      break;
    }
    case 'layer': {
      const [id, layer] = o._;
      const q = findQ(fetchAll(), id);
      const why = reason(o);
      const want = layerLabels(layer || '');
      if (!want.length) throw new Error('层要包含 ① ② ③ 中的至少一个，比如 ①②③');
      const next = Object.keys(LAYER_LABELS).filter((k) => layer.includes(k));
      if (next.join('') === q.layers.join('')) throw new Error(`${id} 已经是 ${q.layers.join('')}`);
      const errs = lintEntry({ ...q, layers: next }, { final: q.status === '完成' });
      if (errs.length) throw new Error('按新层，条目没过检查：\n  ' + errs.join('\n  '));
      const drop = q.layers.filter((k) => !next.includes(k)).map((k) => LAYER_LABELS[k]);
      const add = next.filter((k) => !q.layers.includes(k)).map((k) => LAYER_LABELS[k]);
      post(q.number, comment('备注', `层：${q.layers.join('')} → ${next.join('')}。理由：${why}`));
      gh(['issue', 'edit', String(q.number), '-R', R, ...add.flatMap((l) => ['--add-label', l]), ...drop.flatMap((l) => ['--remove-label', l])]);
      console.log(`${id}：层 ${q.layers.join('')} → ${next.join('')}`);
      break;
    }
    case 'note': {
      const q = findQ(fetchAll(), o._[0]);
      if (o.tag === '交接') throw new Error('交接用 handoff');
      post(q.number, comment(o.tag, bodyOf(o)));
      console.log(`已记到 ${q.id}（#${q.number}）[${o.tag}]`);
      break;
    }
    case 'merge': {
      const issues = fetchAll();
      const q = findQ(issues, o._[0]);
      const into = findQ(issues, o.into);
      const why = reason(o);
      if (q.id === into.id) throw new Error('不能合并到自己');
      if (into.status === '合并') throw new Error(`${into.id} 自己已经合并出去了，请合并到它的去处`);
      if (!OPEN_STATUSES.includes(q.status)) throw new Error(`${q.id} 现在是「${q.status}」，不能合并`);
      post(q.number, comment('备注', `状态：${q.status} → 合并到 ${into.id}（#${into.number}）。理由：${why}`));
      post(into.number, comment('备注', `${q.id}（#${q.number}）「${q.q}」并入这里。理由：${why}`));
      relabel(q.number, q.status, '合并');
      gh(['issue', 'close', String(q.number), '-R', R, '--reason', 'not planned']);
      console.log(`${q.id} 已合并到 ${into.id}`);
      break;
    }
    case 'shelve': {
      const q = findQ(fetchAll(), o._[0]);
      const why = reason(o);
      if (!OPEN_STATUSES.includes(q.status)) throw new Error(`${q.id} 现在是「${q.status}」，不能搁置`);
      post(q.number, comment('备注', `状态：${q.status} → 搁置。理由：${why}`));
      relabel(q.number, q.status, '搁置');
      gh(['issue', 'close', String(q.number), '-R', R, '--reason', 'not planned']);
      console.log(`${q.id} 已搁置`);
      break;
    }
    case 'handoff': {
      const text = bodyOf(o).trim();
      if (text.split('\n').length > 10) throw new Error('交接不超过十行');
      const h = handoffIssue(fetchAll());
      post(h.number, comment('交接', text));
      console.log(`已记到交接记录（#${h.number}）`);
      break;
    }
    case 'batch': {
      if (typeof o.file !== 'string') throw new Error('要 --file ops.json');
      const ops = JSON.parse(fs.readFileSync(o.file, 'utf8'));
      if (!Array.isArray(ops)) throw new Error('ops.json 要是数组');
      const issues = fetchAll();
      const stages = ops.some((x) => x.op === 'add') ? stagesFromLabels() : {};
      const ids = {};
      const owner = R.split('/')[0];
      const remember = (q, body) => q.comments.push({ body, createdAt: new Date().toISOString(), authorAssociation: 'OWNER', author: { login: owner } });
      let done = 0;
      for (const x of ops) {
        if (x.op === 'add') {
          const text = String(x.q || '').trim();
          if (!text || !x.stage || typeof x.layer !== 'string') throw new Error('add 要 stage、layer、q');
          const same = questions(issues).find((q) => q.q === text);
          if (same) { ids[x.key ?? text] = same.id; console.log(`已有 ${same.id}：${text}`); continue; }
          const name = stages[Number(x.stage)];
          if (!name) throw new Error(`没有第 ${x.stage} 关`);
          const layers = layerLabels(x.layer);
          if (!layers.length) throw new Error('层要包含 ① ② ③ 中的至少一个');
          const id = nextId(issues);
          const labels = ['状态:待办', stageLabel(Number(x.stage), name), ...layers, ...(x.mine ? [MINE_LABEL] : [])];
          const body = issueBody({ stage: x.stage, stageName: name, layer: x.layer, hints: x.hints || '待查', refs: x.refs || '—' });
          const url = gh(['issue', 'create', '-R', R, '--title', `${id} ${text}`, '--body', body, '--label', labels.join(',')]).trim();
          const number = Number(url.split('/').pop());
          issues.push({ number, id, q: text, status: '待办', open: true, comments: [], labels, statusLabels: ['状态:待办'], layers: x.layer.split(''), stage: Number(x.stage) });
          ids[x.key ?? text] = id;
          console.log(`已新增 ${id}：${url}`);
        } else if (x.op === 'move') {
          const q = findQ(issues, x.id);
          const to = x.to;
          if (!STATUSES.includes(to) || to === '合并' || to === '搁置') throw new Error(`${x.id}：move 只能去 ${STATUSES.join(' / ')}（合并、搁置除外）`);
          if (!FLOW[q.status]?.includes(to)) throw new Error(`${x.id} 现在是「${q.status}」，不能直接改成「${to}」`);
          const back = BACKWARD.has(`${q.status}>${to}`);
          if (back && !(x.reason || '').trim()) throw new Error(`${x.id}：往回走要写理由`);
          if (to === '核对' || to === '完成') {
            const errs = lintEntry(q, { final: to === '完成' });
            if (errs.length) throw new Error('条目没过检查：\n  ' + errs.join('\n  '));
          }
          if (to === '完成') {
            if (!commentTags(q).includes('核对')) throw new Error(`${x.id}：还没有 [核对]`);
            if (!approvedAfterCheck(q)) throw new Error(`${x.id}：最后一次 [核对] 之后还没有 [决定]`);
          }
          const text = comment('备注', `状态：${q.status} → ${to}${x.reason ? `。理由：${x.reason}` : ''}`);
          post(q.number, text); remember(q, text);
          relabel(q.number, q.status, to);
          if (to === '完成') gh(['issue', 'close', String(q.number), '-R', R, '--reason', 'completed']);
          if (!q.open && OPEN_STATUSES.includes(to)) gh(['issue', 'reopen', String(q.number), '-R', R]);
          q.open = to !== '完成';
          console.log(`${x.id}：${q.status} → ${to}`);
          q.status = to;
        } else if (x.op === 'note') {
          const q = findQ(issues, x.id);
          if (x.tag === '交接') throw new Error('交接用 handoff');
          const text = comment(x.tag, x.body);
          post(q.number, text); remember(q, text);
          console.log(`已记到 ${q.id} [${x.tag}]`);
        } else if (x.op === 'shelve') {
          const q = findQ(issues, x.id);
          if (!(x.reason || '').trim()) throw new Error(`${x.id}：搁置要写理由`);
          if (!OPEN_STATUSES.includes(q.status)) throw new Error(`${q.id} 现在是「${q.status}」，不能搁置`);
          const text = comment('备注', `状态：${q.status} → 搁置。理由：${x.reason}`);
          post(q.number, text); remember(q, text);
          relabel(q.number, q.status, '搁置');
          gh(['issue', 'close', String(q.number), '-R', R, '--reason', 'not planned']);
          q.status = '搁置'; q.open = false;
          console.log(`${q.id} 已搁置`);
        } else throw new Error(`不认识的 op：${x.op}`);
        done++;
        if (typeof o.out === 'string') fs.writeFileSync(o.out, JSON.stringify(ids, null, 1));
      }
      if (typeof o.out === 'string') fs.writeFileSync(o.out, JSON.stringify(ids, null, 1));
      console.log(`批量完成：${done} 步`);
      break;
    }
    case 'task': {
      const [sub, ...args] = o._;
      const issues = fetchAll();
      if (sub === 'add') {
        const title = args.join(' ').trim();
        if (!title) throw new Error('要写标题：task add "标题" --file 正文.md');
        const id = nextTaskId(issues);
        const url = gh(['issue', 'create', '-R', R, '--title', `${id} ${title}`, '--body', bodyOf(o), '--label', TASK_LABEL]).trim();
        console.log(`已新建 ${id}：${url}`);
      } else if (sub === 'list') {
        for (const x of tasks(issues)) console.log(`${x.taskId}（#${x.number}）${x.open ? '进行中' : '已关闭'}${hasOpenQuestion(x) ? '【等你回答】' : ''} ${x.q.replace(/^T\d{2} /, '')}`);
      } else if (sub === 'note') {
        const x = findTask(issues, args[0]);
        if (o.tag === '交接') throw new Error('交接用 handoff');
        post(x.number, comment(o.tag, bodyOf(o)));
        console.log(`已记到 ${x.taskId}（#${x.number}）[${o.tag}]`);
      } else if (sub === 'close') {
        const x = findTask(issues, args[0]);
        const why = reason(o);
        post(x.number, comment('备注', `关闭。理由：${why}`));
        gh(['issue', 'close', String(x.number), '-R', R, '--reason', o['not-planned'] ? 'not planned' : 'completed']);
        console.log(`${x.taskId} 已关闭`);
      } else throw new Error('用法见 node tools/q.mjs help');
      break;
    }
    default:
      console.log(HELP);
  }
} catch (e) {
  console.error('✗ ' + (e.stderr?.toString().trim() || e.message));
  process.exit(1);
}
