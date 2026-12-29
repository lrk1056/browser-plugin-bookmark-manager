/**
 * 链接验证结果缓存的边界测试（零额外依赖）。
 * 用项目已有的 esbuild 把 TS 模块及其依赖打包成自包含 ESM 后加载，因此不需要引入测试框架。
 *
 *   node scripts/test-validation-cache.mjs
 *   npm test
 */
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
// 把入口连同相对依赖（i18n、JSON 语言包）一起打包成自包含 ESM，
// 避免用 data URL 加载时相对导入（如 ../i18n）失去 base path 而无法解析。
const bundle = await build({
  entryPoints: [resolve(here, '../src/utils/validationCache.ts')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
});
const code = bundle.outputFiles[0].text;
const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const STORAGE_KEY = 'link_validation_cache_v2';
const CTX = { timeout: 8000 };

class MockStorage {
  constructor() {
    this.map = new Map();
    this.failWrites = false;
  }
  get length() { return this.map.size; }
  key(index) { return Array.from(this.map.keys())[index] ?? null; }
  getItem(key) { return this.map.get(key) ?? null; }
  setItem(key, value) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key) { this.map.delete(key); }
}

function makeHarness(options = {}) {
  let now = 1_700_000_000_000;
  const storage = new MockStorage();
  const cache = mod.createValidationCache({
    storage,
    now: () => now,
    maxEntries: options.maxEntries ?? 5000
  });
  return {
    cache,
    storage,
    now: () => now,
    advance: ms => { now += ms; }
  };
}

const ok = () => async () => ({ status: 'ok', statusCode: 200, responseTime: 42 });
const delay = ms => new Promise(r => setTimeout(r, ms));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('URL 规范化：fragment/默认端口/query 顺序归一，非 http(s) 不产生键', () => {
  assert.equal(
    mod.canonicalizeUrl('https://Example.COM:443/a?b=2&a=1#frag'),
    'https://example.com/a?a=1&b=2'
  );
  assert.equal(mod.canonicalizeUrl('https://example.com'), 'https://example.com/');
  assert.equal(mod.canonicalizeUrl('http://example.com:8080/a'), 'http://example.com:8080/a');
  assert.equal(mod.canonicalizeUrl('chrome://bookmarks'), null);
  assert.equal(mod.canonicalizeUrl('data:text/plain,hi'), null);
  assert.equal(mod.canonicalizeUrl('不是 URL'), null);
});

test('缓存键与「规范化 URL + 策略版本 + 超时档位」一一对应', () => {
  const a = mod.buildValidationKey('https://example.com/a#x', CTX);
  const b = mod.buildValidationKey('https://example.com/a#y', CTX);
  assert.equal(a, b, 'fragment 不同的同一请求目标应共享缓存');
  assert.equal(a, mod.buildValidationKey('https://example.com/a', { timeout: 5000 }));
  assert.notEqual(a, mod.buildValidationKey('https://example.com/b', CTX));
  assert.notEqual(a, mod.buildValidationKey('https://example.com/a', { timeout: 30000 }));
  assert.notEqual(a, mod.buildValidationKey('https://example.com/a', { timeout: 8000, strategyVersion: 3 }));
  assert.ok(a.startsWith(`v2|${mod.STRATEGY_VERSION}|t8|`));
  assert.equal(mod.buildValidationKey('chrome://bookmarks', CTX), null);
});

test('首次校验落缓存，二次命中不再发请求，且缓存不含书签元数据', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; return ok()(); };

  const first = await h.cache.resolve('https://a.com/x', CTX, { validate });
  assert.equal(first.cache, null);
  assert.equal(calls, 1);

  const second = await h.cache.resolve('https://a.com/x', CTX, { validate });
  assert.equal(calls, 1);
  assert.equal(second.cache.ttl, mod.CACHE_TTL.ok);
  assert.equal(second.cache.isNegative, false);
  assert.equal(second.snapshot.statusCode, 200);

  h.cache.flush();
  const index = JSON.parse(h.storage.getItem(STORAGE_KEY));
  const entry = Object.values(index.entries)[0];
  assert.equal(entry.url, 'https://a.com/x');
  assert.ok(!('id' in entry) && !('title' in entry) && !('path' in entry));
  assert.equal(entry.strategyVersion, mod.STRATEGY_VERSION);
});

test('分级 TTL：每种结论的存活时间与其可信度一致', async () => {
  for (const [status, ttl] of Object.entries(mod.CACHE_TTL)) {
    const h = makeHarness();
    await h.cache.resolve(`https://a.com/${status}`, CTX, {
      validate: async () => ({ status })
    });
    const hit = h.cache.get(`https://a.com/${status}`, CTX);
    assert.ok(hit, `${status} 应被缓存`);
    assert.equal(hit.info.ttl, ttl);
    assert.equal(hit.info.isNegative, mod.isNegativeStatus(status));
    assert.equal(hit.info.expiresAt - hit.info.validatedAt, ttl);
  }
  const h = makeHarness();
  await h.cache.resolve('https://a.com/pending', CTX, {
    validate: async () => ({ status: 'skipped' })
  });
  assert.equal(h.cache.get('https://a.com/pending', CTX), null, 'skipped 不是校验结论，不缓存');
});

test('过期：条目即时失效、统计不含过期项、失效后重新校验', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; return ok()(); };
  await h.cache.resolve('https://a.com/x', CTX, { validate });
  h.advance(mod.CACHE_TTL.ok + 1);
  assert.equal(h.cache.get('https://a.com/x', CTX), null);
  assert.equal(h.cache.stats().count, 0);
  await h.cache.resolve('https://a.com/x', CTX, { validate });
  assert.equal(calls, 2);
  assert.equal(h.cache.stats().count, 1);
});

test('负缓存：短时抑制重复请求，到期后自动复查', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; return { status: 'timeout', errorMessage: '超时' }; };
  await h.cache.resolve('https://a.com/slow', CTX, { validate });
  assert.equal(h.cache.get('https://a.com/slow', CTX).info.isNegative, true);
  await h.cache.resolve('https://a.com/slow', CTX, { validate });
  assert.equal(calls, 1);
  h.advance(mod.CACHE_TTL.timeout + 1);
  await h.cache.resolve('https://a.com/slow', CTX, { validate });
  assert.equal(calls, 2);
});

test('重复验证：失败结论必须覆盖旧的「正常」缓存（旧实现的错误行为）', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  await h.cache.resolve('https://a.com/x', CTX, {
    force: true,
    validate: async () => ({ status: 'client_error', statusCode: 404 })
  });
  const hit = h.cache.get('https://a.com/x', CTX);
  assert.equal(hit.snapshot.status, 'client_error');
  assert.equal(hit.snapshot.statusCode, 404);
  assert.equal(hit.info.isNegative, true);
  assert.equal(hit.info.ttl, mod.CACHE_TTL.client_error);
});

test('并发：同键请求合并为一次网络校验，不同键互不阻塞', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; await delay(15); return ok()(); };
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      h.cache.resolve(`https://a.com/page#${i}`, CTX, { validate })
    )
  );
  assert.equal(calls, 1);
  assert.equal(results.filter(r => r.deduped).length, 5);
  assert.equal(h.cache.stats().count, 1);

  let other = 0;
  await Promise.all([
    h.cache.resolve('https://a.com/1', CTX, { validate: async () => { other++; return ok()(); } }),
    h.cache.resolve('https://a.com/2', CTX, { validate: async () => { other++; return ok()(); } })
  ]);
  assert.equal(other, 2);
});

test('中止：停止扫描后到达的结果不写入缓存', async () => {
  const h = makeHarness();
  const controller = new AbortController();
  await h.cache.resolve('https://a.com/x', CTX, {
    signal: controller.signal,
    validate: async () => { controller.abort(); return ok()(); }
  });
  assert.equal(h.cache.get('https://a.com/x', CTX), null);
});

test('清空后在途结果不回填（generation 失效）', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, {
    validate: async () => { h.cache.clear(); return ok()(); }
  });
  assert.equal(h.cache.get('https://a.com/x', CTX), null);
});

test('关闭缓存：既不读也不写，但仍做请求去重', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; await delay(10); return ok()(); };
  await Promise.all([
    h.cache.resolve('https://a.com/x', CTX, { enabled: false, validate }),
    h.cache.resolve('https://a.com/x', CTX, { enabled: false, validate })
  ]);
  assert.equal(calls, 1);
  assert.equal(h.cache.get('https://a.com/x', CTX), null);
  await h.cache.resolve('https://a.com/x', CTX, { enabled: false, validate });
  assert.equal(calls, 2);
});

test('非 http(s) 链接不进缓存、不参与去重', async () => {
  const h = makeHarness();
  let calls = 0;
  const validate = async () => { calls++; return ok()(); };
  await h.cache.resolve('chrome://bookmarks', CTX, { validate });
  await h.cache.resolve('chrome://bookmarks', CTX, { validate });
  assert.equal(calls, 2);
  assert.equal(h.cache.stats().count, 0);
});

test('失效与清空：invalidate 精确到单个 URL，clear 全清', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  await h.cache.resolve('https://a.com/y', CTX, { validate: ok() });
  assert.equal(h.cache.invalidate('https://a.com/x#any'), 1);
  assert.equal(h.cache.get('https://a.com/x', CTX), null);
  assert.ok(h.cache.get('https://a.com/y', CTX));
  h.cache.clear();
  assert.equal(h.cache.stats().count, 0);
  assert.equal(h.cache.get('https://a.com/y', CTX), null);
});

test('持久化：flush 后新实例（模拟页面重载）可读到缓存', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  h.cache.flush();
  const reloaded = mod.createValidationCache({ storage: h.storage, now: h.now });
  const hit = reloaded.get('https://a.com/x', CTX);
  assert.ok(hit);
  assert.equal(hit.snapshot.status, 'ok');
});

test('跨标签：storage 变更合并而非整体覆盖，clear 也能同步', async () => {
  const h = makeHarness();
  const other = mod.createValidationCache({ storage: h.storage, now: h.now });
  other.stats(); // 先让另一个标签建立空的本地索引
  await other.resolve('https://a.com/local', CTX, { validate: ok() });
  await h.cache.resolve('https://a.com/remote', CTX, { validate: ok() });
  h.cache.flush();
  other.handleExternalChange();
  assert.ok(other.get('https://a.com/remote', CTX), '应合并另一标签的新结果');
  assert.ok(other.get('https://a.com/local', CTX), '不应丢失本标签尚未落盘的结果');
  h.cache.clear();
  other.handleExternalChange();
  assert.equal(other.get('https://a.com/remote', CTX), null);
  assert.equal(other.stats().count, 0);
});

test('容量淘汰：超过上限保留最新条目', async () => {
  const h = makeHarness({ maxEntries: 3 });
  for (let i = 0; i < 5; i++) {
    h.advance(61_000); // 触发周期清扫
    await h.cache.resolve(`https://a.com/${i}`, CTX, { validate: ok() });
  }
  assert.equal(h.cache.stats().count, 3);
  assert.equal(h.cache.get('https://a.com/0', CTX), null);
  assert.ok(h.cache.get('https://a.com/4', CTX));
});

test('配额失败：淘汰重试后降级为内存缓存且不静默', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  h.cache.flush();
  h.storage.failWrites = true;
  await h.cache.resolve('https://a.com/y', CTX, { validate: ok() });
  h.cache.flush();
  assert.equal(h.cache.stats().degraded, true);
  assert.equal(h.cache.stats().lastError, 'QuotaExceededError');
  assert.ok(h.cache.get('https://a.com/y', CTX), '本次会话内仍应可用');
});

test('迁移：清理 v1 分散 key，不影响其他模块的数据', () => {
  const h = makeHarness();
  h.storage.setItem('link_validator_cache_v1_deadbeef', '{"result":{}}');
  h.storage.setItem('link_validator_cache_v1_another', '{"result":{}}');
  h.storage.setItem('preferences_settings', '{"theme":"dark"}');
  h.cache.stats();
  assert.equal(h.storage.getItem('link_validator_cache_v1_deadbeef'), null);
  assert.equal(h.storage.getItem('link_validator_cache_v1_another'), null);
  assert.equal(h.storage.getItem('preferences_settings'), '{"theme":"dark"}');
});

test('订阅：统计快照引用稳定，数据变化时才通知', async () => {
  const h = makeHarness();
  h.cache.getStats(); // 预热：首次懒加载会产生一次初始化通知
  let notifications = 0;
  const unsubscribe = h.cache.subscribe(() => { notifications++; });
  const before = h.cache.getStats();
  assert.equal(h.cache.getStats(), before, '无变化时应返回同一引用');
  h.cache.invalidate('https://a.com/nothing');
  assert.equal(notifications, 0, '无实际变化不应通知');

  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  h.cache.getStats();
  assert.ok(notifications >= 1, '新增缓存后应通知订阅者');
  assert.equal(h.cache.getStats().count, 1);
  unsubscribe();
});

test('明细 list()：字段完整、按校验时间倒序、返回拷贝', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/1', CTX, { validate: ok() });
  h.advance(1000);
  await h.cache.resolve('https://a.com/2', CTX, {
    validate: async () => ({
      status: 'redirect', statusCode: 301,
      redirectUrl: 'https://a.com/final', responseTime: 88
    })
  });
  const list = h.cache.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].url, 'https://a.com/2', '最新校验的排在最前');
  assert.equal(list[0].statusCode, 301);
  assert.equal(list[0].redirectUrl, 'https://a.com/final');
  assert.equal(list[0].strategyVersion, mod.STRATEGY_VERSION);
  assert.equal(list[0].timeout, CTX.timeout);
  assert.equal(list[0].ttl, mod.CACHE_TTL.redirect);
  assert.equal(list[0].isNegative, false);
  assert.ok(list[0].key.startsWith('v2|'));
  list[0].url = 'https://tampered';
  assert.equal(h.cache.get('https://a.com/2', CTX).snapshot.status, 'redirect', 'list 应返回拷贝');
});

test('明细包含过期条目，isCacheEntryFresh 与命中判定一致', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  assert.equal(h.cache.list().length, 1);
  assert.equal(mod.isCacheEntryFresh(h.cache.list()[0], h.now()), true);
  h.advance(mod.CACHE_TTL.ok + 1);
  assert.equal(h.cache.list().length, 1, '过期条目在清扫前仍可查看');
  assert.equal(mod.isCacheEntryFresh(h.cache.list()[0], h.now()), false);
  assert.equal(h.cache.get('https://a.com/x', CTX), null, '与缓存命中判定一致');
});

test('purgeExpired()：只清理过期条目，保留有效条目', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/ok', CTX, { validate: ok() });
  h.advance(3 * 60 * 1000);
  await h.cache.resolve('https://a.com/timeout', CTX, {
    validate: async () => ({ status: 'timeout' })
  });
  h.advance(mod.CACHE_TTL.timeout + 1);
  assert.equal(h.cache.list().length, 2);
  assert.equal(h.cache.purgeExpired(), 1);
  const list = h.cache.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].url, 'https://a.com/ok');
  assert.ok(h.cache.get('https://a.com/ok', CTX));
});

test('逐条失效 / 清空会同步反映到明细列表', async () => {
  const h = makeHarness();
  await h.cache.resolve('https://a.com/x', CTX, { validate: ok() });
  await h.cache.resolve('https://a.com/y', CTX, { validate: ok() });
  assert.equal(h.cache.list().length, 2);
  assert.equal(h.cache.invalidate('https://a.com/x'), 1);
  assert.equal(h.cache.list().length, 1);
  assert.equal(h.cache.list()[0].url, 'https://a.com/y');
  h.cache.clear();
  assert.equal(h.cache.list().length, 0);
});

test('明细展示对畸形存储数据有容错', () => {
  const h = makeHarness();
  const now = h.now();
  h.storage.setItem(STORAGE_KEY, JSON.stringify({
    version: 2,
    revision: 1,
    clearSequence: 0,
    updatedAt: now,
    entries: {
      good: {
        key: 'good', url: 'https://a.com/x', status: 'ok',
        validatedAt: now, expiresAt: now + 10000, ttl: 10000,
        strategyVersion: 2, timeout: 8000, isNegative: false
      },
      broken: {
        key: 'broken', url: 123, status: 'ok',
        validatedAt: now, expiresAt: now + 10000
      },
      badStatus: {
        key: 'badStatus', url: 'https://a.com/bad', status: 'pending',
        validatedAt: now, expiresAt: now + 10000
      }
    }
  }));
  const list = h.cache.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].url, 'https://a.com/x');
});

test('isCacheEntryFresh 覆盖时钟回拨与 24 小时硬上限', () => {
  const now = 1_700_000_000_000;
  assert.equal(mod.isCacheEntryFresh({ validatedAt: now, expiresAt: now + 1000 }, now), true);
  assert.equal(mod.isCacheEntryFresh({ validatedAt: now, expiresAt: now }, now), false);
  assert.equal(mod.isCacheEntryFresh({ validatedAt: now + 10 * 60 * 1000, expiresAt: now + 1000 }, now), false);
  assert.equal(mod.isCacheEntryFresh({ validatedAt: now - 25 * 60 * 60 * 1000, expiresAt: now + 1000 }, now), false);
});

let passed = 0;
let failed = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error(`    ${error.message}`);
  }
}
console.log(`\n${passed} passed, ${failed} failed, ${tests.length} total`);
process.exit(failed > 0 ? 1 : 0);
