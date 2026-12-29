/** 音频资源路径与旧设置兼容性的单元测试。 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModule } from './lib/bundle-ts.mjs';
import { test, summary } from './lib/test-harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const audiosDir = resolve(here, '../public/audios');
const audio = await loadModule('src/utils/audioAssets.ts');

console.log('audioAssets');

test('normalizeAudioFile 兼容旧 .wav 设置并保留 .mp3', () => {
  assert.equal(audio.normalizeAudioFile('7.wav'), '7.mp3');
  assert.equal(audio.normalizeAudioFile('10.WAV'), '10.mp3');
  assert.equal(audio.normalizeAudioFile('3.mp3'), '3.mp3');
  assert.equal(audio.normalizeAudioFile(''), '1.mp3');
  assert.equal(audio.normalizeAudioFile('7'), '7.mp3');
  assert.equal(audio.normalizeAudioFile(undefined), '1.mp3');
});

test('getAudioSrc 生成扩展内绝对路径', () => {
  assert.equal(audio.getAudioSrc('12.wav'), '/audios/12.mp3');
  assert.equal(audio.getAudioSrc('5.mp3'), '/audios/5.mp3');
});

test('public/audios 全部为 MP3 且 15 个音频文件齐全', () => {
  const files = readdirSync(audiosDir).sort();
  assert.equal(files.length, 15);
  assert.ok(files.every(f => f.endsWith('.mp3')), '不应残留 .wav 文件');
  for (let i = 1; i <= 15; i++) {
    const expected = `${i}.mp3`;
    assert.ok(existsSync(resolve(audiosDir, expected)), `缺少 ${expected}`);
    assert.ok(audio.getAudioSrc(expected).startsWith('/audios/'));
  }
});

summary('audioAssets');
