/** 依次运行 scripts/test-*.mjs，汇总结果并以非 0 退出码报告失败。 */
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter(f => /^test-.*\.mjs$/.test(f)).sort();
let failed = 0;

for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const result = spawnSync(process.execPath, [resolve(here, file)], { stdio: 'inherit' });
  if (result.status !== 0) {
    failed++;
    console.error(`FAILED: ${file}`);
  }
}

console.log(`\n${files.length - failed}/${files.length} test suites passed`);
if (failed > 0) process.exit(1);
