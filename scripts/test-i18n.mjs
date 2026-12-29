/** 多语言包一致性与翻译器行为的单元测试。 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from './lib/bundle-ts.mjs';
import { test, summary } from './lib/test-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const localesDir = resolve(here, '../src/i18n/locales');
const i18n = await loadModule('src/i18n/index.ts');

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, val]) =>
    val && typeof val === 'object' ? flatten(val, `${prefix}${k}.`) : [`${prefix}${k}`]
  );
}

const files = readdirSync(localesDir).filter(f => f.endsWith('.json')).sort();
const keysByLang = Object.fromEntries(
  files.map(f => [f.replace(/\.json$/, ''), flatten(JSON.parse(readFileSync(resolve(localesDir, f), 'utf8')))])
);

console.log('i18n');

test('五种语言文件齐全且与 LANGUAGES 列表一致', () => {
  assert.deepEqual(files, ['en.json', 'ja.json', 'ko.json', 'zh-TW.json', 'zh.json']);
  assert.deepEqual(
    i18n.LANGUAGES.map(l => l.value).sort(),
    Object.keys(keysByLang).sort()
  );
});

test('所有语言键集合与基准语言 zh 完全一致（无缺失、无多余）', () => {
  const base = keysByLang.zh;
  for (const [lang, keys] of Object.entries(keysByLang)) {
    assert.deepEqual([...keys].sort(), [...base].sort(), `locale ${lang}`);
  }
});

test('createTranslator 支持插值与缺失键回退', () => {
  const zh = i18n.createTranslator('zh');
  const en = i18n.createTranslator('en');
  const rendered = zh('import.sourceMismatch', { source: 10, parsed: 8, missing: 2 });
  assert.ok(rendered.includes('10') && rendered.includes('8') && rendered.includes('2'));
  assert.ok(!rendered.includes('{source}'));
  assert.equal(en('validator.status.ok'), 'OK');
  assert.equal(zh('not.a.real.key'), 'not.a.real.key');
});

test('setGlobalLanguage 切换全局翻译器', () => {
  i18n.setGlobalLanguage('en');
  assert.equal(i18n.getGlobalLanguage(), 'en');
  assert.equal(i18n.getTranslator()('validator.status.ok'), 'OK');
  i18n.setGlobalLanguage('zh');
  assert.equal(i18n.getGlobalLanguage(), 'zh');
  assert.equal(i18n.getTranslator()('validator.status.ok'), '正常');
});

test('源码中全部 t() 点分键在基准语言包中存在', () => {
  const srcDir = resolve(here, '../src');
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) files.push(full);
    }
  };
  walk(srcDir);
  const known = new Set(keysByLang.zh);
  const pattern = /(?:\bt|getTranslator\(\)\(\s*)\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g;
  const missing = new Set();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(pattern)) {
      if (match[1].includes('.') && !known.has(match[1])) missing.add(`${match[1]} (${file.slice(srcDir.length + 1)})`);
    }
  }
  assert.deepEqual([...missing], [], `缺失的翻译键：\n${[...missing].join('\n')}`);
});

summary('i18n');
