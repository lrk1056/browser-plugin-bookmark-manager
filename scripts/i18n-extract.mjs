#!/usr/bin/env node
/**
 * 提取文件中包含 CJK 字符的字符串字面量（单引号/双引号/模板字符串/JSX 文本）。
 * 用法：node scripts/i18n-extract.mjs <file>
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] ?? '');
const src = readFileSync(file, 'utf-8');
const lines = src.split('\n');

function hasCJK(s) {
  return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(s);
}

// 1) 带引号字面量
const seen = new Map();
const re = /'([^'\n]*)'|"([^"\n]*)"/g;
let m;
for (const [i, line] of lines.entries()) {
  re.lastIndex = 0;
  while ((m = re.exec(line))) {
    const raw = m[0];
    const inner = m[1] ?? m[2];
    if (inner && hasCJK(inner) && !seen.has(raw)) {
      seen.set(raw, { line: i + 1, count: 0 });
    }
  }
}
for (const raw of seen.keys()) {
  let c = 0;
  let idx = 0;
  while ((idx = src.indexOf(raw, idx)) !== -1) { c++; idx += raw.length; }
  seen.get(raw).count = c;
}

// 2) 模板字符串（含 CJK）
const tplSeen = new Map();
const re2 = /`[^`\n]*`/g;
for (const [i, line] of lines.entries()) {
  re2.lastIndex = 0;
  let m2;
  while ((m2 = re2.exec(line))) {
    if (hasCJK(m2[0]) && !tplSeen.has(m2[0])) tplSeen.set(m2[0], i + 1);
  }
}

// 3) JSX 文本（>中文<，且不是被引号包裹的）
const jsxSeen = [];
const re3 = />([^<>{}]*[\u4e00-\u9fff][^<>{}]*)</g;
for (const [i, line] of lines.entries()) {
  re3.lastIndex = 0;
  let m3;
  while ((m3 = re3.exec(line))) {
    const text = m3[1];
    if (hasCJK(text) && !text.includes("'") && !text.includes('"')) {
      jsxSeen.push({ line: i + 1, text });
    }
  }
}

console.log('=== 引号字面量 (' + seen.size + ') ===');
for (const [raw, info] of seen) {
  console.log(`${info.line}\t${info.count}\t${raw}`);
}
console.log('=== 模板字符串 (' + tplSeen.size + ') ===');
for (const [raw, line] of tplSeen) {
  console.log(`${line}\t${raw}`);
}
console.log('=== JSX 文本 (' + jsxSeen.length + ') ===');
for (const { line, text } of jsxSeen) {
  console.log(`${line}\t>${text}<`);
}
