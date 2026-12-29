/**
 * 链接验证结果缓存
 *
 * 设计要点：
 * 1. 缓存粒度是「HTTP 请求目标」而不是「书签记录」：同一 URL 的多个书签共享一条缓存。
 * 2. 缓存键由规范化 URL + 验证策略版本 + 超时档位构成，与一次校验的输入一一对应。
 * 3. 只缓存校验结论（状态码/耗时/错误），不缓存书签元数据（id/title/path）。
 * 4. 按结论可信度分级 TTL，瞬时错误用短 TTL 负缓存抑制重复请求。
 * 5. 单个索引键 + 内存镜像 + 合并写入，避免 N 个 key 分散读写与配额碎片。
 * 6. in-flight 去重（singleflight）、跨标签合并、容量淘汰、配额降级。
 *
 * 验证流程统一通过 resolve() 进入：读缓存 → 未命中则校验 → 提交缓存，
 * 批量扫描与手动重新验证走同一条路径，只是 force / enabled 参数不同。
 */

import type {
  LinkValidationCacheInfo,
  LinkValidatorStatus
} from '../types';

/** 验证算法/状态码判定规则变更时需要 +1，旧缓存因键不同而自动失效。 */
export const STRATEGY_VERSION = 2;

import { getTranslator } from '../i18n';

const STORAGE_KEY = 'link_validation_cache_v2';
const LEGACY_KEY_PREFIX = 'link_validator_cache_v1_';
const INDEX_VERSION = 2;

/** 分级 TTL（毫秒） */
export const CACHE_TTL: Readonly<Partial<Record<LinkValidatorStatus, number>>> = {
  ok: 6 * 60 * 60 * 1000,          // 6 小时：正常链接最稳定
  redirect: 60 * 60 * 1000,        // 1 小时：跳转目标易变，需尽快复查
  client_error: 30 * 60 * 1000,    // 30 分钟：可能是 HEAD 不被支持等误判
  server_error: 5 * 60 * 1000,     // 5 分钟：服务端临时故障
  network_error: 2 * 60 * 1000,    // 2 分钟：本地网络抖动
  timeout: 2 * 60 * 1000           // 2 分钟：瞬时超时
};

/** 任何条目的硬上限，防止时钟被调后导致永不过期 */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** 容忍的系统时钟回拨/前移 */
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 5000;
const PRUNE_INTERVAL_MS = 60 * 1000;
/** 每累计若干次写入也清扫一次，避免大批量扫描期间一直不触发过期/容量检查 */
const PRUNE_WRITE_THRESHOLD = 100;

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 一次校验的结论，不含书签元数据 */
export interface ValidationSnapshot {
  status: LinkValidatorStatus;
  statusCode?: number;
  statusText?: string;
  redirectUrl?: string;
  responseTime?: number;
  errorMessage?: string;
}

/** 决定缓存能否复用的校验上下文 */
export interface ValidationContext {
  timeout: number;
  strategyVersion?: number;
}

export interface CacheHit {
  snapshot: ValidationSnapshot;
  info: LinkValidationCacheInfo;
}

export interface CacheStats {
  count: number;
  size: number;
  expired: number;
  byStatus: Record<string, number>;
  degraded: boolean;
  lastError?: string;
  updatedAt: number;
}

/** 供缓存查看界面展示的完整明细（纯数据，不含随时间变化的相对状态） */
export interface CacheEntryDetail extends ValidationSnapshot {
  /** 完整缓存键：v2 | 策略版本 | 超时档位 | 规范化 URL */
  key: string;
  /** 规范化后的请求目标 */
  url: string;
  validatedAt: number;
  expiresAt: number;
  ttl: number;
  strategyVersion: number;
  timeout: number;
  isNegative: boolean;
}

export interface ResolveOptions {
  /** 用户主动重新验证：跳过读缓存，但仍写入以覆盖旧结论 */
  force?: boolean;
  /** 关闭缓存时既不读也不写（请求去重仍然生效） */
  enabled?: boolean;
  /** 中止后不提交缓存，避免停止扫描时污染缓存 */
  signal?: AbortSignal;
  validate: (url: string) => Promise<ValidationSnapshot>;
}

export interface ResolveResult {
  snapshot: ValidationSnapshot;
  /** 非 null 表示本次来自缓存 */
  cache: LinkValidationCacheInfo | null;
  /** 与另一个并发请求合并，未重复发起网络请求 */
  deduped: boolean;
}

interface CacheEntry extends ValidationSnapshot {
  key: string;
  url: string;
  validatedAt: number;
  expiresAt: number;
  ttl: number;
  strategyVersion: number;
  timeout: number;
  isNegative: boolean;
}

interface CacheIndex {
  version: number;
  /** 每次落盘 +1，用于跨标签判断哪个索引更新（不依赖毫秒级时间戳） */
  revision: number;
  /** 只在 clear() 时 +1，作为跨标签「全清」信号，不受各自落盘次数影响 */
  clearSequence: number;
  updatedAt: number;
  entries: Record<string, CacheEntry>;
}

export interface ValidationCacheOptions {
  storage?: StorageLike;
  now?: () => number;
  maxEntries?: number;
  /** 注册 window.storage / pagehide 监听（默认单例使用） */
  attachGlobalListeners?: boolean;
}

export function isNegativeStatus(status: LinkValidatorStatus): boolean {
  return status !== 'ok' && status !== 'redirect';
}

export function formatCacheDuration(ms: number): string {
  const t = getTranslator();
  if (ms < 60 * 1000) return t('validator.seconds', { count: Math.round(ms / 1000) });
  if (ms < 60 * 60 * 1000) return t('validator.minutes', { count: Math.round(ms / 60000) });
  return t('validator.hours', { count: Math.round(ms / 3600000) });
}

/**
 * 把书签 URL 规范化为「HTTP 请求目标」。
 * - fragment 不发送给服务器，剔除
 * - query 片段排序但保留原始编码，避免改变服务端语义
 * - 协议/主机小写、去掉默认端口、空 path 补 '/'
 * - 非 http(s) 返回 null（与 checkUrlProtocol 的 'check' 分支严格对应，不入缓存）
 */
export function canonicalizeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return null;

    const defaultPort = protocol === 'https:' ? '443' : '80';
    const port = parsed.port && parsed.port !== defaultPort ? `:${parsed.port}` : '';
    const auth = parsed.username
      ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ''}@`
      : '';
    const pathname = parsed.pathname || '/';
    const queryParts = parsed.search.slice(1).split('&').filter(Boolean).sort();
    const search = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

    return `${protocol}//${auth}${parsed.hostname.toLowerCase()}${port}${pathname}${search}`;
  } catch {
    return null;
  }
}

/** 超时档位：不同严格度的校验不共享结论 */
export function timeoutBucket(timeout: number): string {
  if (!Number.isFinite(timeout) || timeout <= 8000) return 't8';
  if (timeout <= 15000) return 't15';
  return 't30';
}

/**
 * 缓存键 = 版本 + 策略版本 + 超时档位 + 规范化 URL。
 * 与「规范化后的待验证 URL + 本次校验配置」一一对应；非 http(s) 不产生键。
 */
export function buildValidationKey(rawUrl: string, context: ValidationContext): string | null {
  const canonical = canonicalizeUrl(rawUrl);
  if (!canonical) return null;
  const version = context.strategyVersion ?? STRATEGY_VERSION;
  return `v${INDEX_VERSION}|${version}|${timeoutBucket(context.timeout)}|${canonical}`;
}

/** 与缓存命中判定共用同一套有效性规则，供查看界面标注「有效 / 已过期」 */
export function isCacheEntryFresh(
  entry: Pick<CacheEntryDetail, 'validatedAt' | 'expiresAt'>,
  now: number
): boolean {
  return (
    entry.expiresAt > now &&
    entry.validatedAt <= now + CLOCK_SKEW_MS &&
    now - entry.validatedAt < MAX_AGE_MS
  );
}

function isFresh(entry: CacheEntry, now: number): boolean {
  return isCacheEntryFresh(entry, now);
}

function emptyIndex(now: number): CacheIndex {
  return { version: INDEX_VERSION, revision: 0, clearSequence: 0, updatedAt: now, entries: {} };
}

/** 只有这 6 种结论会被写入缓存，其它状态都视为脏数据 */
const CACHEABLE_STATUSES: readonly string[] = [
  'ok', 'redirect', 'client_error', 'server_error', 'network_error', 'timeout'
];

/** storage 可能被其它版本或扩展改写，展示前做基本形状校验 */
function isCacheEntryLike(value: unknown): value is CacheEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<CacheEntry>;
  return (
    typeof entry.key === 'string' &&
    typeof entry.url === 'string' &&
    typeof entry.status === 'string' &&
    CACHEABLE_STATUSES.includes(entry.status) &&
    typeof entry.validatedAt === 'number' &&
    typeof entry.expiresAt === 'number'
  );
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key(index: number) { return Array.from(map.keys())[index] ?? null; },
    getItem(key: string) { return map.get(key) ?? null; },
    setItem(key: string, value: string) { map.set(key, value); },
    removeItem(key: string) { map.delete(key); }
  };
}

function resolveStorage(explicit?: StorageLike): { storage: StorageLike; degraded: boolean } {
  if (explicit) return { storage: explicit, degraded: false };
  try {
    if (typeof localStorage !== 'undefined') {
      return { storage: localStorage, degraded: false };
    }
  } catch {
    // localStorage 可能因隐私设置抛错，降级为内存
  }
  return { storage: createMemoryStorage(), degraded: true };
}

const EMPTY_STATS: CacheStats = {
  count: 0,
  size: 0,
  expired: 0,
  byStatus: {},
  degraded: false,
  updatedAt: 0
};

export class ValidationCache {
  private readonly storage: StorageLike;
  private readonly nowFn: () => number;
  private readonly maxEntries: number;
  private index: CacheIndex;
  private statsSnapshot: CacheStats = EMPTY_STATS;
  private readonly inFlight = new Map<string, Promise<ValidationSnapshot>>();
  private readonly listeners = new Set<() => void>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private statsDirty = true;
  private degraded: boolean;
  private lastError?: string;
  private lastPruneAt = 0;
  private writesSincePrune = 0;
  private loaded = false;
  /** clear / invalidate 递增，使失效前发出的在途结果不再回填 */
  private generation = 0;

  constructor(options: ValidationCacheOptions = {}) {
    const resolved = resolveStorage(options.storage);
    this.storage = resolved.storage;
    this.degraded = resolved.degraded;
    this.nowFn = options.now ?? Date.now;
    this.maxEntries = Math.max(1, options.maxEntries ?? MAX_ENTRIES);
    this.index = emptyIndex(this.nowFn());

    if (options.attachGlobalListeners) {
      this.attachGlobalListeners();
    }
  }

  /** 稳定的订阅函数，可直接传给 useSyncExternalStore */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** 稳定的快照函数，返回引用不变的对象直到数据真正变化 */
  getStats = (): CacheStats => {
    this.ensureLoaded();
    if (this.statsDirty) this.recomputeStats();
    return this.statsSnapshot;
  };

  stats(): CacheStats {
    return this.getStats();
  }

  /**
   * 列出全部缓存明细（含已过期但尚未清扫的条目），按校验时间倒序。
   * 纯读内存镜像、不修改数据、返回字段拷贝，界面可安全持有。
   * 相对时间（是否过期 / 剩余时间）由界面按当前时间计算，避免每秒重算整个列表。
   */
  list(): CacheEntryDetail[] {
    this.ensureLoaded();
    return Object.values(this.index.entries)
      .filter(isCacheEntryLike)
      .map(entry => ({
        key: entry.key,
        url: entry.url,
        status: entry.status,
        statusCode: entry.statusCode,
        statusText: entry.statusText,
        redirectUrl: entry.redirectUrl,
        responseTime: entry.responseTime,
        errorMessage: entry.errorMessage,
        validatedAt: entry.validatedAt,
        expiresAt: entry.expiresAt,
        ttl: entry.ttl,
        strategyVersion: entry.strategyVersion,
        timeout: entry.timeout,
        isNegative: entry.isNegative
      }))
      .sort((a, b) => b.validatedAt - a.validatedAt || a.key.localeCompare(b.key));
  }

  /** 读取一条未过期缓存；过期/脏数据会被就地删除 */
  get(rawUrl: string, context: ValidationContext): CacheHit | null {
    this.ensureLoaded();
    const key = buildValidationKey(rawUrl, context);
    const canonical = canonicalizeUrl(rawUrl);
    if (!key || !canonical) return null;

    const entry = this.index.entries[key];
    if (!entry) return null;

    // 键/URL 双重校验：即使存储被外部改写也不会返回错配结果
    if (entry.key !== key || entry.url !== canonical || !isFresh(entry, this.nowFn())) {
      delete this.index.entries[key];
      this.touch();
      return null;
    }

    const { snapshot, info } = this.toHit(entry);
    return { snapshot, info };
  }

  /**
   * 验证流程唯一入口：
   * 命中 → 直接返回；未命中 → 校验 → 写缓存，并对同键并发请求去重。
   */
  async resolve(
    rawUrl: string,
    context: ValidationContext,
    options: ResolveOptions
  ): Promise<ResolveResult> {
    const key = buildValidationKey(rawUrl, context);
    if (!key) {
      return { snapshot: await options.validate(rawUrl), cache: null, deduped: false };
    }

    const enabled = options.enabled !== false;
    if (enabled && !options.force) {
      const hit = this.get(rawUrl, context);
      if (hit) return { snapshot: hit.snapshot, cache: hit.info, deduped: false };
    }

    const running = this.inFlight.get(key);
    if (running) {
      return { snapshot: await running, cache: null, deduped: true };
    }

    const canonical = canonicalizeUrl(rawUrl)!;
    const generation = this.generation;
    const task = (async (): Promise<ValidationSnapshot> => {
      const snapshot = await options.validate(rawUrl);
      // 停止扫描 / 缓存刚被清空 / 本轮缓存被禁用时，结果只返回不落地
      if (generation === this.generation && !options.signal?.aborted && enabled) {
        this.setEntry(key, canonical, snapshot, context);
      }
      return snapshot;
    })();

    this.inFlight.set(key, task);
    try {
      const snapshot = await task;
      return { snapshot, cache: null, deduped: false };
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** 使某个 URL 在所有策略版本/超时档位下的缓存全部失效 */
  invalidate(rawUrl: string): number {
    this.ensureLoaded();
    const canonical = canonicalizeUrl(rawUrl);
    if (!canonical) return 0;
    const removed = this.removeWhere(key => key.endsWith(`|${canonical}`));
    if (removed > 0) this.generation++;
    return removed;
  }

  /** 主动清扫过期条目，返回清理数量（查看界面提供手动清理入口） */
  purgeExpired(): number {
    this.ensureLoaded();
    const now = this.nowFn();
    return this.removeWhere(key => !isFresh(this.index.entries[key], now));
  }

  clear(): void {
    this.ensureLoaded();
    const previous = this.index;
    this.index = {
      version: INDEX_VERSION,
      revision: previous.revision ?? 0,
      clearSequence: (previous.clearSequence ?? 0) + 1,
      updatedAt: this.nowFn(),
      entries: {}
    };
    this.inFlight.clear();
    this.generation++;
    this.dirty = true;
    this.cancelFlush();
    // 写入空索引而非删除键，跨标签才能感知「全清」
    this.writeImmediately(false);
    this.recomputeStats();
  }

  /** 立即把内存镜像落盘；页面关闭前调用 */
  flush(): void {
    if (!this.loaded) return;
    this.cancelFlush();
    if (this.dirty) this.writeImmediately();
    if (this.statsDirty) this.recomputeStats();
  }

  /** 其他标签页写入索引后调用：重新读取并按 validatedAt 合并，避免互相覆盖 */
  handleExternalChange(): void {
    if (!this.loaded) return;
    this.mergeExternal();
    this.statsDirty = true;
    this.recomputeStats();
  }

  /** 当前等待中的校验数，供调试/测试观察去重效果 */
  get pendingCount(): number {
    return this.inFlight.size;
  }

  private toHit(entry: CacheEntry): CacheHit {
    const info: LinkValidationCacheInfo = {
      validatedAt: entry.validatedAt,
      expiresAt: entry.expiresAt,
      ttl: entry.ttl,
      isNegative: entry.isNegative
    };
    const snapshot: ValidationSnapshot = {
      status: entry.status,
      statusCode: entry.statusCode,
      statusText: entry.statusText,
      redirectUrl: entry.redirectUrl,
      responseTime: entry.responseTime,
      errorMessage: entry.errorMessage
    };
    return { snapshot, info };
  }

  private setEntry(
    key: string,
    canonical: string,
    snapshot: ValidationSnapshot,
    context: ValidationContext
  ): void {
    this.ensureLoaded();
    const ttl = CACHE_TTL[snapshot.status];
    // checking/pending/skipped 不是校验结论，不缓存
    if (ttl === undefined) {
      delete this.index.entries[key];
      this.touch();
      return;
    }

    const now = this.nowFn();
    const strategyVersion = context.strategyVersion ?? STRATEGY_VERSION;
    const entry: CacheEntry = {
      key,
      url: canonical,
      status: snapshot.status,
      statusCode: snapshot.statusCode,
      statusText: snapshot.statusText,
      redirectUrl: snapshot.redirectUrl,
      responseTime: snapshot.responseTime,
      errorMessage: snapshot.errorMessage,
      validatedAt: now,
      expiresAt: now + ttl,
      ttl,
      strategyVersion,
      timeout: context.timeout,
      isNegative: isNegativeStatus(snapshot.status)
    };
    this.index.entries[key] = entry;

    this.maybePrune(now);
    this.touch();
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.index = this.readIndex() ?? emptyIndex(this.nowFn());
    this.removeLegacyKeys();
    if (this.maybePrune(this.nowFn(), true) > 0) this.touch();
    this.recomputeStats();
  }

  private readIndex(): CacheIndex | null {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed !== 'object' || parsed === null ||
        (parsed as CacheIndex).version !== INDEX_VERSION ||
        typeof (parsed as CacheIndex).updatedAt !== 'number' ||
        typeof (parsed as CacheIndex).entries !== 'object' ||
        (parsed as CacheIndex).entries === null
      ) {
        return null;
      }
      return parsed as CacheIndex;
    } catch {
      return null;
    }
  }

  /** 一次性清理旧版 v1 的 N 个分散 key */
  private removeLegacyKeys(): void {
    try {
      const legacy: string[] = [];
      for (let i = 0; i < this.storage.length; i++) {
        const key = this.storage.key(i);
        if (key?.startsWith(LEGACY_KEY_PREFIX)) legacy.push(key);
      }
      legacy.forEach(key => this.storage.removeItem(key));
    } catch {
      // 忽略：不影响新缓存工作
    }
  }

  /** 过期清扫 + 容量淘汰（按校验时间保留最新）；全量扫描按时间/写入次数节流 */
  private maybePrune(now: number, force = false): number {
    this.writesSincePrune++;
    if (
      !force &&
      this.writesSincePrune < PRUNE_WRITE_THRESHOLD &&
      now - this.lastPruneAt < PRUNE_INTERVAL_MS
    ) {
      return 0;
    }
    this.lastPruneAt = now;
    this.writesSincePrune = 0;
    return this.prune(now);
  }

  private prune(now: number): number {
    let removed = 0;
    for (const [key, entry] of Object.entries(this.index.entries)) {
      if (!isFresh(entry, now)) {
        delete this.index.entries[key];
        removed++;
      }
    }
    const keys = Object.keys(this.index.entries);
    if (keys.length > this.maxEntries) {
      keys.sort((a, b) => this.index.entries[a].validatedAt - this.index.entries[b].validatedAt);
      for (let i = 0; i < keys.length - this.maxEntries; i++) {
        delete this.index.entries[keys[i]];
        removed++;
      }
    }
    return removed;
  }

  private removeWhere(predicate: (key: string) => boolean): number {
    let removed = 0;
    for (const key of Object.keys(this.index.entries)) {
      if (predicate(key)) {
        delete this.index.entries[key];
        removed++;
      }
    }
    if (removed > 0) this.touch();
    return removed;
  }

  private touch(): void {
    // updatedAt 表示「上次落盘时间」，只在 writeImmediately 中推进，
    // 这样跨标签合并时与 storage 中的版本比较才有意义。
    this.dirty = true;
    // 统计重算合并到下一个 tick，避免每写入一条就全量遍历索引
    this.statsDirty = true;
    this.scheduleFlush();
  }

  private recomputeStats(): void {
    this.statsDirty = false;
    const now = this.nowFn();
    let count = 0;
    let size = 0;
    let expired = 0;
    const byStatus: Record<string, number> = {};
    for (const [key, entry] of Object.entries(this.index.entries)) {
      if (!isFresh(entry, now)) {
        expired++;
        continue;
      }
      count++;
      byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1;
      size += key.length + JSON.stringify(entry).length;
    }
    const next: CacheStats = {
      count,
      size,
      expired,
      byStatus,
      degraded: this.degraded,
      lastError: this.lastError,
      updatedAt: this.index.updatedAt
    };
    if (JSON.stringify(this.statsSnapshot) === JSON.stringify(next)) return;
    this.statsSnapshot = next;
    this.listeners.forEach(listener => listener());
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 0);
    // Node 环境下不阻止进程退出
    const timer = this.flushTimer as ReturnType<typeof setTimeout> & { unref?: () => void };
    timer.unref?.();
  }

  private cancelFlush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /** 落盘前/收到 storage 事件时合并其他标签页的写入，避免整体覆盖 */
  private mergeExternal(): void {
    const external = this.readIndex();
    if (!external) return;
    const externalRevision = external.revision ?? 0;
    const localRevision = this.index.revision ?? 0;
    const externalClear = external.clearSequence ?? 0;
    const localClear = this.index.clearSequence ?? 0;

    // 其他标签执行了 clear()：全清信号优先于 revision 比较，
    // 否则本标签后落盘一次就会把「全清」误当成旧版本而无视。
    if (externalClear > localClear) {
      const kept: Record<string, CacheEntry> = {};
      // 全清之后本标签新产生的结论要保留（时间戳晚于外部清空时刻）
      for (const [key, entry] of Object.entries(this.index.entries)) {
        if (entry.validatedAt > external.updatedAt) kept[key] = entry;
      }
      this.index = {
        version: INDEX_VERSION,
        revision: Math.max(externalRevision, localRevision),
        clearSequence: externalClear,
        updatedAt: Math.max(external.updatedAt, this.index.updatedAt),
        entries: kept
      };
      return;
    }

    if (externalRevision <= localRevision && external.updatedAt <= this.index.updatedAt) return;

    // 逐条按 validatedAt 取新，幂等且不会丢失本地尚未落盘的条目
    for (const [key, entry] of Object.entries(external.entries)) {
      const local = this.index.entries[key];
      if (!local || entry.validatedAt > local.validatedAt) {
        this.index.entries[key] = entry;
      }
    }
    this.index.revision = Math.max(localRevision, externalRevision);
    this.index.updatedAt = Math.max(this.index.updatedAt, external.updatedAt);
    this.maybePrune(this.nowFn());
  }

  private writeImmediately(merge = true): void {
    if (!this.dirty) return;
    if (merge) this.mergeExternal();
    this.index.revision = (this.index.revision ?? 0) + 1;
    this.index.updatedAt = this.nowFn();
    this.maybePrune(this.nowFn());
    this.dirty = false;

    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.index));
      if (this.degraded) {
        this.degraded = false;
        this.lastError = undefined;
        this.statsDirty = true;
      }
    } catch {
      // 配额不足：先淘汰 25% 最旧条目再试一次，仍失败则本次会话只用内存
      const keys = Object.keys(this.index.entries)
        .sort((a, b) => this.index.entries[a].validatedAt - this.index.entries[b].validatedAt);
      const dropCount = Math.max(1, Math.ceil(keys.length / 4));
      keys.slice(0, dropCount).forEach(key => { delete this.index.entries[key]; });
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(this.index));
        this.degraded = false;
        this.lastError = undefined;
      } catch (retryError) {
        this.degraded = true;
        this.lastError = (retryError as Error)?.message ?? getTranslator()('validator.storageWriteFailed');
      }
      this.statsDirty = true;
    }
    this.recomputeStats();
  }

  private attachGlobalListeners(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY || event.key === null) {
        this.handleExternalChange();
      }
    });
    const persist = () => this.flush();
    window.addEventListener('pagehide', persist);
    window.addEventListener('beforeunload', persist);
  }
}

export function createValidationCache(options: ValidationCacheOptions = {}): ValidationCache {
  return new ValidationCache(options);
}

/** 扩展页面共享的单例 */
export const validationCache = createValidationCache({ attachGlobalListeners: true });
