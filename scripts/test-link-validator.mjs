/** 失效链接检测纯函数的单元测试。 */
import assert from 'node:assert/strict';
import { loadModule } from './lib/bundle-ts.mjs';
import { test, summary } from './lib/test-harness.mjs';

const v = await loadModule('src/utils/linkValidator.ts');

console.log('linkValidator');

test('checkUrlProtocol 区分浏览器协议、http(s) 与不支持协议', () => {
  assert.deepEqual(v.checkUrlProtocol('https://example.com'), { type: 'check', protocol: 'https:' });
  assert.deepEqual(v.checkUrlProtocol('http://example.com'), { type: 'check', protocol: 'http:' });
  assert.equal(v.checkUrlProtocol('chrome://settings').type, 'valid');
  assert.equal(v.checkUrlProtocol('file:///tmp/a.html').type, 'valid');
  assert.equal(v.checkUrlProtocol('ftp://example.com').type, 'skip');
  assert.equal(v.checkUrlProtocol('not a url').type, 'skip');
});

test('shouldSkipUrl 与 checkUrlProtocol 一致', () => {
  assert.equal(v.shouldSkipUrl('https://example.com').skip, false);
  assert.equal(v.shouldSkipUrl('ftp://example.com').skip, true);
  assert.equal(v.shouldSkipUrl('bad').skip, true);
});

test('classifyStatusCode 覆盖 2xx/3xx/特殊 4xx/4xx/5xx/网络错误', () => {
  assert.equal(v.classifyStatusCode(200), 'ok');
  assert.equal(v.classifyStatusCode(301), 'redirect');
  for (const code of [401, 403, 405, 406, 407, 408, 412, 418, 429]) {
    assert.equal(v.classifyStatusCode(code), 'ok', `status ${code}`);
  }
  assert.equal(v.classifyStatusCode(404), 'client_error');
  assert.equal(v.classifyStatusCode(503), 'server_error');
  assert.equal(v.classifyStatusCode(0), 'network_error');
});

test('needsRetryVerification 仅对 4xx 要求 GET 二次验证', () => {
  assert.equal(v.needsRetryVerification(404), true);
  assert.equal(v.needsRetryVerification(429), true);
  assert.equal(v.needsRetryVerification(200), false);
  assert.equal(v.needsRetryVerification(500), false);
});

test('getStatusDisplayInfo 为每种状态提供标签与描述键', () => {
  for (const status of ['ok', 'redirect', 'client_error', 'server_error', 'network_error']) {
    const info = v.getStatusDisplayInfo(status);
    assert.ok(info.labelKey.startsWith('validator.status.'));
    assert.ok(info.descriptionKey.startsWith('validator.statusDesc.'));
    assert.ok(info.emoji.length > 0);
  }
  assert.equal(v.getStatusDisplayInfo('ok').emoji, '✅');
});

test('getRandomDelay 结果始终落在 [min, max] 区间', () => {
  for (let i = 0; i < 100; i++) {
    const delay = v.getRandomDelay(10, 50);
    assert.ok(delay >= 10 && delay <= 50 && Number.isInteger(delay));
  }
});

test('formatTime / estimateRemainingTime 格式化与边界正确', () => {
  assert.equal(v.formatTime(500), '500ms');
  assert.equal(v.formatTime(1500), '1.5s');
  assert.ok(v.formatTime(65000).includes('1'));
  assert.ok(v.estimateRemainingTime(0, 10, 1000).length > 0);
  assert.equal(v.estimateRemainingTime(5, 10, 1000), '1.0s');
});

test('truncateUrl 短串不变，长串截断并保留总长度', () => {
  assert.equal(v.truncateUrl('https://a.com', 50), 'https://a.com');
  const long = 'https://example.com/' + 'x'.repeat(100);
  const out = v.truncateUrl(long, 20);
  assert.equal(out.length, 20);
  assert.ok(out.endsWith('...'));
});

summary('linkValidator');
