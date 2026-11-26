#!/usr/bin/env node
// 把条目正文里提到的其他条目编号（如「见 Q005」）变成可以点的链接 [Q005](Q005.md)。
// 可以反复跑；标题行、注释、网址和已有链接不动。用法：node tools/link-refs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ENTRIES } from './lib.mjs';

export function linkRefs(text) {
  return text.split('\n').map((line) => {
    if (line.startsWith('### ') || line.startsWith('<!--')) return line;
    // 先把不能动的片段（已有链接、尖括号网址）挖出来，处理完再放回去
    const keep = [];
    const masked = line.replace(/\[[^\]]*\]\([^)]*\)|<https?:[^>]*>/g, (m) => { keep.push(m); return `\u0000${keep.length - 1}\u0000`; });
    const linked = masked.replace(/(?<![A-Za-z0-9])Q(\d{3})(?!\d)/g, (m) => `[${m}](${m}.md)`);
    return linked.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
  }).join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let changed = 0;
  for (const f of fs.readdirSync(ENTRIES).filter((x) => /^Q\d{3}\.md$/.test(x))) {
    const p = path.join(ENTRIES, f);
    const t = fs.readFileSync(p, 'utf8');
    const n = linkRefs(t);
    if (n !== t) { fs.writeFileSync(p, n); changed++; }
  }
  console.log(`✓ 已给 ${changed} 个条目里的编号加上链接`);
}
