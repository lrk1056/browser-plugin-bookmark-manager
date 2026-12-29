/** 用项目已有的 esbuild 把 TS 模块及其相对依赖打包成自包含 ESM 后加载（零新增依赖）。 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));

export async function loadModule(relativePath) {
  const bundle = await build({
    entryPoints: [resolve(here, '../..', relativePath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
  });
  const code = bundle.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
