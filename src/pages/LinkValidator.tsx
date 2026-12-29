/**
 * 链接验证器页面组件
 * 完全独立的验证页面，与失效检测模块物理隔离
 *
 * 设计优化：
 * - 现代化的仪表盘设计
 * - 玻璃态效果的统计卡片
 * - 流畅的动画过渡
 * - 精致的交互反馈
 */

import { useState, useMemo, useCallback, useRef } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Trash2,
  ExternalLink,
  CheckSquare,
  Square as SquareIcon,
  Filter,
  Search,
  X,
  ChevronDown,
  ChevronUp,
  Settings,
  Database,
  ShieldCheck,
  AlertTriangle,
  Globe,
  Clock,
  Zap,
  ArrowUpRight,
  Layers,
  Eye
} from 'lucide-react';
import { ConfirmDeleteDialog, ActionErrorToast } from '../components/ConfirmDeleteDialog';
import type { LinkValidatorResult, LinkValidatorStatus } from '../types';
import {
  getStatusDisplayInfo,
  truncateUrl,
  formatTime,
  formatDateTime
} from '../utils/linkValidator';
import { CACHE_TTL, formatCacheDuration } from '../utils/validationCache';
import { useLinkValidator } from '../hooks/useLinkValidator';
import { useI18n } from '../hooks/useI18n';
import { getTranslator } from '../i18n';
import { usePreferences } from '../hooks/usePreferences';
import { ValidationStrategyHint } from '../components/ValidationStrategyHint';
import { FolderSelector } from '../components/FolderSelector';
import { CacheInspector } from '../components/CacheInspector';
import type { BookmarkNode } from '../types';

// 过滤类型
 type FilterType = 'all' | LinkValidatorStatus;

// 排序字段
 type SortField = 'title' | 'url' | 'status' | 'responseTime' | 'checkedAt';
 type SortOrder = 'asc' | 'desc';

interface LinkValidatorPageProps {
  bookmarks: BookmarkNode[];
  onDelete: (id: string) => Promise<void>;
  onDeleteMany: (ids: string[]) => Promise<void>;
}

/** 直接读取缓存模块的 TTL 表，保证界面说明与实现不会各说一套 */
function ttlLabel(status: LinkValidatorStatus): string {
  const ttl = CACHE_TTL[status];
  return ttl === undefined ? getTranslator()('validator.noCache') : formatCacheDuration(ttl);
}

// 状态配置 - 用于统计卡片
const STATUS_CONFIG: Record<string, {
  key: string;
  labelKey: string;
  descriptionKey: string;
  icon: typeof ShieldCheck;
  color: string;
  bgGradient: string;
  borderColor: string;
}> = {
  ok: {
    key: 'ok',
    labelKey: 'validator.status.ok',
    descriptionKey: 'validator.statusDesc.ok',
    icon: ShieldCheck,
    color: 'text-emerald-600',
    bgGradient: 'from-emerald-50 to-emerald-100/50',
    borderColor: 'border-emerald-200'
  },
  redirect: {
    key: 'redirect',
    labelKey: 'validator.status.redirect',
    descriptionKey: 'validator.statusDesc.redirect',
    icon: ArrowUpRight,
    color: 'text-amber-600',
    bgGradient: 'from-amber-50 to-amber-100/50',
    borderColor: 'border-amber-200'
  },
  clientError: {
    key: 'client_error',
    labelKey: 'validator.status.clientError',
    descriptionKey: 'validator.statusDesc.clientError',
    icon: AlertTriangle,
    color: 'text-rose-600',
    bgGradient: 'from-rose-50 to-rose-100/50',
    borderColor: 'border-rose-200'
  },
  serverError: {
    key: 'server_error',
    labelKey: 'validator.status.serverError',
    descriptionKey: 'validator.statusDesc.serverError',
    icon: AlertTriangle,
    color: 'text-orange-600',
    bgGradient: 'from-orange-50 to-orange-100/50',
    borderColor: 'border-orange-200'
  },
  networkError: {
    key: 'network_error',
    labelKey: 'validator.status.networkError',
    descriptionKey: 'validator.statusDesc.networkError',
    icon: Globe,
    color: 'text-slate-600',
    bgGradient: 'from-slate-50 to-slate-100/50',
    borderColor: 'border-slate-200'
  },
  timeout: {
    key: 'timeout',
    labelKey: 'validator.status.timeout',
    descriptionKey: 'validator.statusDesc.timeout',
    icon: Clock,
    color: 'text-gray-600',
    bgGradient: 'from-gray-50 to-gray-100/50',
    borderColor: 'border-gray-200'
  },
  skipped: {
    key: 'skipped',
    labelKey: 'validator.filter.skipped',
    descriptionKey: 'validator.statusDesc.skipped',
    icon: Layers,
    color: 'text-gray-400',
    bgGradient: 'from-gray-50 to-gray-100/50',
    borderColor: 'border-gray-200'
  }
};

export function LinkValidatorPage({ bookmarks, onDelete, onDeleteMany }: LinkValidatorPageProps) {
  // 获取偏好设置
  const { settings } = usePreferences();

  // 使用链接验证器Hook
  const {
    results,
    groupedResults,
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
    setTargetFolder
  } = useLinkValidator(bookmarks, {
    audioEnabled: settings.audioEnabled,
    audioFile: settings.audioFile
  });

  // i18n 翻译 hook
  const { t } = useI18n();

  // 本地状态
  const [filter, setFilter] = useState<FilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sortField, setSortField] = useState<SortField>('checkedAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [showSettings, setShowSettings] = useState(false);
  // 验证结果与缓存明细共用同一个 Hook 实例，切换视图不会丢失扫描进度/结果
  const [view, setView] = useState<'results' | 'cache'>('results');
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [batchValidatingIds, setBatchValidatingIds] = useState<Set<string>>(new Set()); // 批量验证中的ID
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // 虚拟滚动相关
  const listRef = useRef<HTMLDivElement>(null);
  const ITEM_HEIGHT = 80; // 每项高度
  const VISIBLE_COUNT = 20; // 可见项数
  const [scrollTop, setScrollTop] = useState(0);

  // 过滤和排序后的结果
  const filteredResults = useMemo(() => {
    let filtered = results;

    // 状态过滤
    if (filter !== 'all') {
      filtered = filtered.filter(r => r.status === filter);
    }

    // 搜索过滤
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(r =>
        r.title.toLowerCase().includes(query) ||
        r.url.toLowerCase().includes(query)
      );
    }

    // 排序
    filtered = [...filtered].sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case 'title':
          comparison = a.title.localeCompare(b.title);
          break;
        case 'url':
          comparison = a.url.localeCompare(b.url);
          break;
        case 'status':
          comparison = a.status.localeCompare(b.status);
          break;
        case 'responseTime':
          comparison = (a.responseTime || 0) - (b.responseTime || 0);
          break;
        case 'checkedAt':
          comparison = a.checkedAt - b.checkedAt;
          break;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return filtered;
  }, [results, filter, searchQuery, sortField, sortOrder]);

  // 虚拟滚动计算
  const virtualItems = useMemo(() => {
    const startIndex = Math.floor(scrollTop / ITEM_HEIGHT);
    const endIndex = Math.min(startIndex + VISIBLE_COUNT, filteredResults.length);
    return {
      startIndex,
      endIndex,
      paddingTop: startIndex * ITEM_HEIGHT,
      paddingBottom: Math.max(0, (filteredResults.length - endIndex) * ITEM_HEIGHT)
    };
  }, [scrollTop, filteredResults.length]);

  // 处理滚动
  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  }, []);

  // 选择/取消选择
  const toggleSelection = useCallback((id: string) => {
    setSelectedIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  }, []);

  // 全选/取消全选
  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === filteredResults.length && filteredResults.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredResults.map(r => r.id)));
    }
  }, [filteredResults, selectedIds.size]);

  // {t('validator.batchDelete')}：打开统一确认弹窗
  const handleBatchDelete = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || isDeleting) return;
    setPendingDeleteIds(ids);
  }, [selectedIds, isDeleting]);

  // 批量{t('validator.revalidate')}
  const handleBatchRevalidate = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    // 设置批量验证状态
    setBatchValidatingIds(new Set(ids));

    try {
      await validateSelected(ids);
    } finally {
      setBatchValidatingIds(new Set());
      setSelectedIds(new Set());
    }
  }, [selectedIds, validateSelected]);

  // {t('validator.batchVisit')}
  const handleBatchVisit = useCallback(() => {
    const ids = Array.from(selectedIds);
    ids.forEach(id => {
      const result = results.find(r => r.id === id);
      if (result) {
        chrome.tabs.create({ url: result.url, active: false });
      }
    });
  }, [selectedIds, results]);

  // 单点验证
  const handleSingleValidate = useCallback(async (result: LinkValidatorResult) => {
    setValidatingId(result.id);
    await validateSingle(result.id, result.url, result.title, result.path);
    setValidatingId(null);
  }, [validateSingle]);

  // 打开链接
  const handleOpenLink = useCallback((url: string) => {
    chrome.tabs.create({ url });
  }, []);

  // 删除单个书签：打开统一确认弹窗
  const handleDelete = useCallback((id: string) => {
    if (isDeleting) return;
    setPendingDeleteIds([id]);
  }, [isDeleting]);

  // 确认删除：经统一数据层更新内存书签树后，仅移除本地结果项；
  // 失败时保留结果项与勾选状态并提示，不刷新、不重载数据
  const confirmDelete = useCallback(async () => {
    const ids = pendingDeleteIds;
    if (!ids || ids.length === 0) return;
    setPendingDeleteIds(null);
    setIsDeleting(true);
    try {
      if (ids.length === 1) {
        await onDelete(ids[0]);
      } else {
        await onDeleteMany(ids);
      }
      removeResults(ids);
      setSelectedIds(new Set());
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('validator.deleteFailedKept'));
    } finally {
      setIsDeleting(false);
    }
  }, [pendingDeleteIds, onDelete, onDeleteMany, removeResults, t]);

  // 处理开始验证按钮点击
  const handleStartValidation = useCallback(() => {
    startValidation(selectedFolderId);
  }, [startValidation, selectedFolderId]);

  const openCacheView = useCallback(() => setView('cache'), []);
  const backToResults = useCallback(() => setView('results'), []);

  const progressPercent = progress.total > 0
    ? Math.round((progress.processed / progress.total) * 100)
    : 0;

  // 计算成功率（未使用的计算，供将来使用）
  // const successRate = progress.processed > 0
  //   ? Math.round(((groupedResults.ok.length + groupedResults.redirect.length) / progress.processed) * 100)
  //   : 0;

  // 缓存明细视图：Hook 仍在挂载状态，扫描会继续，返回后结果/进度完整保留
  if (view === 'cache') {
    return (
      <div className="flex flex-col h-full bg-gradient-to-br from-gray-50 to-gray-100 p-6 gap-4">
        <CacheInspector
          onBack={backToResults}
          onClearAll={clearCache}
          isChecking={progress.isChecking}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gradient-to-br from-gray-50 to-gray-100 p-6 gap-4">
      {/* 顶部控制区 - 白色圆角卡片 */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm flex-shrink-0">
        {/* 标题和控制按钮 */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/25">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 dark:from-gray-100 dark:to-gray-400 bg-clip-text text-transparent">
                {t('validator.title')}
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-2">
                {t('validator.description')}
                {cacheStats.count > 0 && (
                  <span className="group relative">
                    <button
                      onClick={openCacheView}
                      className={`px-2 py-0.5 rounded-full text-xs font-medium cursor-pointer hover:ring-2 hover:ring-blue-300 transition-all ${
                        cacheStats.degraded ? 'bg-amber-100 text-amber-600' : 'bg-blue-100 text-blue-600'
                      }`}
                      title={t('validator.cacheBadgeCount', { count: cacheStats.count })}
                    >
                      {t('validator.cacheBadgeCount', { count: cacheStats.count })}
                    </button>
                    <span className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 px-3 py-2 bg-gray-800 text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50 leading-relaxed">
                      {t('validator.cacheTooltipLine1')}
                      <br />
                      {t('validator.cacheTooltipLine2', { ok: ttlLabel('ok'), redirect: ttlLabel('redirect'), clientError: ttlLabel('client_error') })}
                      <br />
                      {t('validator.cacheTooltipLine3', { server: ttlLabel('server_error'), timeout: ttlLabel('timeout') })}
                      <br />
                      {t('validator.cacheTooltipSize', { size: Math.round(cacheStats.size / 1024) })}
                      {cacheStats.expired > 0 && t('validator.expiredToClean', { count: cacheStats.expired })}
                      <br />
                      {t('validator.cacheTooltipHint')}
                      {cacheStats.degraded && (
                        <>
                          <br />
                          <span className="text-amber-300">{t('validator.storageUnavailable')}</span>
                        </>
                      )}
                    </span>
                  </span>
                )}
                {cacheStats.degraded && cacheStats.count === 0 && (
                  <button
                    onClick={openCacheView}
                    className="px-2 py-0.5 bg-amber-100 text-amber-600 rounded-full text-xs hover:ring-2 hover:ring-amber-300 transition-all"
                    title={cacheStats.lastError}
                  >
                    {t('validator.cacheSessionOnly')}
                  </button>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 设置按钮 */}
            <button
              onClick={() => setShowSettings(!showSettings)}
              className={`p-2.5 rounded-xl transition-all duration-200 ${
                showSettings
                  ? 'bg-blue-100 text-blue-600 shadow-inner'
                  : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
              }`}
              title={t('common.settings')}
            >
              <Settings size={20} />
            </button>

            {/* 查看缓存明细入口：即使缓存为空也可进入，展示明确的空状态 */}
            <button
              onClick={openCacheView}
              className="px-3 py-2.5 text-sm font-medium text-blue-600 hover:bg-blue-50 rounded-xl transition-all duration-200 flex items-center gap-1.5"
              title={t('validator.cacheBadgeCount', { count: cacheStats.count })}
            >
              <Eye size={16} />
              <span className="hidden sm:inline">{t('validator.viewCache')}</span>
              {cacheStats.count > 0 && (
                <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[10px] font-semibold">
                  {cacheStats.count}
                </span>
              )}
            </button>

            {/* 清除缓存按钮 */}
            <button
              onClick={clearCache}
              disabled={cacheStats.count === 0}
              className="px-3 py-2.5 text-sm font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
              title={t('validator.clearCache')}
            >
              <Database size={16} />
              <span className="hidden sm:inline">{t('validator.clearCache')}</span>
            </button>

            {/* 控制按钮组 */}
            {!progress.isChecking ? (
              <button
                onClick={handleStartValidation}
                disabled={bookmarks.length === 0}
                className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-600 text-white rounded-xl hover:shadow-lg hover:shadow-blue-500/25 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 flex items-center gap-2 font-medium disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                <Play size={18} fill="currentColor" />
                {t('validator.startScan')}
              </button>
            ) : progress.isPaused ? (
              <button
                onClick={resumeValidation}
                className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white rounded-xl hover:shadow-lg hover:shadow-emerald-500/25 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 flex items-center gap-2 font-medium"
              >
                <Play size={18} fill="currentColor" />
                {t('validator.resume')}
              </button>
            ) : (
              <button
                onClick={pauseValidation}
                className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-xl hover:shadow-lg hover:shadow-amber-500/25 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 flex items-center gap-2 font-medium"
              >
                <Pause size={18} fill="currentColor" />
                {t('validator.pause')}
              </button>
            )}

            {progress.isChecking && (
              <button
                onClick={stopValidation}
                className="px-5 py-2.5 bg-gradient-to-r from-rose-500 to-rose-600 text-white rounded-xl hover:shadow-lg hover:shadow-rose-500/25 hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 flex items-center gap-2 font-medium"
              >
                <Square size={18} fill="currentColor" />
                {t('validator.stop')}
              </button>
            )}
          </div>
        </div>

        {/* 设置面板 - 玻璃态 */}
        {showSettings && (
          <div className="px-6 pb-4 relative z-20">
            <div className="bg-gray-50/80 backdrop-blur rounded-2xl p-5 border border-gray-200/60 shadow-inner">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <Zap size={16} className="text-amber-500" />
                  {t('validator.scanConfig')}
                </h3>
                <button
                  onClick={() => setShowSettings(false)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="space-y-4">
                {/* 第一行：{t('validator.scanRange')} + 说明 */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* 文件夹选择器 */}
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-xs font-medium text-gray-500 flex items-center gap-1.5">
                      {t('validator.scanRange')}
                      <span className="text-[10px] text-gray-400">{t('validator.selectFolderHint')}</span>
                    </label>
                    <FolderSelector
                      bookmarks={bookmarks}
                      selectedFolderId={selectedFolderId}
                      onSelect={(folderId) => setTargetFolder(folderId)}
                      disabled={progress.isChecking}
                    />
                    <div className="text-[10px] text-gray-400 flex justify-between">
                      <span>{t('validator.folderScanHint')}</span>
                      <span>{selectedFolderId ? t('validator.folderSelected') : t('validator.folderAll')}</span>
                    </div>
                  </div>

                  {/* {t('validator.paramTitle')}卡片 */}
                  <div className="bg-blue-50/50 rounded-lg p-3 border border-blue-100 flex flex-col">
                    <h4 className="text-xs font-medium text-blue-700 mb-2 flex items-center gap-1">
                      <Zap size={12} />
                      {t('validator.paramTitle')}
                    </h4>
                    <ul className="text-[10px] text-blue-600 space-y-1 flex-1">
                      <li>• <b>{t('validator.batchSizeLabel')}</b>：{t('validator.batchSizeDesc')}</li>
                      <li>• <b>{t('validator.delayLabel')}</b>：{t('validator.delayDesc')}</li>
                      <li>• <b>{t('validator.timeoutLabel')}</b>：{t('validator.timeoutDesc')}</li>
                    </ul>
                  </div>
                </div>

                {/* 第二行：三个滑动条水平排列 */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* {t('validator.batchSizeLabel')}滑动条 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-500 flex items-center gap-1.5">
                        {t('validator.batchSizeLabel')}
                      </label>
                      <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{config.batchSize}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      value={config.batchSize}
                      onChange={(e) => updateConfig({ batchSize: parseInt(e.target.value) })}
                      className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-blue-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400">
                      <span>1</span>
                      <span>10</span>
                      <span>20</span>
                    </div>
                  </div>

                  {/* {t('validator.delayLabel')}滑动条 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-500 flex items-center gap-1.5">
                        {t('validator.delayLabel')}
                      </label>
                      <span className="text-xs font-semibold text-amber-600 bg-amber-50 px-2 py-0.5 rounded">
                        {config.batchDelay}ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={3000}
                      step={100}
                      value={config.batchDelay}
                      onChange={(e) => updateConfig({ batchDelay: parseInt(e.target.value) })}
                      className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-amber-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400">
                      <span>100ms</span>
                      <span>500ms</span>
                      <span>3000ms</span>
                    </div>
                  </div>

                  {/* {t('validator.timeoutLabel')}滑动条 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-500 flex items-center gap-1.5">
                        {t('validator.timeoutLabel')}
                      </label>
                      <span className="text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded">{config.timeout / 1000}s</span>
                    </div>
                    <input
                      type="range"
                      min={1000}
                      max={30000}
                      step={1000}
                      value={config.timeout}
                      onChange={(e) => updateConfig({ timeout: parseInt(e.target.value) })}
                      className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-rose-500"
                    />
                    <div className="flex justify-between text-[10px] text-gray-400">
                      <span>1s</span>
                      <span>8s</span>
                      <span>30s</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 验证策略说明 */}
        <div className="px-6 pb-4">
          <ValidationStrategyHint />
        </div>

        {/* 进度面板 */}
        {progress.total > 0 && (
          <div className="px-6 pb-4">
            <div className="bg-gradient-to-r from-blue-50/80 via-indigo-50/60 to-purple-50/80 rounded-2xl p-4 border border-blue-100/60">
              {/* 进度信息栏 */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-6">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-700">{t('validator.progress')}</span>
                    <span className="text-lg font-bold text-gray-900">
                      {progress.processed}<span className="text-gray-400">/{progress.total}</span>
                    </span>
                  </div>
                  <div className="h-4 w-px bg-gray-300" />
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-500">{t('validator.batch')}</span>
                    <span className="text-sm font-semibold text-gray-700">
                      {progress.currentBatch}/{progress.totalBatches}
                    </span>
                  </div>
                  {progress.isChecking && (
                    <>
                      <div className="h-4 w-px bg-gray-300" />
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-gray-500">{t('validator.estimatedRemaining')}</span>
                        <span className="text-sm font-semibold text-blue-600">
                          {progress.estimatedRemaining}
                        </span>
                      </div>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-sm text-gray-500">{t('validator.elapsedTime')}</div>
                    <div className="text-sm font-semibold text-gray-700">{formatTime(progress.elapsedTime)}</div>
                  </div>
                  <div className="w-16 h-16 relative">
                    <svg className="w-full h-full transform -rotate-90">
                      <circle
                        cx="32"
                        cy="32"
                        r="28"
                        fill="none"
                        stroke="#e5e7eb"
                        strokeWidth="4"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r="28"
                        fill="none"
                        stroke="url(#gradient)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={`${progressPercent * 1.76} 176`}
                        className="transition-all duration-500"
                      />
                      <defs>
                        <linearGradient id="gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor="#3b82f6" />
                          <stop offset="100%" stopColor="#6366f1" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="text-sm font-bold text-gray-900">{progressPercent}%</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 线性进度条 */}
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden mb-4">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {/* 统计卡片 */}
              <div className="grid grid-cols-7 gap-2">
                {(Object.keys(STATUS_CONFIG) as Array<keyof typeof STATUS_CONFIG>).map((configKey) => {
                  const config = STATUS_CONFIG[configKey];
                  const statusKey = config.key as FilterType;
                  const count = groupedResults[configKey as keyof typeof groupedResults]?.length || 0;
                  const Icon = config.icon;
                  return (
                    <button
                      key={configKey}
                      onClick={() => setFilter(filter === statusKey ? 'all' : statusKey)}
                      title={t(config.descriptionKey)}
                      className={`p-2.5 rounded-xl border transition-all duration-200 text-left group hover:scale-[1.02] ${
                        filter === statusKey
                          ? `${config.bgGradient} ${config.borderColor} ring-2 ring-offset-1 ring-blue-500/20`
                          : 'bg-white/60 border-gray-200 hover:bg-white hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <Icon size={14} className={config.color} />
                        <span className={`text-xs font-medium ${config.color}`}>{count}</span>
                      </div>
                      <div className="text-[10px] text-gray-500 truncate">{t(config.labelKey)}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 过滤器和搜索 */}
        <div className="px-6 pb-4 flex flex-wrap items-center gap-3 relative z-0">
          {/* 状态过滤 */}
          <div className="flex items-center gap-2 bg-white rounded-xl border border-gray-200 p-1">
            <Filter size={16} className="text-gray-400 ml-2" />
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as FilterType)}
              className="py-2 pl-1 pr-6 text-sm bg-transparent border-none focus:ring-0 cursor-pointer"
            >
              <option value="all">{t('validator.filter.all')}</option>
              <option value="ok">{'✅ ' + t('validator.status.ok')}</option>
              <option value="redirect">{'🔄 ' + t('validator.status.redirect')}</option>
              <option value="client_error">{'❌ ' + t('validator.status.clientError')}</option>
              <option value="server_error">{'⚠️ ' + t('validator.status.serverError')}</option>
              <option value="network_error">{'🚫 ' + t('validator.status.networkError')}</option>
              <option value="timeout">{'⏱️ ' + t('validator.status.timeout')}</option>
              <option value="skipped">{'➖ ' + t('validator.filter.skipped')}</option>
            </select>
          </div>

          {/* 搜索 */}
          <div className="flex-1 min-w-[200px] relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={t('validator.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* 排序 */}
          <div className="flex items-center gap-2 bg-white rounded-xl border border-gray-200 p-1">
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as SortField)}
              className="py-2 pl-2 pr-6 text-sm bg-transparent border-none focus:ring-0 cursor-pointer"
            >
              <option value="checkedAt">{t('validator.sortBy')}</option>
              <option value="title">{t('validator.sortByName')}</option>
              <option value="url">{t('validator.sortByUrl')}</option>
              <option value="status">{t('validator.sortByStatus')}</option>
              <option value="responseTime">{t('validator.sortByResponseTime')}</option>
            </select>
            <button
              onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
              className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors"
              title={sortOrder === 'asc' ? t('validator.sortAsc') : t('validator.sortDesc')}
            >
              {sortOrder === 'asc' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
        </div>

        {/* 批量操作栏 */}
        {selectedIds.size > 0 && (
          <div className="px-6 pb-4">
            <div className="flex items-center justify-between bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl p-3 border border-blue-100">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center">
                  <CheckSquare size={18} className="text-white" />
                </div>
                <span className="text-sm font-medium text-gray-700">
                  {t('validator.selectedItems', { count: selectedIds.size })}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleBatchVisit}
                  className="px-4 py-2 text-sm font-medium text-blue-600 hover:bg-white hover:shadow-sm rounded-lg transition-all flex items-center gap-1.5"
                >
                  <ExternalLink size={16} />
                  {t('validator.batchVisit')}
                </button>
                <button
                  onClick={handleBatchRevalidate}
                  className="px-4 py-2 text-sm font-medium text-blue-600 hover:bg-white hover:shadow-sm rounded-lg transition-all flex items-center gap-1.5"
                >
                  <RotateCcw size={16} />
                  {t('validator.revalidate')}
                </button>
                <button
                  onClick={handleBatchDelete}
                  className="px-4 py-2 text-sm font-medium text-rose-600 hover:bg-white hover:shadow-sm rounded-lg transition-all flex items-center gap-1.5"
                >
                  <Trash2 size={16} />
                  {t('validator.batchDelete')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 结果列表 */}
      <div className="flex-1 overflow-hidden">
        {results.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-gray-400">
            <div className="w-24 h-24 bg-gradient-to-br from-gray-100 to-gray-200 rounded-3xl flex items-center justify-center mb-6 shadow-inner">
              <Search size={40} className="text-gray-300" />
            </div>
            <p className="text-lg font-medium text-gray-500 dark:text-gray-400">{t('validator.noResults')}</p>
            <p className="text-sm mt-2 text-gray-400 dark:text-gray-500">{t('validator.noResultsDesc')}</p>
          </div>
        ) : filteredResults.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-gray-400">
            <div className="w-24 h-24 bg-gradient-to-br from-gray-100 to-gray-200 rounded-3xl flex items-center justify-center mb-6 shadow-inner">
              <Filter size={40} className="text-gray-300" />
            </div>
            <p className="text-lg font-medium text-gray-500">{t('validator.noMatchTitle')}</p>
            <p className="text-sm mt-2">{t('validator.noMatchHint')}</p>
          </div>
        ) : (
          <div className="h-full bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div
              ref={listRef}
              onScroll={handleScroll}
              className="h-full overflow-auto"
            >
              {/* 表头 */}
              <div className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur border-b border-gray-200 px-5 py-3.5 flex items-center text-xs font-semibold text-gray-500 uppercase tracking-wider">
                <button
                  onClick={toggleSelectAll}
                  className="mr-4 p-1.5 hover:bg-gray-200 rounded-lg transition-colors"
                >
                  {selectedIds.size === filteredResults.length && filteredResults.length > 0 ? (
                    <CheckSquare size={18} className="text-blue-600" />
                  ) : (
                    <SquareIcon size={18} />
                  )}
                </button>
                <div className="flex-1 min-w-0">{t('validator.bookmarkInfo')}</div>
                <div className="w-36 text-center">{t('validator.statusColumn')}</div>
                <div className="w-28 text-center">{t('validator.responseTime')}</div>
                <div className="w-24 text-center">{t('validator.checkedAt')}</div>
                <div className="w-32 text-center">{t('validator.actions')}</div>
              </div>

              {/* 虚拟滚动容器 */}
              <div
                style={{
                  height: filteredResults.length * ITEM_HEIGHT,
                  position: 'relative'
                }}
              >
                <div
                  style={{
                    paddingTop: virtualItems.paddingTop,
                    paddingBottom: virtualItems.paddingBottom
                  }}
                >
                  {filteredResults
                    .slice(virtualItems.startIndex, virtualItems.endIndex)
                    .map((result, index) => (
                      <ResultItem
                        key={result.id}
                        result={result}
                        index={virtualItems.startIndex + index}
                        isSelected={selectedIds.has(result.id)}
                        isValidating={validatingId === result.id}
                        isBatchValidating={batchValidatingIds.has(result.id)}
                        isChecking={progress.isChecking}
                        onToggleSelect={() => toggleSelection(result.id)}
                        onValidate={() => handleSingleValidate(result)}
                        onOpen={() => handleOpenLink(result.url)}
                        onDelete={() => handleDelete(result.id)}
                      />
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmDeleteDialog
        open={Boolean(pendingDeleteIds && pendingDeleteIds.length > 0)}
        title={(pendingDeleteIds?.length ?? 0) > 1 ? t('validator.batchDeleteTitle') : t('validator.deleteTitle')}
        description={(pendingDeleteIds?.length ?? 0) > 1 ? t('validator.deleteConfirmMulti', { count: pendingDeleteIds?.length ?? 0 }) : t('validator.deleteConfirmSingle')}
        isDeleting={isDeleting}
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ActionErrorToast message={actionError} onDismiss={() => setActionError(null)} />
    </div>
  );
}

// 单个结果项组件
interface ResultItemProps {
  result: LinkValidatorResult;
  index: number;
  isSelected: boolean;
  isValidating: boolean;
  isBatchValidating: boolean;
  isChecking: boolean;
  onToggleSelect: () => void;
  onValidate: () => void;
  onOpen: () => void;
  onDelete: () => void;
}

function ResultItem({
  result,
  index,
  isSelected,
  isValidating,
  isBatchValidating,
  isChecking,
  onToggleSelect,
  onValidate,
  onOpen,
  onDelete
}: ResultItemProps) {
  const { t } = useI18n();
  const statusInfo = getStatusDisplayInfo(result.status);

  return (
    <div
      className={`px-5 py-4 flex items-center border-b border-gray-100 transition-all duration-200 hover:bg-gray-50/80 group ${
        isSelected ? 'bg-blue-50/60 hover:bg-blue-50/80' : ''
      }`}
      style={{ height: 80 }}
    >
      {/* 选择框 */}
      <button
        onClick={onToggleSelect}
        disabled={isChecking}
        className={`mr-4 p-2 rounded-lg transition-colors flex-shrink-0 ${
          isChecking
            ? 'text-gray-300 cursor-not-allowed'
            : 'hover:bg-gray-200'
        }`}
      >
        {isSelected ? (
          <CheckSquare size={18} className="text-blue-600" />
        ) : (
          <SquareIcon size={18} className="text-gray-300 group-hover:text-gray-400" />
        )}
      </button>

      {/* 序号 */}
      <div className="w-8 text-xs text-gray-400 font-mono flex-shrink-0">
        {index + 1}
      </div>

      {/* 书签信息 */}
      <div className="flex-1 min-w-0 pr-6">
        <div className="flex items-center gap-2.5">
          <h3 className="font-medium text-gray-900 truncate text-sm" title={result.title}>
            {result.title || t('validator.untitled')}
          </h3>
          {result.cache && (
            <span
              className={`px-2 py-0.5 text-[10px] rounded-full font-medium border cursor-help ${
                result.cache.isNegative
                  ? 'bg-amber-50 text-amber-600 border-amber-100'
                  : 'bg-blue-50 text-blue-600 border-blue-100'
              }`}
              title={`${result.cache.isNegative ? t('validator.negativeCache') : t('validator.cachedResult')}${t('validator.cacheValidUntil', { duration: formatCacheDuration(result.cache.ttl), date: formatDateTime(result.cache.expiresAt) })}`}
            >
              {result.cache.isNegative ? t('validator.tempResultLabel') : t('validator.cacheLabel')}
            </span>
          )}
        </div>
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-gray-500 truncate mt-1.5 block hover:text-blue-600 transition-colors"
          title={result.url}
        >
          {truncateUrl(result.url, 70)}
        </a>
        <div className="text-[11px] text-gray-400 truncate mt-1 flex items-center gap-1">
          <Globe size={10} />
          {result.path}
        </div>
      </div>

      {/* 状态 */}
      <div className="w-36 flex-shrink-0 flex flex-col items-center">
        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-help ${statusInfo.bgColor} ${statusInfo.color} ${statusInfo.borderColor || 'border-transparent'}`}
          title={t(statusInfo.descriptionKey)}
        >
          <span>{statusInfo.emoji}</span>
          <span>{t(statusInfo.labelKey)}</span>
        </div>
        {result.statusCode && result.statusCode > 0 && (
          <div className="text-[10px] text-gray-400 mt-1.5 font-mono">
            HTTP {result.statusCode}
          </div>
        )}
      </div>

      {/* 响应时间 */}
      <div className="w-28 flex-shrink-0 text-center">
        {result.responseTime ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-50 rounded-lg">
            <Zap size={12} className={result.responseTime < 1000 ? 'text-emerald-500' : result.responseTime < 3000 ? 'text-amber-500' : 'text-rose-500'} />
            <span className="text-sm font-medium text-gray-700">{result.responseTime}ms</span>
          </div>
        ) : (
          <span className="text-sm text-gray-400">-</span>
        )}
      </div>

      {/* 检测时间 */}
      <div className="w-24 flex-shrink-0 text-center">
        <div className="text-xs text-gray-500 font-mono bg-gray-50 px-2 py-1 rounded inline-block">
          {formatDateTime(result.checkedAt)}
        </div>
      </div>

      {/* 操作按钮 */}
      <div className="w-32 flex-shrink-0 flex items-center justify-center gap-1">
        <button
          onClick={onValidate}
          disabled={isValidating || isBatchValidating || isChecking}
          className={`p-2 rounded-lg transition-all ${
            isValidating || isBatchValidating || isChecking
              ? 'text-gray-300 cursor-not-allowed'
              : 'text-gray-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40'
          }`}
          title={isBatchValidating ? t('validator.batchValidating') : isChecking ? t('validator.scanningDisabled') : t('validator.revalidate')}
        >
          {isValidating || isBatchValidating ? (
            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          ) : (
            <RotateCcw size={16} />
          )}
        </button>
        <button
          onClick={onOpen}
          disabled={isBatchValidating || isChecking}
          className={`p-2 rounded-lg transition-all ${
            isBatchValidating || isChecking
              ? 'text-gray-300 cursor-not-allowed'
              : 'text-gray-400 hover:text-emerald-600 hover:bg-emerald-50'
          }`}
          title={isBatchValidating ? t('validator.batchValidating') : isChecking ? t('validator.scanningDisabled') : t('validator.openLink')}
        >
          <ExternalLink size={16} />
        </button>
        <button
          onClick={onDelete}
          disabled={isBatchValidating || isChecking}
          className={`p-2 rounded-lg transition-all ${
            isBatchValidating || isChecking
              ? 'text-gray-300 cursor-not-allowed'
              : 'text-gray-400 hover:text-rose-600 hover:bg-rose-50'
          }`}
          title={isBatchValidating ? t('validator.batchValidating') : isChecking ? t('validator.scanningDisabled') : t('validator.deleteBookmark')}
        >
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
}
