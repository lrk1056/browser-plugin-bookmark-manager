/**
 * 链接验证器工具模块
 * 完全独立的验证逻辑，与失效检测模块物理隔离
 *
 * CORS 处理策略：
 * 1. 使用 redirect: 'manual' 阻止自动重定向，避免跨域问题
 * 2. 对于 302 重定向，通过 Background Script 发起请求绕过 CORS
 * 3. 使用 no-cors 模式作为降级方案
 * 4. 使用 Image 对象探测作为最终兜底
 *
 * 缓存职责已迁移到 utils/validationCache.ts：本模块只负责「一次校验」的算法，
 * 不读写任何缓存。若修改状态码判定规则（如 SPECIAL_OK_CODES），
 * 请同步递增 validationCache.ts 中的 STRATEGY_VERSION，使旧缓存自动失效。
 */

import type { LinkValidatorResult, LinkValidatorStatus } from '../types';
import { getTranslator } from '../i18n';

// 请求配置常量
export const DEFAULT_BATCH_SIZE = 8;
export const DEFAULT_BATCH_DELAY_MIN = 500;
export const DEFAULT_BATCH_DELAY_MAX = 2000;
export const DEFAULT_TIMEOUT = 8000;

// 特殊状态码（判定为正常）
// 401: Unauthorized - 需要认证但链接有效
// 403: Forbidden - 禁止访问但链接有效
// 405: Method Not Allowed - HEAD方法不被允许但链接可能有效
// 406: Not Acceptable - 内容协商问题
// 407: Proxy Authentication Required - 代理认证需要
// 408: Request Timeout - 请求超时（服务器端）
// 412: Precondition Failed - 前置条件失败，不代表链接失效
// 418: I'm a teapot - Easter egg，视为有效
// 429: Too Many Requests - 限流，不代表链接失效
const SPECIAL_OK_CODES = [401, 403, 405, 406, 407, 408, 412, 418, 429];

/**
 * 检查URL协议类型
 * 返回结果包含处理方式：'valid'表示直接视为有效，'skip'表示跳过检测，'check'表示需要发起网络请求检测
 */
export function checkUrlProtocol(url: string): { type: 'valid' | 'skip' | 'check'; reason?: string; protocol?: string } {
  const t = getTranslator();
  try {
    const urlObj = new URL(url);
    const protocol = urlObj.protocol.toLowerCase();

    // 浏览器内部协议 - 直接视为有效
    const validProtocols = [
      'chrome:',
      'chrome-extension:',
      'edge:',
      'brave:',
      'about:',
      'file:',
      'data:',
      'javascript:'
    ];

    if (validProtocols.includes(protocol)) {
      const protocolNames: Record<string, string> = {
        'chrome:': 'validator.protocol.chromePages',
        'chrome-extension:': 'validator.protocol.extPages',
        'edge:': 'validator.protocol.edgePages',
        'brave:': 'validator.protocol.bravePages',
        'about:': 'validator.protocol.aboutPages',
        'file:': 'validator.protocol.localFile',
        'data:': 'validator.protocol.dataUri',
        'javascript:': 'validator.protocol.jsScript'
      };
      return {
        type: 'valid',
        reason: t(protocolNames[protocol] || 'validator.protocol.browserProtocol'),
        protocol
      };
    }

    // HTTP/HTTPS 协议 - 需要检测
    if (protocol === 'http:' || protocol === 'https:') {
      return { type: 'check', protocol };
    }

    // 其他未知协议 - 跳过
    return {
      type: 'skip',
      reason: t('validator.unsupportedProtocol', { protocol }),
      protocol
    };
  } catch {
    const t = getTranslator();
    return { type: 'skip', reason: t('validator.invalidUrl') };
  }
}

/**
 * 检查URL是否需要跳过（兼容性函数，保留供旧代码使用）
 */
export function shouldSkipUrl(url: string): { skip: boolean; reason?: string } {
  const result = checkUrlProtocol(url);
  return {
    skip: result.type === 'skip',
    reason: result.reason
  };
}

/**
 * 状态码分类
 */
export function classifyStatusCode(statusCode: number): LinkValidatorStatus {
  // 2xx: 正常
  if (statusCode >= 200 && statusCode < 300) {
    return 'ok';
  }

  // 3xx: 重定向
  if (statusCode >= 300 && statusCode < 400) {
    return 'redirect';
  }

  // 4xx: 客户端错误（但特殊状态码判定为正常）
  if (statusCode >= 400 && statusCode < 500) {
    if (SPECIAL_OK_CODES.includes(statusCode)) {
      return 'ok';
    }
    return 'client_error';
  }

  // 5xx: 服务端错误
  if (statusCode >= 500 && statusCode < 600) {
    return 'server_error';
  }

  return 'network_error';
}

/**
 * 是否需要二次验证（HEAD返回4xx时需要GET验证）
 */
export function needsRetryVerification(statusCode: number): boolean {
  return statusCode >= 400 && statusCode < 500;
}

/**
 * 获取状态显示信息
 */
export function getStatusDisplayInfo(status: LinkValidatorStatus): {
  labelKey: string;
  color: string;
  bgColor: string;
  borderColor: string;
  emoji: string;
  descriptionKey: string;
} {
  const infoMap: Record<LinkValidatorStatus, ReturnType<typeof getStatusDisplayInfo>> = {
    ok: {
      labelKey: 'validator.status.ok',
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50',
      borderColor: 'border-emerald-200',
      emoji: '✅',
      descriptionKey: 'validator.statusDesc.ok'
    },
    redirect: {
      labelKey: 'validator.status.redirect',
      color: 'text-amber-600',
      bgColor: 'bg-amber-50',
      borderColor: 'border-amber-200',
      emoji: '🔄',
      descriptionKey: 'validator.statusDesc.redirect'
    },
    client_error: {
      labelKey: 'validator.status.clientError',
      color: 'text-rose-600',
      bgColor: 'bg-rose-50',
      borderColor: 'border-rose-200',
      emoji: '❌',
      descriptionKey: 'validator.statusDesc.clientError'
    },
    server_error: {
      labelKey: 'validator.status.serverError',
      color: 'text-orange-600',
      bgColor: 'bg-orange-50',
      borderColor: 'border-orange-200',
      emoji: '⚠️',
      descriptionKey: 'validator.statusDesc.serverError'
    },
    network_error: {
      labelKey: 'validator.status.networkError',
      color: 'text-slate-600',
      bgColor: 'bg-slate-50',
      borderColor: 'border-slate-200',
      emoji: '🚫',
      descriptionKey: 'validator.statusDesc.networkError'
    },
    timeout: {
      labelKey: 'validator.status.timeout',
      color: 'text-gray-600',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      emoji: '⏱️',
      descriptionKey: 'validator.statusDesc.timeout'
    },
    skipped: {
      labelKey: 'validator.status.skipped',
      color: 'text-gray-400',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      emoji: '➖',
      descriptionKey: 'validator.statusDesc.skipped'
    },
    checking: {
      labelKey: 'validator.status.checking',
      color: 'text-blue-600',
      bgColor: 'bg-blue-50',
      borderColor: 'border-blue-200',
      emoji: '🔍',
      descriptionKey: 'validator.statusDesc.checking'
    },
    pending: {
      labelKey: 'validator.status.pending',
      color: 'text-gray-400',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      emoji: '⏳',
      descriptionKey: 'validator.statusDesc.pending'
    }
  };

  return infoMap[status] || infoMap.network_error;
}

/**
 * 判断错误是否由CORS/重定向跨域引起
 */
function isCorsOrRedirectError(error: Error): boolean {
  const msg = error.message.toLowerCase();
  return (
    msg.includes('cors') ||
    msg.includes('access-control') ||
    msg.includes('cross-origin') ||
    (msg.includes('redirect') && !msg.includes('302')) || // 排除302状态码的错误信息
    msg.includes('opaque') ||
    (error.name === 'TypeError' && msg.includes('failed to fetch'))
  );
}

/**
 * 使用 Chrome Extension Background Script 发起请求
 * 这可以绕过内容脚本的 CORS 限制
 */
async function fetchViaBackground(
  url: string,
  method: 'HEAD' | 'GET',
  timeout: number
): Promise<{
  success: boolean;
  status?: number;
  statusText?: string;
  headers?: Record<string, string>;
  error?: string;
  responseTime: number;
}> {
  const startTime = performance.now();

  try {
    // 发送消息给 background script
    const response = await chrome.runtime.sendMessage({
      type: 'VALIDATE_LINK',
      url,
      method,
      timeout
    });

    const responseTime = Math.round(performance.now() - startTime);

    if (response && response.success) {
      return {
        success: true,
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        responseTime
      };
    } else {
      return {
        success: false,
        error: response?.error || 'Background request failed',
        responseTime
      };
    }
  } catch (error) {
    const responseTime = Math.round(performance.now() - startTime);
    return {
      success: false,
      error: (error as Error).message,
      responseTime
    };
  }
}

/**
 * 使用 Image 对象检测链接（绕过 CORS 的方案）
 * 适用于某些特定场景，如图片资源
 */
async function checkViaImage(url: string, timeout: number): Promise<{
  success: boolean;
  status?: number;
  responseTime: number;
}> {
  const startTime = performance.now();

  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => {
      img.src = '';
      resolve({ success: false, responseTime: timeout });
    }, timeout);

    img.onload = () => {
      clearTimeout(timer);
      resolve({
        success: true,
        status: 200,
        responseTime: Math.round(performance.now() - startTime)
      });
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve({
        success: false,
        responseTime: Math.round(performance.now() - startTime)
      });
    };

    // 添加随机查询参数避免缓存
    const cacheBuster = `?_cb=${Date.now()}`;
    img.src = url + cacheBuster;
  });
}

/**
 * 获取浏览器 User-Agent
 */
function getUserAgent(): string {
  return navigator.userAgent ||
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
}

/**
 * 通用请求配置 - 模式1: 标准模式（阻止自动重定向）
 * 模拟真实浏览器请求头
 */
const getStandardConfig = (signal: AbortSignal, method: 'HEAD' | 'GET'): RequestInit => ({
  method,
  signal,
  credentials: 'omit',
  mode: 'cors',
  cache: 'no-cache',
  redirect: 'manual', // 关键：阻止自动重定向，手动处理 302
  referrerPolicy: 'no-referrer',
  headers: {
    'User-Agent': getUserAgent(),
    'Accept': method === 'HEAD'
      ? '*/*'
      : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
    'Accept-Encoding': 'gzip, deflate, br',
    'Cache-Control': 'max-age=0',
    'Connection': 'keep-alive',
    'DNT': '1',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"macOS"',
    'Pragma': 'no-cache'
  }
});

/**
 * 降级请求配置 - 模式2: no-cors 模式
 * 用于当标准模式遇到 CORS 错误时
 */
const getNoCorsConfig = (signal: AbortSignal, method: 'HEAD' | 'GET'): RequestInit => ({
  method,
  signal,
  credentials: 'omit',
  mode: 'no-cors',
  cache: 'no-cache',
  redirect: 'follow',
  referrerPolicy: 'no-referrer',
  headers: {
    'User-Agent': getUserAgent(),
    'Accept': '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache'
  }
});

/**
 * 执行HTTP请求 - 多策略降级方案
 *
 * 策略顺序：
 * 1. 标准 fetch + manual redirect
 * 2. Background Script 代理
 * 3. no-cors 模式
 * 4. Image 对象检测（仅 GET）
 */
async function doRequestWithFallback(
  url: string,
  method: 'HEAD' | 'GET',
  timeout: number
): Promise<{
  success: boolean;
  response?: Response;
  statusCode?: number;
  statusText?: string;
  headers?: Headers;
  error?: Error;
  responseTime: number;
  usedFallback?: boolean;
}> {
  const t = getTranslator();
  const startTime = performance.now();

  // 策略1: 标准 fetch + manual redirect
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(url, getStandardConfig(controller.signal, method));

    clearTimeout(timeoutId);
    const responseTime = Math.round(performance.now() - startTime);

    // 处理 opaqueredirect 类型（manual redirect 模式下的重定向响应）
    if (response.type === 'opaqueredirect') {
      // opaqueredirect 状态码为 0，但实际是重定向
      // 尝试从 background script 获取真实状态码
      return {
        success: true,
        response,
        statusCode: 302, // 推测为 302
        statusText: 'Found (opaqueredirect)',
        headers: response.headers,
        responseTime,
        usedFallback: false
      };
    }

    return {
      success: true,
      response,
      statusCode: response.status,
      statusText: response.statusText,
      headers: response.headers,
      responseTime,
      usedFallback: false
    };
  } catch (error) {
    // 如果是 CORS 或重定向相关错误，尝试降级方案
    if (!isCorsOrRedirectError(error as Error)) {
      const responseTime = Math.round(performance.now() - startTime);
      return {
        success: false,
        error: error as Error,
        responseTime,
        usedFallback: false
      };
    }
  }

  // 策略2: 使用 Background Script 代理请求（绕过 CORS）
  try {
    const bgResult = await fetchViaBackground(url, method, timeout);

    if (bgResult.success) {
      return {
        success: true,
        statusCode: bgResult.status,
        statusText: bgResult.statusText,
        // 构造一个模拟的 Headers 对象
        headers: new Headers(bgResult.headers),
        responseTime: bgResult.responseTime,
        usedFallback: true
      };
    }
  } catch {
    // Background 方案失败，继续降级
  }

  // 策略3: no-cors 模式（无法读取状态码，只能检测是否请求成功）
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(url, getNoCorsConfig(controller.signal, method));

    clearTimeout(timeoutId);
    const responseTime = Math.round(performance.now() - startTime);

    // no-cors 模式下状态码为 0，需要额外处理
    // 如果请求没有抛错，通常认为链接是可访问的
    if (response.type === 'opaque' || response.type === 'opaqueredirect') {
      return {
        success: true,
        statusCode: 200, // 推测为可访问
        statusText: 'OK (opaque)',
        responseTime,
        usedFallback: true
      };
    }

    return {
      success: true,
      response,
      statusCode: response.status,
      statusText: response.statusText,
      headers: response.headers,
      responseTime,
      usedFallback: true
    };
  } catch {
    // no-cors 也失败
  }

  // 策略4: Image 对象检测（仅用于 GET 请求）
  if (method === 'GET') {
    try {
      const imgResult = await checkViaImage(url, timeout);
      if (imgResult.success) {
        return {
          success: true,
          statusCode: 200,
          statusText: 'OK (image)',
          responseTime: imgResult.responseTime,
          usedFallback: true
        };
      }
    } catch {
      // Image 检测失败
    }
  }

  // 所有策略都失败
  const responseTime = Math.round(performance.now() - startTime);
  return {
    success: false,
    error: new Error(t('validator.detail.allStrategiesFailed')),
    responseTime,
    usedFallback: false
  };
}

/**
 * 解析错误信息
 */
function parseError(error: Error): { status: LinkValidatorStatus; message: string } {
  const t = getTranslator();
  const msg = error.message.toLowerCase();

  if (error.name === 'AbortError') {
    return { status: 'timeout', message: t('validator.detail.timeout') };
  }

  if (isCorsOrRedirectError(error)) {
    return { status: 'network_error', message: t('validator.detail.cors') };
  }

  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return { status: 'network_error', message: t('validator.detail.networkError') };
  }

  if (msg.includes('dns') || msg.includes('name not resolved')) {
    return { status: 'network_error', message: t('validator.detail.dnsError') };
  }

  if (msg.includes('reset') || msg.includes('connection')) {
    return { status: 'network_error', message: t('validator.detail.connReset') };
  }

  return { status: 'network_error', message: error.message };
}

/**
 * 验证单个链接
 *
 * CORS 处理策略：
 * 1. 首先使用 redirect: 'manual' 阻止自动重定向
 * 2. 遇到 302 等重定向时，提取 Location 头但不跟随
 * 3. 遇到 CORS 错误时，降级使用 Background Script 或 no-cors 模式
 * 4. HEAD 返回 4xx 时使用 GET 二次验证
 * 5. HEAD 触发超时时使用 GET 重试一次
 */
export async function validateLink(
  url: string,
  timeout: number = DEFAULT_TIMEOUT
): Promise<Omit<LinkValidatorResult, 'id' | 'title' | 'path' | 'checkedAt'>> {
  // 第一步：HEAD请求（带降级策略）
  const t = getTranslator();
  const headResult = await doRequestWithFallback(url, 'HEAD', timeout);

  // HEAD请求失败时，检查是否为超时错误，如果是则使用GET重试
  if (!headResult.success) {
    const errorInfo = parseError(headResult.error!);

    // 如果是超时错误，立即使用GET重试一次
    if (errorInfo.status === 'timeout') {
      const getResult = await doRequestWithFallback(url, 'GET', timeout);

      if (!getResult.success) {
        // GET重试也失败，返回超时错误
        return {
          url,
          status: 'timeout',
          statusText: t('validator.detail.timeout'),
          errorMessage: t('validator.detail.headTimeoutGetFailed'),
          responseTime: getResult.responseTime
        };
      }

      // GET重试成功，处理结果
      const getStatus = getResult.statusCode!;

      if (getStatus >= 200 && getStatus < 300) {
        return {
          url,
          status: 'ok',
          statusCode: getStatus,
          statusText: getResult.statusText!,
          responseTime: getResult.responseTime,
          errorMessage: t('validator.detail.headTimeoutGetOk')
        };
      }

      if (getStatus >= 300 && getStatus < 400) {
        let location: string | null = null;
        if (getResult.headers) {
          location = getResult.headers.get('location');
        }
        return {
          url,
          status: 'redirect',
          statusCode: getStatus,
          statusText: getResult.statusText!,
          redirectUrl: location || undefined,
          responseTime: getResult.responseTime,
          errorMessage: t('validator.detail.headTimeoutGetOk')
        };
      }

      // GET返回4xx/5xx
      return {
        url,
        status: classifyStatusCode(getStatus),
        statusCode: getStatus,
        statusText: getResult.statusText!,
        responseTime: getResult.responseTime,
        errorMessage: t('validator.detail.headTimeoutGetOk')
      };
    }

    // 非超时错误，直接返回错误信息
    return {
      url,
      status: errorInfo.status,
      statusText: errorInfo.message,
      errorMessage: headResult.usedFallback ? t('validator.detail.degradeFailed') : errorInfo.message,
      responseTime: headResult.responseTime
    };
  }

  // 使用 HEAD 结果
  const headStatus = headResult.statusCode!;
  const headStatusText = headResult.statusText!;

  // HEAD返回2xx：直接判定为正常
  if (headStatus >= 200 && headStatus < 300) {
    return {
      url,
      status: 'ok',
      statusCode: headStatus,
      statusText: headStatusText,
      responseTime: headResult.responseTime
    };
  }

  // HEAD返回3xx：判定为重定向
  // 关键：manual redirect 模式下可以获取 Location 头
  if (headStatus >= 300 && headStatus < 400) {
    let location: string | null = null;

    // 尝试获取 Location 头
    if (headResult.headers) {
      location = headResult.headers.get('location');
    }

    // 如果没有 Location 头，尝试从 URL 推断
    if (!location && headStatus === 302) {
      // 对于 302，我们无法获取 Location 头（CORS限制）
      // 标记为重定向但无法获取目标 URL
      return {
        url,
        status: 'redirect',
        statusCode: headStatus,
        statusText: t('validator.detail.redirectCors'),
        redirectUrl: undefined,
        responseTime: headResult.responseTime,
        errorMessage: headResult.usedFallback ? t('validator.detail.degradeUsed') : undefined
      };
    }

    return {
      url,
      status: 'redirect',
      statusCode: headStatus,
      statusText: headStatusText,
      redirectUrl: location || undefined,
      responseTime: headResult.responseTime,
      errorMessage: headResult.usedFallback ? t('validator.detail.degradeUsed') : undefined
    };
  }

  // HEAD返回4xx：进行二次验证（GET请求）
  if (needsRetryVerification(headStatus)) {
    const getResult = await doRequestWithFallback(url, 'GET', timeout);

    if (!getResult.success) {
      // GET请求也失败，使用原始HEAD结果
      return {
        url,
        status: classifyStatusCode(headStatus),
        statusCode: headStatus,
        statusText: headStatusText,
        errorMessage: t('validator.detail.recheckFailed'),
        responseTime: headResult.responseTime
      };
    }

    const getStatus = getResult.statusCode!;

    // 处理GET结果
    if (getStatus >= 200 && getStatus < 300) {
      return {
        url,
        status: 'ok',
        statusCode: getStatus,
        statusText: getResult.statusText!,
        responseTime: getResult.responseTime
      };
    }

    if (getStatus >= 300 && getStatus < 400) {
      let location: string | null = null;
      if (getResult.headers) {
        location = getResult.headers.get('location');
      }
      return {
        url,
        status: 'redirect',
        statusCode: getStatus,
        statusText: getResult.statusText!,
        redirectUrl: location || undefined,
        responseTime: getResult.responseTime
      };
    }

    // GET返回4xx/5xx
    return {
      url,
      status: classifyStatusCode(getStatus),
      statusCode: getStatus,
      statusText: getResult.statusText!,
      responseTime: getResult.responseTime
    };
  }

  // HEAD返回5xx：进行GET重试
  const getResult = await doRequestWithFallback(url, 'GET', timeout);

  if (!getResult.success) {
    // GET重试也失败，使用原始HEAD结果
    return {
      url,
      status: classifyStatusCode(headStatus),
      statusCode: headStatus,
      statusText: headStatusText,
      errorMessage: t('validator.detail.head5xxGetFailed'),
      responseTime: headResult.responseTime
    };
  }

  const getStatus = getResult.statusCode!;

  // 处理GET结果
  if (getStatus >= 200 && getStatus < 300) {
    return {
      url,
      status: 'ok',
      statusCode: getStatus,
      statusText: getResult.statusText!,
      responseTime: getResult.responseTime,
      errorMessage: t('validator.detail.head5xxGetOk')
    };
  }

  if (getStatus >= 300 && getStatus < 400) {
    let location: string | null = null;
    if (getResult.headers) {
      location = getResult.headers.get('location');
    }
    return {
      url,
      status: 'redirect',
      statusCode: getStatus,
      statusText: getResult.statusText!,
      redirectUrl: location || undefined,
      responseTime: getResult.responseTime,
      errorMessage: t('validator.detail.head5xxGetOk')
    };
  }

  // GET返回4xx/5xx
  return {
    url,
    status: classifyStatusCode(getStatus),
    statusCode: getStatus,
    statusText: getResult.statusText!,
    responseTime: getResult.responseTime,
    errorMessage: t('validator.detail.head5xxGetOk')
  };
}

/**
 * 生成随机延迟
 */
export function getRandomDelay(min: number = DEFAULT_BATCH_DELAY_MIN, max: number = DEFAULT_BATCH_DELAY_MAX): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * 格式化时间
 */
export function formatTime(ms: number): string {
  const t = getTranslator();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return t('validator.durationMS', { m: mins, s: secs });
}

/**
 * 格式化日期时间
 */
export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * 截断URL显示
 */
export function truncateUrl(url: string, maxLength: number = 50): string {
  if (url.length <= maxLength) return url;
  return url.slice(0, maxLength - 3) + '...';
}

/**
 * 计算预计剩余时间
 */
export function estimateRemainingTime(
  processed: number,
  total: number,
  elapsedTime: number
): string {
  const t = getTranslator();
  if (processed === 0 || total === 0) return t('validator.calculating');
  const avgTimePerItem = elapsedTime / processed;
  const remaining = (total - processed) * avgTimePerItem;
  return formatTime(remaining);
}
