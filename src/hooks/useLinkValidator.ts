/**
 * 链接验证器专用 Hook
 * 完全独立的验证逻辑，与失效检测模块物理隔离
 */

import { useState, useCallback, useRef, useEffect, useSyncExternalStore } from 'react';
import type {
  BookmarkNode,
  LinkValidationCacheInfo,
  LinkValidatorResult,
  LinkValidatorStatus
} from '../types';
import {
  validateLink,
  shouldSkipUrl,
  checkUrlProtocol,
  getStatusDisplayInfo,
  DEFAULT_BATCH_SIZE,
  DEFAULT_TIMEOUT
} from '../utils/linkValidator';
import {
  validationCache,
  type ValidationContext,
  type ValidationSnapshot
} from '../utils/validationCache';
import { getTranslator } from '../i18n';
import { getAudioSrc } from '../utils/audioAssets';

// 验证配置
export interface ValidatorConfig {
  batchSize: number;
  batchDelay: number;
  timeout: number;
  useCache: boolean;
  audioEnabled: boolean;
  audioFile: string;
}

const DEFAULT_CONFIG: ValidatorConfig = {
  batchSize: DEFAULT_BATCH_SIZE,
  batchDelay: 500,
  timeout: DEFAULT_TIMEOUT,
  useCache: true,
  audioEnabled: true,
  audioFile: '1.mp3'
};

// 验证进度状态
export interface ValidatorProgress {
  total: number;
  processed: number;
  success: number;
  failed: number;
  skipped: number;
  isChecking: boolean;
  isPaused: boolean;
  startTime: number;
  elapsedTime: number;
  currentBatch: number;
  totalBatches: number;
  estimatedRemaining: string;
}

// 书签项（扁平化）
interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  path: string;
}

/**
 * 扁平化指定文件夹下的书签树
 * @param nodes 书签节点列表
 * @param targetFolderId 目标文件夹ID，null表示全部
 */
function flattenBookmarksFromFolder(
  nodes: BookmarkNode[],
  targetFolderId: string | null
): BookmarkItem[] {
  const results: BookmarkItem[] = [];

  // 如果指定了文件夹，先找到该文件夹
  let targetNodes: BookmarkNode[] | null = null;
  let basePath: string[] = [];

  if (targetFolderId) {
    const findFolder = (nodeList: BookmarkNode[], currentPath: string[]): { nodes: BookmarkNode[]; path: string[] } | null => {
      for (const node of nodeList) {
        if (node.id === targetFolderId) {
          return { nodes: node.children || [], path: [...currentPath, node.title] };
        }
        if (node.children) {
          const found = findFolder(node.children, [...currentPath, node.title]);
          if (found) return found;
        }
      }
      return null;
    };

    const found = findFolder(nodes, []);
    if (found) {
      targetNodes = found.nodes;
      basePath = found.path;
    }
  }

  // 使用目标节点或全部节点
  const nodesToTraverse = targetNodes || nodes;

  const traverse = (nodeList: BookmarkNode[], currentPath: string[]) => {
    for (const node of nodeList) {
      const newPath = [...currentPath, node.title];
      if (node.url) {
        results.push({
          id: node.id,
          title: node.title,
          url: node.url,
          path: newPath.join(' / ')
        });
      }
      if (node.children) {
        traverse(node.children, newPath);
      }
    }
  };

  traverse(nodesToTraverse, basePath);
  return results;
}

/**
 * 唯一的网络校验入口：validateLink 的结论映射为与书签元数据无关的快照。
 * 缓存层只接受 ValidationSnapshot，避免把 id/title/path 写进缓存。
 */
async function runNetworkValidation(url: string, timeout: number): Promise<ValidationSnapshot> {
  const validation = await validateLink(url, timeout);
  return {
    status: validation.status,
    statusCode: validation.statusCode,
    statusText: validation.statusText,
    redirectUrl: validation.redirectUrl,
    responseTime: validation.responseTime,
    errorMessage: validation.errorMessage
  };
}

/** 把校验快照 + 溯源信息组装成一条可展示的结果 */
function buildResult(
  bm: BookmarkItem,
  snapshot: ValidationSnapshot,
  cacheInfo: LinkValidationCacheInfo | null
): LinkValidatorResult {
  return {
    id: bm.id,
    title: bm.title,
    url: bm.url,
    path: bm.path,
    status: snapshot.status,
    statusCode: snapshot.statusCode,
    statusText: snapshot.statusText,
    redirectUrl: snapshot.redirectUrl,
    responseTime: snapshot.responseTime,
    errorMessage: snapshot.errorMessage,
    // 命中缓存时保留原始校验时间，避免把「读取时间」误显示成「检测时间」
    checkedAt: cacheInfo?.validatedAt ?? Date.now(),
    isCached: cacheInfo !== null,
    cache: cacheInfo ?? undefined
  };
}

/**
 * 播放完成提示音
 * @param audioFile 音频文件名
 * @param audioEnabled 是否启用音频
 */
function playCompletionSound(audioFile: string = '1.mp3', audioEnabled: boolean = true): void {
  if (!audioEnabled) return;

  try {
    // 尝试播放用户选择的音频文件
    const audio = new Audio(getAudioSrc(audioFile));
    audio.volume = 0.5;
    audio.play().catch(() => {
      // 如果音频文件播放失败，使用 Web Audio API 播放默认音效
      playDefaultSound();
    });
  } catch {
    playDefaultSound();
  }
}

/**
 * 播放默认提示音（使用 Web Audio API）
 */
function playDefaultSound(): void {
  try {
    const AudioContextClass = window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof window.AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
    oscillator.frequency.setValueAtTime(659.25, ctx.currentTime + 0.1); // E5
    oscillator.frequency.setValueAtTime(783.99, ctx.currentTime + 0.2); // G5

    gainNode.gain.setValueAtTime(0, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 0.05);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + 0.5);

    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // 忽略音频错误
  }
}

/**
 * 链接验证器 Hook
 * @param bookmarks 书签节点列表
 * @param audioSettings 音频设置
 */
export function useLinkValidator(
  bookmarks: BookmarkNode[],
  audioSettings?: { audioEnabled?: boolean; audioFile?: string }
) {
  // 结果列表
  const [results, setResults] = useState<LinkValidatorResult[]>([]);

  // 进度状态
  const [progress, setProgress] = useState<ValidatorProgress>({
    total: 0,
    processed: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    isChecking: false,
    isPaused: false,
    startTime: 0,
    elapsedTime: 0,
    currentBatch: 0,
    totalBatches: 0,
    estimatedRemaining: getTranslator()('validator.calculating')
  });

  // 配置
  const [config, setConfig] = useState<ValidatorConfig>(DEFAULT_CONFIG);

  // 当前选中的文件夹ID
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

  // Refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const pauseRef = useRef<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bookmarksRef = useRef<BookmarkItem[]>([]);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // ref 而非 state：同步防重，避免连续两次点击都通过 isChecking 检查
  const runningRef = useRef<boolean>(false);

  // 缓存统计由缓存模块推送，不再在每次渲染时同步遍历 localStorage
  const cacheStats = useSyncExternalStore(validationCache.subscribe, validationCache.getStats);

  // 清理函数
  const cleanup = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    pauseRef.current = false;
  }, []);

  // 组件卸载时清理
  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  // 更新配置
  const updateConfig = useCallback((newConfig: Partial<ValidatorConfig>) => {
    setConfig(prev => ({ ...prev, ...newConfig }));
  }, []);

  // 清空缓存：同时抹掉结果上的缓存标记，避免展示「缓存」但实际已失效
  const clearCache = useCallback(() => {
    validationCache.clear();
    setResults(prev => prev.map(r =>
      r.isCached ? { ...r, isCached: false, cache: undefined } : r
    ));
  }, []);

  // 判断是否为成功状态
  const isSuccess = useCallback((status: LinkValidatorStatus): boolean => {
    return status === 'ok' || status === 'redirect';
  }, []);

  // 判断是否为失败状态
  const isFailed = useCallback((status: LinkValidatorStatus): boolean => {
    return status === 'client_error' || status === 'server_error' || status === 'network_error' || status === 'timeout';
  }, []);

  // 更新单个结果
  const updateResult = useCallback((index: number, result: LinkValidatorResult) => {
    setResults(prev => {
      const newResults = [...prev];
      newResults[index] = result;
      return newResults;
    });
  }, []);

  // 更新进度
  const updateProgress = useCallback((type: 'success' | 'failed' | 'skipped') => {
    setProgress(prev => ({
      ...prev,
      processed: prev.processed + 1,
      success: type === 'success' ? prev.success + 1 : prev.success,
      failed: type === 'failed' ? prev.failed + 1 : prev.failed,
      skipped: type === 'skipped' ? prev.skipped + 1 : prev.skipped
    }));
  }, []);

  // 开始批量验证
  const startValidation = useCallback(async (targetFolderId: string | null = null) => {
    // 同步防重：state 版本的 isChecking 在连续点击时可能还是旧值
    if (runningRef.current) return;
    runningRef.current = true;

    // 更新选中的文件夹
    if (targetFolderId !== undefined) {
      setSelectedFolderId(targetFolderId);
    }

    // 准备书签列表（从指定文件夹或全部）
    const folderId = targetFolderId !== undefined ? targetFolderId : selectedFolderId;
    const bookmarkList = flattenBookmarksFromFolder(bookmarks, folderId);
    bookmarksRef.current = bookmarkList;

    // 计算批次
    const totalBatches = Math.ceil(bookmarkList.length / config.batchSize);

    // 初始化状态
    const startTime = Date.now();
    setProgress({
      total: bookmarkList.length,
      processed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      isChecking: true,
      isPaused: false,
      startTime,
      elapsedTime: 0,
      currentBatch: 0,
      totalBatches,
      estimatedRemaining: getTranslator()('validator.calculating')
    });

    // 初始化结果列表
    const initialResults: LinkValidatorResult[] = bookmarkList.map(bm => {
      const protocolCheck = checkUrlProtocol(bm.url);
      if (protocolCheck.type === 'valid') {
        // 浏览器内部协议直接视为有效
        return {
          id: bm.id,
          title: bm.title,
          url: bm.url,
          path: bm.path,
          status: 'ok',
          statusText: protocolCheck.reason || getTranslator()('validator.internalLink'),
          checkedAt: Date.now(),
          isCached: false
        };
      }
      if (protocolCheck.type === 'skip') {
        // 不支持的协议跳过检测
        return {
          id: bm.id,
          title: bm.title,
          url: bm.url,
          path: bm.path,
          status: 'skipped',
          statusText: protocolCheck.reason || getTranslator()('validator.unsupportedProtocolGeneric'),
          checkedAt: Date.now(),
          isCached: false
        };
      }
      // HTTP/HTTPS 等待检测
      return {
        id: bm.id,
        title: bm.title,
        url: bm.url,
        path: bm.path,
        status: 'pending',
        statusText: getTranslator()('validator.waitingDetection'),
        checkedAt: Date.now(),
        isCached: false
      };
    });
    setResults(initialResults);

    // 创建新的中止控制器；循环内只使用局部 signal，
    // 避免停止后重新扫描覆盖 ref，导致旧循环误判为「未中止」而继续发请求
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const signal = controller.signal;
    pauseRef.current = false;

    // 一次扫描共享同一份校验上下文，保证缓存键与本次校验配置严格对应
    const context: ValidationContext = { timeout: config.timeout };

    // 启动耗时计时器
    elapsedTimerRef.current = setInterval(() => {
      setProgress(prev => {
        const elapsed = Date.now() - prev.startTime;
        const avgTime = prev.processed > 0 ? elapsed / prev.processed : 0;
        const remaining = prev.total > prev.processed ? (prev.total - prev.processed) * avgTime : 0;
        return {
          ...prev,
          elapsedTime: elapsed,
          estimatedRemaining: prev.processed > 0 ? formatRemainingTime(remaining) : getTranslator()('validator.calculating')
        };
      });
    }, 1000);

    try {
      // 处理每个批次
      for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
        if (signal.aborted) break;

        // 等待暂停恢复
        while (pauseRef.current) {
          await new Promise(resolve => setTimeout(resolve, 100));
          if (signal.aborted) break;
        }

        if (signal.aborted) break;

        const startIdx = batchIndex * config.batchSize;
        const endIdx = Math.min(startIdx + config.batchSize, bookmarkList.length);
        const batch = bookmarkList.slice(startIdx, endIdx);

        setProgress(prev => ({ ...prev, currentBatch: batchIndex + 1 }));

        // 处理批次中的每个链接
        const batchPromises = batch.map(async (bm, idx) => {
          const resultIndex = startIdx + idx;

          // 用本轮初始结果判断，避免闭包里拿到上一次扫描的 results 快照
          const currentResult = initialResults[resultIndex];
          if (currentResult?.status === 'ok' || currentResult?.status === 'skipped') {
            // 浏览器内部协议或不支持的协议，已处理过，跳过缓存与网络请求
            updateProgress(currentResult.status === 'ok' ? 'success' : 'skipped');
            return;
          }

          const skipCheck = shouldSkipUrl(bm.url);
          if (skipCheck.skip) {
            const result: LinkValidatorResult = {
              id: bm.id,
              title: bm.title,
              url: bm.url,
              path: bm.path,
              status: 'skipped',
              statusText: skipCheck.reason!,
              checkedAt: Date.now(),
              isCached: false
            };

            updateResult(resultIndex, result);
            updateProgress('skipped');
            return;
          }

          // 更新为检测中状态
          setResults(prev => {
            const newResults = [...prev];
            if (newResults[resultIndex]) {
              newResults[resultIndex] = { ...newResults[resultIndex], status: 'checking', statusText: getTranslator()('validator.checking') };
            }
            return newResults;
          });

          try {
            // 读缓存 / 并发去重 / 网络校验 / 写缓存 全部由缓存层统一处理
            const resolved = await validationCache.resolve(bm.url, context, {
              enabled: config.useCache,
              signal,
              validate: url => runNetworkValidation(url, context.timeout)
            });

            // 停止扫描后到达的结果不再写入结果列表（缓存层也已跳过落盘）
            if (signal.aborted) return;

            const result = buildResult(bm, resolved.snapshot, resolved.cache);
            updateResult(resultIndex, result);
            updateProgress(isSuccess(result.status) ? 'success' : isFailed(result.status) ? 'failed' : 'skipped');
          } catch {
            if (signal.aborted) return;
            // 验证过程中出现异常
            const result: LinkValidatorResult = {
              id: bm.id,
              title: bm.title,
              url: bm.url,
              path: bm.path,
              status: 'network_error',
              statusText: getTranslator()('validator.errorStatus'),
              errorMessage: getTranslator()('validator.errorDuringCheck'),
              checkedAt: Date.now(),
              isCached: false
            };
            updateResult(resultIndex, result);
            updateProgress('failed');
          }
        });

        await Promise.all(batchPromises);

        // 批次间延迟
        if (batchIndex < totalBatches - 1) {
          await new Promise(resolve => {
            timerRef.current = setTimeout(resolve, config.batchDelay);
          });
        }
      }
    } finally {
      cleanup();
      runningRef.current = false;
      setProgress(prev => ({
        ...prev,
        isChecking: false,
        isPaused: false
      }));
      // 本批次结束统一落盘，避免页面中途关闭丢失整批缓存
      validationCache.flush();
    }

    // 播放完成提示音
    playCompletionSound(
      audioSettings?.audioFile || config.audioFile,
      audioSettings?.audioEnabled ?? config.audioEnabled
    );

  }, [
    bookmarks, config, isSuccess, isFailed, cleanup,
    selectedFolderId, audioSettings, updateResult, updateProgress
  ]);

  // 暂停验证
  const pauseValidation = useCallback(() => {
    pauseRef.current = true;
    setProgress(prev => ({ ...prev, isPaused: true }));
  }, []);

  // 恢复验证
  const resumeValidation = useCallback(() => {
    pauseRef.current = false;
    setProgress(prev => ({ ...prev, isPaused: false }));
  }, []);

  // 停止验证
  const stopValidation = useCallback(() => {
    cleanup();
    setProgress(prev => ({
      ...prev,
      isChecking: false,
      isPaused: false
    }));
  }, [cleanup]);

  // 验证单个链接
  const validateSingle = useCallback(async (
    id: string,
    url: string,
    title: string,
    path: string
  ): Promise<LinkValidatorResult> => {
    // 检查是否需要跳过
    const skipCheck = shouldSkipUrl(url);
    if (skipCheck.skip) {
      const result: LinkValidatorResult = {
        id,
        title,
        url,
        path,
        status: 'skipped',
        statusText: skipCheck.reason!,
        checkedAt: Date.now(),
        isCached: false
      };

      // 更新结果列表
      setResults(prev => {
        const index = prev.findIndex(r => r.id === id);
        if (index >= 0) {
          const newResults = [...prev];
          newResults[index] = result;
          return newResults;
        }
        return [...prev, result];
      });

      return result;
    }

    // 用户主动重新验证：强制绕过读缓存，但结果与批量扫描走同一条入口，
    // 因此失败结论也会覆盖旧的「正常」缓存（旧实现只写成功结果，会导致 404 后仍显示正常）。
    const context: ValidationContext = { timeout: config.timeout };
    const enabled = config.useCache;
    if (!enabled) validationCache.invalidate(url);

    const resolved = await validationCache.resolve(url, context, {
      force: true,
      enabled,
      validate: target => runNetworkValidation(target, context.timeout)
    });

    const result = buildResult({ id, title, url, path }, resolved.snapshot, resolved.cache);

    // 更新结果列表
    setResults(prev => {
      const index = prev.findIndex(r => r.id === id);
      if (index >= 0) {
        const newResults = [...prev];
        newResults[index] = result;
        return newResults;
      }
      return [...prev, result];
    });

    validationCache.flush();
    return result;
  }, [config.timeout, config.useCache]);

  // 批量验证选中项
  const validateSelected = useCallback(async (ids: string[]) => {
    const selectedBookmarks = results
      .filter(r => ids.includes(r.id))
      .map(r => ({ id: r.id, title: r.title, url: r.url, path: r.path }));

    for (const bm of selectedBookmarks) {
      await validateSingle(bm.id, bm.url, bm.title, bm.path);
    }
  }, [results, validateSingle]);

  // 删除结果
  const removeResults = useCallback((ids: string[]) => {
    setResults(prev => prev.filter(r => !ids.includes(r.id)));
  }, []);

  // 按状态分组
  const groupedResults = {
    ok: results.filter(r => r.status === 'ok'),
    redirect: results.filter(r => r.status === 'redirect'),
    clientError: results.filter(r => r.status === 'client_error'),
    serverError: results.filter(r => r.status === 'server_error'),
    networkError: results.filter(r => r.status === 'network_error'),
    timeout: results.filter(r => r.status === 'timeout'),
    skipped: results.filter(r => r.status === 'skipped'),
    pending: results.filter(r => r.status === 'pending'),
    checking: results.filter(r => r.status === 'checking')
  };

  // 问题链接
  const problemResults = results.filter(r =>
    r.status !== 'ok' && r.status !== 'redirect' && r.status !== 'skipped' && r.status !== 'pending' && r.status !== 'checking'
  );

  // 设置选中的文件夹
  const setTargetFolder = useCallback((folderId: string | null) => {
    setSelectedFolderId(folderId);
  }, []);

  return {
    results,
    groupedResults,
    problemResults,
    progress,
    config,
    cacheStats,
    selectedFolderId,
    startValidation,
    pauseValidation,
    resumeValidation,
    stopValidation,
    validateSingle,
    validateSelected,
    removeResults,
    updateConfig,
    clearCache,
    setTargetFolder,
    getStatusDisplayInfo
  };
}

/**
 * 格式化剩余时间
 */
function formatRemainingTime(ms: number): string {
  const t = getTranslator();
  if (ms < 60000) return t('validator.seconds', { count: Math.ceil(ms / 1000) });
  if (ms < 3600000) return t('validator.minutes', { count: Math.ceil(ms / 60000) });
  return t('validator.hours', { count: Math.ceil(ms / 3600000) });
}

export type UseLinkValidatorReturn = ReturnType<typeof useLinkValidator>;
