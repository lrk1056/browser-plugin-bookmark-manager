#!/usr/bin/env node
/**
 * 深度合并翻译条目到 5 个 locale 文件。
 *
 * 用法：node scripts/i18n-merge.mjs <additions.json>
 *
 * additions.json 结构（与 src/i18n/locales 中语言代码一致的顶层键）：
 * {
 *   "zh":    { "merge": { "readFile": "读取文件" }, "newSection": { "key": "值" } },
 *   "zh-TW": { ... },
 *   "en":    { ... },
 *   "ja":    { ... },
 *   "ko":    { ... }
 * }
 *
 * 规则：
 * - 已存在的键会被跳过（保护既有翻译，不会被覆盖）；
 * - 新键按原文件中 section 的顺序插入；不存在的 section 追加到文件末尾；
 * - 所有语言文件必须提供相同的新键结构，否则报错退出。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = resolve(root, 'src/i18n/locales');
const LANGS = ['zh', 'zh-TW', 'en', 'ja', 'ko'];

const additionsPath = resolve(process.argv[2] ?? '');
const additions = JSON.parse(readFileSync(additionsPath, 'utf-8'));

for (const lang of LANGS) {
  if (!additions[lang]) {
    console.error(`[i18n-merge] 缺少语言 "${lang}" 的新增条目`);
    process.exit(1);
  }
}

function deepMerge(target, patch, lang) {
  const skipped = [];
  const added = [];

  function walk(dst, src, path) {
    for (const [key, value] of Object.entries(src)) {
      const p = path ? `${path}.${key}` : key;
      if (key in dst) {
        if (typeof value === 'object' && value !== null && typeof dst[key] === 'object' && dst[key] !== null) {
          walk(dst[key], value, p);
        } else {
          skipped.push(p);
        }
      } else {
        dst[key] = value;
        added.push(p);
      }
    }
  }

  walk(target, patch, '');
  return { skipped, added };
}

let totalAdded = 0;
let totalSkipped = 0;

for (const lang of LANGS) {
  const file = resolve(localesDir, `${lang}.json`);
  const data = JSON.parse(readFileSync(file, 'utf-8'));

  // 校验各语言新增键结构一致（与 zh 对比）
  if (lang !== 'zh') {
    const zhKeys = collectKeys(additions.zh).sort().join('|');
    const langKeys = collectKeys(additions[lang]).sort().join('|');
    if (zhKeys !== langKeys) {
      console.error(`[i18n-merge] 语言 "${lang}" 的新增键与 zh 不一致:\n  zh:   ${zhKeys}\n  ${lang}: ${langKeys}`);
      process.exit(1);
    }
  }

  const { skipped, added } = deepMerge(data, additions[lang], lang);
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf-8');
  totalAdded += added.length;
  totalSkipped += skipped.length;
  console.log(`[i18n-merge] ${lang}: 新增 ${added.length} 条, 跳过已存在 ${skipped.length} 条`);
}

function collectKeys(obj, prefix = '') {
  const keys = [];
  for (const [key, value] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null) keys.push(...collectKeys(value, p));
    else keys.push(p);
  }
  return keys;
}

console.log(`[i18n-merge] 完成：共新增 ${totalAdded} 条，跳过 ${totalSkipped} 条已存在条目`);
