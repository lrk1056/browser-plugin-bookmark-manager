#!/usr/bin/env node
/**
 * 通用字符串替换 codemod：按映射顺序对目标文件做全量替换。
 * 用法：node scripts/i18n-codemod.mjs <file> <mapping.json>
 * mapping.json: { "replacements": [ { "find": "...", "replace": "..." }, ... ] }
 * 输出每个条目的命中次数，命中 0 次的条目列入 misses（退出码 1）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] ?? '');
const mappingFile = resolve(process.argv[3] ?? '');
const { replacements } = JSON.parse(readFileSync(mappingFile, 'utf-8'));

let src = readFileSync(file, 'utf-8');
const misses = [];
const results = [];

for (const { find, replace } of replacements) {
  const count = src.split(find).length - 1;
  if (count === 0) {
    misses.push(find);
    continue;
  }
  src = src.split(find).join(replace);
  results.push({ find, count });
}

writeFileSync(file, src, 'utf-8');
console.log(`[codemod] 应用 ${results.length} 条替换，未命中 ${misses.length} 条`);
for (const { find, count } of results) {
  console.log(`  x${count}  ${find.slice(0, 60)}`);
}
if (misses.length) {
  console.log('[codemod] 未命中：');
  for (const m of misses) console.log('  MISS: ' + m.slice(0, 80));
  process.exit(1);
}
