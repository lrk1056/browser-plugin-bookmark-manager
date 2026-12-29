import type { BookmarkNode } from '../types';

/**
 * 扩展 API 兼容层。
 * - 扩展页面：直接委托 chrome.*，行为与原来完全一致。
 * - 普通网页（如 Vite dev server 打开的页面）：chrome.storage / chrome.bookmarks
 *   不存在，降级为 localStorage 与空书签树，避免启动时抛出
 *   "Cannot read properties of undefined (reading 'local')"。
 */

export type StorageChangeMap = { [key: string]: chrome.storage.StorageChange };
export type StorageChangeListener = (changes: StorageChangeMap) => void;

type StorageKeys = string | string[] | null;
type StorageRecord = Record<string, unknown>;

const FALLBACK_PREFIX = '__bm_dev_storage__';

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.storage?.local?.get === 'function';
}

function hasChromeBookmarks(): boolean {
  return typeof chrome !== 'undefined' && typeof chrome.bookmarks?.getTree === 'function';
}

function parseValue(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function listFallbackKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const rawKey = localStorage.key(i);
    if (rawKey?.startsWith(FALLBACK_PREFIX)) {
      keys.push(rawKey.slice(FALLBACK_PREFIX.length));
    }
  }
  return keys;
}

async function fallbackGet(keys: StorageKeys): Promise<StorageRecord> {
  const keyList = keys === null ? listFallbackKeys() : Array.isArray(keys) ? keys : [keys];
  const result: StorageRecord = {};
  for (const key of keyList) {
    const value = parseValue(localStorage.getItem(FALLBACK_PREFIX + key));
    if (value !== undefined) result[key] = value;
  }
  return result;
}

const fallbackListeners = new Set<StorageChangeListener>();
let storageEventAttached = false;

function notify(changes: StorageChangeMap): void {
  fallbackListeners.forEach(listener => listener(changes));
}

function handleWindowStorage(event: StorageEvent): void {
  if (!event.key?.startsWith(FALLBACK_PREFIX)) return;
  const key = event.key.slice(FALLBACK_PREFIX.length);
  notify({
    [key]: { oldValue: parseValue(event.oldValue), newValue: parseValue(event.newValue) }
  });
}

async function fallbackSet(items: Record<string, unknown>): Promise<void> {
  const changes: StorageChangeMap = {};
  for (const [key, value] of Object.entries(items)) {
    const storageKey = FALLBACK_PREFIX + key;
    const oldValue = parseValue(localStorage.getItem(storageKey));
    localStorage.setItem(storageKey, JSON.stringify(value));
    changes[key] = { oldValue, newValue: value };
  }
  notify(changes);
}

async function fallbackRemove(keys: string | string[]): Promise<void> {
  const keyList = Array.isArray(keys) ? keys : [keys];
  const changes: StorageChangeMap = {};
  for (const key of keyList) {
    const storageKey = FALLBACK_PREFIX + key;
    const oldValue = parseValue(localStorage.getItem(storageKey));
    localStorage.removeItem(storageKey);
    changes[key] = { oldValue };
  }
  notify(changes);
}

export const extensionStorage = {
  get(keys: StorageKeys): Promise<StorageRecord> {
    return hasChromeStorage()
      ? chrome.storage.local.get(keys) as Promise<StorageRecord>
      : fallbackGet(keys);
  },

  set(items: Record<string, unknown>): Promise<void> {
    return hasChromeStorage()
      ? chrome.storage.local.set(items)
      : fallbackSet(items);
  },

  remove(keys: string | string[]): Promise<void> {
    return hasChromeStorage()
      ? chrome.storage.local.remove(keys)
      : fallbackRemove(keys);
  },

  onChanged: {
    addListener(listener: StorageChangeListener): void {
      if (hasChromeStorage()) {
        chrome.storage.local.onChanged.addListener(listener);
        return;
      }
      fallbackListeners.add(listener);
      if (!storageEventAttached) {
        window.addEventListener('storage', handleWindowStorage);
        storageEventAttached = true;
      }
    },

    removeListener(listener: StorageChangeListener): void {
      if (hasChromeStorage()) {
        chrome.storage.local.onChanged.removeListener(listener);
        return;
      }
      fallbackListeners.delete(listener);
      if (fallbackListeners.size === 0 && storageEventAttached) {
        window.removeEventListener('storage', handleWindowStorage);
        storageEventAttached = false;
      }
    }
  }
};

/** 非扩展环境下返回空树，保证页面可正常渲染而不是进入错误态。 */
export async function getBookmarkTree(): Promise<BookmarkNode[]> {
  if (!hasChromeBookmarks()) return [];
  return (await chrome.bookmarks.getTree()) as unknown as BookmarkNode[];
}

/** 修改标题；非扩展环境下仅更新前端本地状态。 */
export async function updateBookmarkTitle(id: string, title: string): Promise<void> {
  if (!hasChromeBookmarks()) return;
  await chrome.bookmarks.update(id, { title });
}

/** 移动书签（可指定目标文件夹内的位置）；非扩展环境下仅更新前端本地状态。 */
export async function moveBookmarkNode(
  id: string,
  destination: { parentId: string; index?: number }
): Promise<void> {
  if (!hasChromeBookmarks()) return;
  await chrome.bookmarks.move(id, destination);
}

/** 删除书签；非扩展环境下仅更新前端本地状态。 */
export async function removeBookmarkNode(id: string): Promise<void> {
  if (!hasChromeBookmarks()) return;
  await chrome.bookmarks.remove(id);
}
