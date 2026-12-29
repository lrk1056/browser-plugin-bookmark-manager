// 后台脚本 - 处理插件图标点击事件和代理请求
import md5 from 'blueimp-md5';
import { setGlobalLanguage, getTranslator, type Language } from '../i18n';

// 后台与设置页共用同一语言偏好：启动时读取，并在设置变化时跟随切换，
// 保证后台返回的用户可见文案（如同步错误信息）与界面语言一致
const PREFERENCES_KEY = 'preferences_settings';
chrome.storage.local.get([PREFERENCES_KEY], (result) => {
  const stored = result?.[PREFERENCES_KEY] as { language?: Language } | undefined;
  if (stored?.language) setGlobalLanguage(stored.language);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[PREFERENCES_KEY]) {
    const lang = (changes[PREFERENCES_KEY].newValue as { language?: Language } | undefined)?.language;
    if (lang) setGlobalLanguage(lang);
  }
});

// 管理页面的URL标识
const MANAGER_URL_PATTERN = 'index.html';

// WebDAV 认证缓存存储键
const AUTH_CACHE_KEY = 'webdav_auth_cache';
const AUTH_CACHE_EXPIRY = 24 * 60 * 60 * 1000; // 24小时过期

// 目录存在缓存存储键
const DIR_CACHE_KEY = 'webdav_dir_cache';
const DIR_CACHE_EXPIRY = 7 * 24 * 60 * 60 * 1000; // 7天过期

// 内存中的临时缓存
const memoryAuthCache: Map<string, {
  authType: 'Basic' | 'Digest';
  nonce?: string;
  realm?: string;
  timestamp: number;
}> = new Map();

// 内存中的目录存在缓存
const memoryDirCache: Map<string, {
  exists: boolean;
  timestamp: number;
}> = new Map();

// 缓存加载状态
let authCacheLoaded = false;
let dirCacheLoaded = false;

/**
 * 获取缓存键
 */
function getCacheKey(url: string, username: string): string {
  const urlObj = new URL(url);
  return `${urlObj.origin}:${username}`;
}

/**
 * 从 chrome.storage 加载认证缓存
 */
async function loadAuthCache(): Promise<void> {
  // 防止重复加载
  if (authCacheLoaded) return;

  try {
    const result = await chrome.storage.local.get(AUTH_CACHE_KEY);
    if (result[AUTH_CACHE_KEY]) {
      const stored = result[AUTH_CACHE_KEY];
      const now = Date.now();
      // 只加载未过期的缓存
      for (const [key, value] of Object.entries(stored)) {
        const cache = value as { authType: 'Basic' | 'Digest'; nonce?: string; realm?: string; timestamp: number };
        if (now - cache.timestamp < AUTH_CACHE_EXPIRY) {
          memoryAuthCache.set(key, cache);
        }
      }
      console.log('[AuthCache] 已从存储加载认证缓存:', memoryAuthCache.size);
    }
    authCacheLoaded = true;
  } catch (error) {
    console.error('[AuthCache] 加载缓存失败:', error);
  }
}

/**
 * 保存认证缓存到 chrome.storage
 */
async function saveAuthCache(): Promise<void> {
  try {
    const cacheObj: Record<string, unknown> = {};
    memoryAuthCache.forEach((value, key) => {
      cacheObj[key] = value;
    });
    await chrome.storage.local.set({ [AUTH_CACHE_KEY]: cacheObj });
    console.log('[AuthCache] 已保存认证缓存到存储');
  } catch (error) {
    console.error('[AuthCache] 保存缓存失败:', error);
  }
}

/**
 * 加载目录存在缓存
 */
async function loadDirCache(): Promise<void> {
  // 防止重复加载
  if (dirCacheLoaded) return;

  try {
    const result = await chrome.storage.local.get(DIR_CACHE_KEY);
    if (result[DIR_CACHE_KEY]) {
      const stored = result[DIR_CACHE_KEY];
      const now = Date.now();
      for (const [key, value] of Object.entries(stored)) {
        const cache = value as { exists: boolean; timestamp: number };
        if (now - cache.timestamp < DIR_CACHE_EXPIRY) {
          memoryDirCache.set(key, cache);
        }
      }
      console.log('[DirCache] 已从存储加载目录缓存:', memoryDirCache.size);
    }
    dirCacheLoaded = true;
  } catch (error) {
    console.error('[DirCache] 加载缓存失败:', error);
  }
}

/**
 * 保存目录存在缓存
 */
async function saveDirCache(): Promise<void> {
  try {
    const cacheObj: Record<string, unknown> = {};
    memoryDirCache.forEach((value, key) => {
      cacheObj[key] = value;
    });
    await chrome.storage.local.set({ [DIR_CACHE_KEY]: cacheObj });
  } catch (error) {
    console.error('[DirCache] 保存缓存失败:', error);
  }
}

/**
 * 检查目录是否已确认存在
 */
async function isDirConfirmedExists(dirPath: string): Promise<boolean> {
  // 确保缓存已加载
  if (!dirCacheLoaded) {
    await loadDirCache();
  }

  const cached = memoryDirCache.get(dirPath);
  if (!cached) return false;
  if (Date.now() - cached.timestamp > DIR_CACHE_EXPIRY) {
    memoryDirCache.delete(dirPath);
    return false;
  }
  return cached.exists;
}

/**
 * 标记目录为已存在
 */
async function markDirExists(dirPath: string): Promise<void> {
  memoryDirCache.set(dirPath, { exists: true, timestamp: Date.now() });
  await saveDirCache();
}

/**
 * 获取认证缓存
 */
function getCachedAuth(url: string, username: string): {
  authType: 'Basic' | 'Digest';
  nonce?: string;
  realm?: string;
} | null {
  const key = getCacheKey(url, username);
  const cached = memoryAuthCache.get(key);
  if (!cached) return null;

  // 检查是否过期
  if (Date.now() - cached.timestamp > AUTH_CACHE_EXPIRY) {
    memoryAuthCache.delete(key);
    return null;
  }

  return {
    authType: cached.authType,
    nonce: cached.nonce,
    realm: cached.realm,
  };
}

/**
 * 设置认证缓存
 */
async function setCachedAuth(
  url: string,
  username: string,
  authType: 'Basic' | 'Digest',
  nonce?: string,
  realm?: string
): Promise<void> {
  const key = getCacheKey(url, username);
  memoryAuthCache.set(key, {
    authType,
    nonce,
    realm,
    timestamp: Date.now(),
  });
  await saveAuthCache();
}

/**
 * 清除认证缓存
 */
async function clearCachedAuth(url: string, username: string): Promise<void> {
  const key = getCacheKey(url, username);
  memoryAuthCache.delete(key);
  await saveAuthCache();
  console.log('[AuthCache] 已清除认证缓存:', key);
}

/**
 * 加载图片并转换为 ImageData
 */
async function loadImageAsImageData(path: string, size: number): Promise<ImageData | null> {
  try {
    const response = await fetch(chrome.runtime.getURL(path));
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob, { resizeWidth: size, resizeHeight: size });
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size);
  } catch (error) {
    console.error('加载图标失败:', error);
    return null;
  }
}

/**
 * 根据 logo 值更新插件图标
 */
async function updateExtensionIcon(logo: string): Promise<void> {
  try {
    // 确定图标路径
    let iconPath: string;
    if (logo === 'icon.svg') {
      iconPath = 'icons/icon48.png';
    } else if (logo.startsWith('logo')) {
      const num = logo.replace('logo', '');
      iconPath = `logos/${num}.png`;
    } else {
      iconPath = 'icons/icon48.png';
    }

    // 加载并设置图标（16x16 用于工具栏）
    const imageData = await loadImageAsImageData(iconPath, 16);
    if (imageData) {
      await chrome.action.setIcon({ imageData: { 16: imageData } });
    }
  } catch (error) {
    console.error('更新图标失败:', error);
  }
}

/**
 * 打开或切换到书签管理页面
 */
async function openManagerPage(): Promise<void> {
  try {
    // 获取所有标签页
    const tabs = await chrome.tabs.query({});

    // 查找已存在的管理页面
    const existingTab = tabs.find(
      (tab) => tab.url && tab.url.includes(MANAGER_URL_PATTERN)
    );

    if (existingTab && existingTab.id) {
      // 如果存在，切换到该标签页并激活窗口
      await chrome.tabs.update(existingTab.id, { active: true });
      if (existingTab.windowId) {
        await chrome.windows.update(existingTab.windowId, { focused: true });
      }
    } else {
      // 如果不存在，创建新标签页
      // 使用chrome.runtime.getURL获取扩展内页面的完整URL
      const managerUrl = chrome.runtime.getURL('index.html');
      await chrome.tabs.create({ url: managerUrl });
    }
  } catch (error) {
    console.error('打开管理页面失败:', error);
  }
}

// 监听插件图标点击事件
chrome.action.onClicked.addListener(openManagerPage);

// 安装时的初始化
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('懒猫书签管理插件已安装');
    // 可以在这里设置默认配置
    chrome.storage.local.set({
      scanTimeout: 10000,
      lastScanTime: null,
    });
  }
});

// Service Worker 启动时加载缓存
chrome.runtime.onStartup.addListener(() => {
  loadAuthCache();
  loadDirCache();
});

// 立即加载缓存（处理 Service Worker 重新激活的情况）
loadAuthCache();
loadDirCache();

// 监听偏好设置变化，同步更新插件图标
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.preferences_settings) {
    const newSettings = changes.preferences_settings.newValue;
    if (newSettings && newSettings.logo) {
      updateExtensionIcon(newSettings.logo);
    }
  }
});

// 启动时加载当前图标设置
chrome.storage.local.get('preferences_settings').then((result) => {
  if (result.preferences_settings?.logo) {
    updateExtensionIcon(result.preferences_settings.logo);
  }
});

/**
 * 处理来自内容脚本的链接验证请求
 * Background Script 不受 CORS 限制，可以正常获取重定向信息
 */
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'VALIDATE_LINK') {
    handleValidateLink(request.url, request.method, request.timeout)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({
        success: false,
        error: error.message
      }));
    return true; // 保持消息通道开放
  }

  if (request.type === 'WEBDAV_REQUEST') {
    handleWebDAVRequest(request.config)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({
        success: false,
        error: error.message
      }));
    return true; // 保持消息通道开放
  }
});

/**
 * 在 Background Script 中执行链接验证
 * 这可以绕过 CORS 限制，获取完整的响应信息
 */
async function handleValidateLink(
  url: string,
  method: 'HEAD' | 'GET',
  timeout: number
): Promise<{
  success: boolean;
  status?: number;
  statusText?: string;
  headers?: Record<string, string>;
  error?: string;
}> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      method,
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'manual', // 关键：手动处理重定向
      headers: {
        'Accept': '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Cache-Control': 'no-cache',
      }
    });

    clearTimeout(timeoutId);

    // 提取响应头
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    return {
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers
    };
  } catch (error) {
    clearTimeout(timeoutId);
    return {
      success: false,
      error: (error as Error).message
    };
  }
}

/**
 * 处理 WebDAV 请求
 * Background Script 不受 CORS 限制，可以正常访问 WebDAV 服务器
 */
interface WebDAVRequestConfig {
  url: string;
  method: 'HEAD' | 'GET' | 'PUT' | 'MKCOL' | 'DELETE';
  username: string;
  password: string;
  authType: 'Basic' | 'Digest' | 'auto';
  body?: string;
  timeout: number;
}

interface WebDAVResponse {
  success: boolean;
  status?: number;
  statusText?: string;
  body?: string;
  error?: string;
  authType?: 'Basic' | 'Digest';
}

// Digest 认证缓存 - 已迁移到统一的认证缓存系统
// 使用 getCachedAuth / setCachedAuth / clearCachedAuth 函数

/**
 * 生成 Basic Auth 头
 */
function generateBasicAuth(username: string, password: string): string {
  const credentials = btoa(`${username}:${password}`);
  return `Basic ${credentials}`;
}

/**
 * 解析 Digest 挑战头
 */
function parseDigestChallenge(wwwAuth: string | null): { realm: string; nonce: string } | null {
  if (!wwwAuth?.startsWith('Digest ')) return null;
  const challenge: Record<string, string> = {};
  wwwAuth.substring(7).split(',').forEach(part => {
    const match = part.trim().match(/^(.+?)=(?:"(.+)"|(.+))$/);
    if (match) challenge[match[1]] = match[2] || match[3];
  });
  if (challenge.realm && challenge.nonce) {
    return { realm: challenge.realm, nonce: challenge.nonce };
  }
  return null;
}

/**
 * 计算 Digest 响应
 */
function calcDigestResponse(
  username: string,
  password: string,
  realm: string,
  nonce: string,
  method: string,
  uri: string
): string {
  // HA1 = MD5(username:realm:password)
  const ha1 = md5(`${username}:${realm}:${password}`);
  // HA2 = MD5(method:uri)
  const ha2 = md5(`${method}:${uri}`);
  // Response = MD5(HA1:nonce:HA2)
  const response = md5(`${ha1}:${nonce}:${ha2}`);
  return response;
}

/**
 * 生成 Digest Auth 头
 */
function generateDigestAuth(
  username: string,
  password: string,
  method: string,
  uri: string,
  realm: string,
  nonce: string
): string {
  const response = calcDigestResponse(username, password, realm, nonce, method, uri);
  return `Digest username="${username}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
}

/**
 * 获取 Digest Auth 头（带缓存和自动获取 nonce）
 */
async function getDigestAuth(
  url: string,
  method: string,
  username: string,
  password: string
): Promise<string | null> {
  const urlObj = new URL(url);
  const uri = urlObj.pathname;

  // 从统一缓存获取 nonce 和 realm
  const cached = getCachedAuth(url, username);
  let nonce = cached?.nonce || '';
  let realm = cached?.realm || '';

  // 如果没有缓存，先发送请求获取 nonce
  // 注意：使用 HEAD 请求而不是实际方法，避免副作用（如 MKCOL 会创建目录）
  if (!nonce) {
    try {
      // Nextcloud 需要 CSRF 头来获取 nonce
      const headers: Record<string, string> = {};
      if (needsCsrfHeader(url)) {
        headers['X-Requested-With'] = 'XMLHttpRequest';
      }
      const response = await fetch(url, { method: 'HEAD', headers });
      const wwwAuth = response.headers.get('www-authenticate');
      const challenge = parseDigestChallenge(wwwAuth);
      if (challenge) {
        nonce = challenge.nonce;
        realm = challenge.realm;
        // 保存到统一缓存
        await setCachedAuth(url, username, 'Digest', nonce, realm);
      } else {
        return null;
      }
    } catch {
      return null;
    }
  }

  return generateDigestAuth(username, password, method, uri, realm, nonce);
}

/**
 * 清除 Digest 缓存
 */
async function clearDigestCache(url: string, username: string): Promise<void> {
  await clearCachedAuth(url, username);
}

/**
 * 检查是否需要 CSRF 头（Nextcloud 需要）
 */
function needsCsrfHeader(url: string): boolean {
  // Nextcloud 的 WebDAV 路径包含 remote.php/dav
  return url.includes('remote.php') || url.includes('nextcloud');
}

/**
 * 获取请求头（根据 URL 决定是否需要 CSRF 头）
 */
function getRequestHeaders(authHeader: string, url: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Authorization': authHeader,
  };

  // Nextcloud 需要这个头来绕过 CSRF 检查
  if (needsCsrfHeader(url)) {
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }

  return headers;
}

/**
 * 检测认证类型（带用户名密码，用于实际请求前检测）
 * 优先使用缓存，失败时自动更新缓存
 */
async function detectAuthTypeWithAuth(
  url: string,
  username: string,
  password: string
): Promise<'Basic' | 'Digest' | null> {
  // 首先检查缓存
  const cached = getCachedAuth(url, username);
  if (cached) {
    console.log('[AuthCache] 使用缓存的认证类型:', cached.authType);
    return cached.authType;
  }

  try {
    // 先尝试 Basic 认证
    const basicAuth = generateBasicAuth(username, password);
    const headers: Record<string, string> = {
      'Authorization': basicAuth,
    };

    // 只有 Nextcloud 需要 CSRF 头
    if (needsCsrfHeader(url)) {
      headers['X-Requested-With'] = 'XMLHttpRequest';
    }

    const response = await fetch(url, {
      method: 'HEAD',
      headers
    });

    if (response.ok) {
      // 缓存认证类型
      await setCachedAuth(url, username, 'Basic');
      return 'Basic';
    }

    if (response.status === 401) {
      const wwwAuth = response.headers.get('www-authenticate');
      if (wwwAuth?.startsWith('Digest ')) {
        // 解析并缓存 Digest 认证信息
        const challenge = parseDigestChallenge(wwwAuth);
        if (challenge) {
          await setCachedAuth(url, username, 'Digest', challenge.nonce, challenge.realm);
        }
        return 'Digest';
      }
      if (wwwAuth?.startsWith('Basic ')) {
        await setCachedAuth(url, username, 'Basic');
        return 'Basic';
      }
    }
    return 'Basic'; // 默认使用 Basic
  } catch {
    return 'Basic'; // 默认使用 Basic
  }
}

/**
 * 将底层 fetch 错误转换为用户可读的中文说明
 * 避免直接透出 "Failed to fetch" 等无法理解的原始信息
 */
function translateFetchError(error: unknown, timeout?: number): string {
  const t = getTranslator();
  const err = error as Error | undefined;
  const msg = err?.message || '';
  const name = err?.name || '';

  // 超时（AbortController 触发）
  if (name === 'AbortError' || /abort/i.test(msg)) {
    return t('sync.network.timeout', { seconds: timeout ? Math.round(timeout / 1000) : 30 });
  }
  // DNS 解析失败
  if (/ERR_NAME_NOT_RESOLVED|getaddrinfo|ENOTFOUND|name or service not known/i.test(msg)) {
    return t('sync.network.dnsFailed');
  }
  // 证书问题
  if (/SSL|TLS|certificate|CERT/i.test(msg)) {
    return t('sync.network.tlsError');
  }
  // 网络不可达
  if (/Failed to fetch|Load failed|fetch failed|NetworkError|ERR_CONNECTION|network/i.test(msg)) {
    return t('sync.network.requestFailed');
  }
  return msg || t('sync.network.unknown');
}

/**
 * 执行带认证的 WebDAV 请求
 * 支持 Basic 和 Digest 认证，自动处理 401 重试
 */
async function executeWebDAVRequest(
  config: WebDAVRequestConfig,
  authType: 'Basic' | 'Digest',
  isRetry: boolean = false
): Promise<WebDAVResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.timeout);

  try {
    // 生成认证头
    let authHeader: string;
    if (authType === 'Basic') {
      authHeader = generateBasicAuth(config.username, config.password);
    } else {
      const digestHeader = await getDigestAuth(
        config.url,
        config.method,
        config.username,
        config.password
      );
      if (!digestHeader) {
        clearTimeout(timeoutId);
        return { success: false, error: getTranslator()('sync.network.digestInitFailed') };
      }
      authHeader = digestHeader;
    }

    const headers: Record<string, string> = getRequestHeaders(authHeader, config.url);

    // 根据请求方法设置 Content-Type
    if (config.method === 'PUT') {
      headers['Content-Type'] = 'application/json; charset=utf-8';
    }
    // MKCOL 不需要 Content-Type，因为它是创建目录的操作

    const fetchConfig: RequestInit = {
      method: config.method,
      headers,
      signal: controller.signal,
    };

    if (config.body && (config.method === 'PUT' || config.method === 'MKCOL')) {
      fetchConfig.body = config.body;
    }

    console.log(`[WebDAV] ${config.method} ${config.url} with ${authType} auth`);

    const response = await fetch(config.url, fetchConfig);

    console.log(`[WebDAV] ${config.method} response: ${response.status} ${response.statusText}`);

    // 处理 401 错误 - 尝试重试
    if (response.status === 401 && !isRetry) {
      clearTimeout(timeoutId);

      // 清除认证缓存，强制重新检测
      await clearCachedAuth(config.url, config.username);
      console.log('[AuthCache] 认证失败，已清除缓存');

      if (authType === 'Digest') {
        // Digest 认证：清除缓存并重试
        await clearDigestCache(config.url, config.username);
        return executeWebDAVRequest(config, authType, true);
      } else {
        // Basic 认证：可能是服务器实际上需要 Digest，尝试切换
        const wwwAuth = response.headers.get('www-authenticate');
        console.log(`[WebDAV] 401 response, www-authenticate: ${wwwAuth}`);

        if (wwwAuth?.startsWith('Digest ') && config.authType === 'auto') {
          console.log('[WebDAV] Switching to Digest auth');
          // 缓存新的认证类型
          const challenge = parseDigestChallenge(wwwAuth);
          if (challenge) {
            await setCachedAuth(config.url, config.username, 'Digest', challenge.nonce, challenge.realm);
          }
          return executeWebDAVRequest(config, 'Digest', true);
        }

        // 如果是明确的 Basic 认证失败，重试一次
        await new Promise(resolve => setTimeout(resolve, 100));
        return executeWebDAVRequest(config, authType, true);
      }
    }

    clearTimeout(timeoutId);

    // 读取响应体（如果是 GET 请求）
    let body: string | undefined;
    if (config.method === 'GET' && response.ok) {
      body = await response.text();
    }

    // MKCOL 请求：201 表示创建成功，405 表示目录已存在，都是正常情况
    if (config.method === 'MKCOL') {
      if (response.status === 201 || response.status === 405) {
        return {
          success: true,
          status: response.status,
          statusText: response.statusText,
          body,
          authType,
        };
      }
    }

    // DELETE 请求：200/201/204 都表示删除成功
    if (config.method === 'DELETE') {
      if (response.status === 200 || response.status === 201 || response.status === 204) {
        return {
          success: true,
          status: response.status,
          statusText: response.statusText,
          body,
          authType,
        };
      }
    }

    // 如果响应不是成功的，标记为失败
    if (!response.ok) {
      return {
        success: false,
        status: response.status,
        statusText: response.statusText,
        body,
        authType,
      };
    }

    return {
      success: true,
      status: response.status,
      statusText: response.statusText,
      body,
      authType,
    };
  } catch (error) {
    clearTimeout(timeoutId);
    console.error('[WebDAV] Request error:', error);
    return {
      success: false,
      error: translateFetchError(error, config.timeout)
    };
  }
}

async function handleWebDAVRequest(config: WebDAVRequestConfig): Promise<WebDAVResponse> {
  try {
    // MKCOL 请求优化：如果目录已确认存在，跳过请求
    if (config.method === 'MKCOL') {
      if (await isDirConfirmedExists(config.url)) {
        console.log('[DirCache] 目录已确认存在，跳过 MKCOL:', config.url);
        return {
          success: true,
          status: 405,
          statusText: 'Already Exists (cached)',
          authType: config.authType === 'auto' ? 'Basic' : config.authType,
        };
      }
    }

    // 确定认证类型
    let authType = config.authType;
    if (authType === 'auto') {
      const detected = await detectAuthTypeWithAuth(
        config.url,
        config.username,
        config.password
      );
      if (!detected) {
        return { success: false, error: getTranslator()('sync.network.detectAuthFailed') };
      }
      authType = detected;
    }

    // 执行请求
    const result = await executeWebDAVRequest(config, authType);

    // MKCOL 成功时缓存目录存在状态
    if (config.method === 'MKCOL' && result.success) {
      await markDirExists(config.url);
      console.log('[DirCache] 已缓存目录存在:', config.url);
    }

    // 如果失败且是 auto 模式，尝试另一种认证类型
    if (!result.success && result.status === 401 && config.authType === 'auto') {
      const otherAuthType = authType === 'Basic' ? 'Digest' : 'Basic';
      console.log(`[WebDAV] ${authType} auth failed, trying ${otherAuthType}`);
      // 清除缓存并尝试新的认证类型
      await clearCachedAuth(config.url, config.username);
      return executeWebDAVRequest(config, otherAuthType, true);
    }

    return result;
  } catch (error) {
    return {
      success: false,
      error: translateFetchError(error, config.timeout)
    };
  }
}
