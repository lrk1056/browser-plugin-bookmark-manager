/**
 * 缓存明细查看器
 *
 * 从 ValidationCache 读取内存镜像的完整条目，展示每条缓存的：
 * 规范化 URL / 结论 / 状态码 / 校验与到期时间 / TTL / 剩余有效期 /
 * 策略版本 / 超时档位 / 完整缓存键 / 错误与跳转信息。
 *
 * 数据来源只有 validationCache.list()，与验证页共用同一份缓存，
 * 因此扫描进行中打开本视图也能看到实时新增的条目。
 */
import { useState, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useI18n } from '../hooks/useI18n';
import { getTranslator } from '../i18n';
import {
  ArrowLeft,
  Database,
  Search,
  X,
  RefreshCw,
  Trash2,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Clock,
  AlertTriangle,
  Layers,
  Timer
} from 'lucide-react';
import type { LinkValidatorStatus } from '../types';
import {
  validationCache,
  isCacheEntryFresh,
  formatCacheDuration,
  type CacheEntryDetail
} from '../utils/validationCache';
import { getStatusDisplayInfo } from '../utils/linkValidator';

const PAGE_SIZE = 20;

type StatusFilter = 'all' | 'fresh' | 'expired' | LinkValidatorStatus;

const STATUS_FILTERS: { value: StatusFilter; labelKey: string }[] = [
  { value: 'all', labelKey: 'cache.filterAll' },
  { value: 'fresh', labelKey: 'cache.filterValid' },
  { value: 'expired', labelKey: 'cache.filterExpired' },
  { value: 'ok', labelKey: 'validator.status.ok' },
  { value: 'redirect', labelKey: 'validator.status.redirect' },
  { value: 'client_error', labelKey: 'validator.status.clientError' },
  { value: 'server_error', labelKey: 'validator.status.serverError' },
  { value: 'network_error', labelKey: 'validator.status.networkError' },
  { value: 'timeout', labelKey: 'validator.status.timeout' }
];

interface CacheInspectorProps {
  onBack: () => void;
  /** 复用验证页的 clearCache，保证结果列表上的缓存标记同步清除 */
  onClearAll: () => void;
  isChecking?: boolean;
}

function formatFullTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '-';
  return new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function formatRemaining(ms: number): string {
  const t = getTranslator();
  if (ms <= 0) return t('cache.filterExpired');
  if (ms < 60_000) return t('cache.seconds', { count: Math.ceil(ms / 1000) });
  if (ms < 3_600_000) return t('cache.minutes', { count: Math.ceil(ms / 60_000) });
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.ceil((ms % 3_600_000) / 60_000);
  return minutes > 0 ? t('cache.hoursMinutes', { h: hours, m: minutes }) : t('cache.hours', { h: hours });
}

function openUrl(url: string): void {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url });
      return;
    }
  } catch {
    // 普通网页（Vite dev server）没有 chrome.tabs，走 window.open
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function CacheInspector({ onBack, onClearAll, isChecking = false }: CacheInspectorProps) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [entries, setEntries] = useState<CacheEntryDetail[]>(() => validationCache.list());
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const stats = useSyncExternalStore(validationCache.subscribe, validationCache.getStats);

  // 缓存变化（本页扫描、其它标签同步、手动失效）都会推送一次，明细随之重建
  useEffect(() => {
    const refreshEntries = () => setEntries(validationCache.list());
    refreshEntries();
    const unsubscribe = validationCache.subscribe(refreshEntries);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, []);

  // ESC 返回，与「{t('cache.backToResult')}」按钮等价
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = setTimeout(() => setCopiedKey(null), 1600);
    return () => clearTimeout(timer);
  }, [copiedKey]);

  // 明细只在缓存变化时重建；剩余时间由 now 在渲染时计算
  const freshCount = useMemo(
    () => entries.filter(entry => isCacheEntryFresh(entry, now)).length,
    [entries, now]
  );
  const expiredCount = entries.length - freshCount;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    entries.forEach(entry => { counts[entry.status] = (counts[entry.status] ?? 0) + 1; });
    return counts;
  }, [entries]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return entries.filter(entry => {
      if (keyword && !entry.url.toLowerCase().includes(keyword) && !entry.key.toLowerCase().includes(keyword)) {
        return false;
      }
      const fresh = isCacheEntryFresh(entry, now);
      if (statusFilter === 'fresh' && !fresh) return false;
      if (statusFilter === 'expired' && fresh) return false;
      if (statusFilter !== 'all' && statusFilter !== 'fresh' && statusFilter !== 'expired' && entry.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [entries, query, statusFilter, now]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const refresh = () => {
    setNow(Date.now());
    setEntries(validationCache.list());
    setNotice(t('cache.refreshDone'));
  };

  const handleInvalidate = (entry: CacheEntryDetail) => {
    const removed = validationCache.invalidate(entry.url);
    setNotice(removed > 0 ? t('cache.removedCount', { count: removed }) : t('cache.removedOne'));
  };

  const handlePurgeExpired = () => {
    const removed = validationCache.purgeExpired();
    setNotice(removed > 0 ? t('cache.cleanedExpired', { count: removed }) : t('cache.noExpired'));
  };

  const handleClearAll = () => {
    if (!confirm(t('cache.confirmClearAll'))) return;
    onClearAll();
    setPage(0);
    setNotice(t('cache.clearedAll'));
  };

  const handleCopyKey = async (key: string) => {
    try {
      await navigator.clipboard?.writeText(key);
      setCopiedKey(key);
    } catch {
      setNotice(t('cache.copyFailed'));
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      {/* 导航与状态 */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm flex-shrink-0 px-6 py-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onBack}
              className="px-3 py-2 text-sm font-medium text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all flex items-center gap-1.5 flex-shrink-0"
              title={t('cache.backToResult')}
            >
              <ArrowLeft size={16} />
              {t('cache.backToResult')}
            </button>
            <span className="text-gray-300">/</span>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 bg-gradient-to-br from-indigo-500 to-blue-600 rounded-xl flex items-center justify-center shadow-md shadow-indigo-500/20 flex-shrink-0">
                <Database size={18} className="text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-gray-900 truncate">{t('cache.detailTitle')}</h2>
                <p className="text-xs text-gray-500 truncate">
                  {t('cache.subtitle', { count: entries.length })}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-full text-xs font-medium">
              {t('cache.validBadge', { count: freshCount })}
            </span>
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
              expiredCount > 0
                ? 'bg-amber-50 text-amber-600 border-amber-100'
                : 'bg-gray-50 text-gray-400 border-gray-200'
            }`}>
              {t('cache.expiredBadge', { count: expiredCount })}
            </span>
            {stats.degraded && (
              <span className="px-2.5 py-1 bg-rose-50 text-rose-600 border border-rose-100 rounded-full text-xs font-medium" title={stats.lastError}>
                {t('cache.sessionOnlyShort')}
              </span>
            )}
            <button
              onClick={refresh}
              className="p-2 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
              title={t('cache.refreshDetails')}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>

        {isChecking && (
          <div className="mt-3 px-3 py-2 bg-blue-50 border border-blue-100 rounded-xl text-xs text-blue-600 flex items-center gap-2">
            <RefreshCw size={13} className="animate-spin" />
            {t('cache.scanningNote')}
          </div>
        )}
        {stats.degraded && (
          <div className="mt-3 px-3 py-2 bg-amber-50 border border-amber-100 rounded-xl text-xs text-amber-700 flex items-center gap-2">
            <AlertTriangle size={13} />
            {t('cache.storageError', { message: stats.lastError || t('common.unknownError') })}
          </div>
        )}
        {notice && (
          <div className="mt-3 px-3 py-2 bg-gray-900 text-white rounded-xl text-xs flex items-center gap-2">
            <Check size={13} />
            {notice}
          </div>
        )}
      </div>

      {/* 统计摘要 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 flex-shrink-0">
        <SummaryCard icon={Layers} label={t('cache.entryCount')} value={`${entries.length}`} hint={t('cache.entryCountHint')} tone="indigo" />
        <SummaryCard icon={Check} label={t('cache.validCount')} value={`${freshCount}`} hint={t('cache.validCountHint')} tone="emerald" />
        <SummaryCard icon={Clock} label={t('cache.filterExpired')} value={`${expiredCount}`} hint={t('cache.expiredCountHint')} tone="amber" />
        <SummaryCard
          icon={Database}
          label={t('cache.sizeLabel')}
          value={`${(stats.size / 1024).toFixed(1)} KB`}
          hint={t('cache.lastSync', { time: formatFullTime(stats.updatedAt) })}
          tone="blue"
        />
      </div>

      {/* 工具栏 */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm flex-shrink-0 px-5 py-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={e => { setQuery(e.target.value); setPage(0); }}
            placeholder={t('cache.searchPlaceholder')}
            className="w-full pl-9 pr-9 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
          />
          {query && (
            <button
              onClick={() => { setQuery(''); setPage(0); }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-lg"
              title={t('cache.clearSearch')}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value as StatusFilter); setPage(0); }}
          className="px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all cursor-pointer"
          title={t('cache.filterAria')}
        >
          {STATUS_FILTERS.map(option => (
            <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 text-xs text-gray-500">
          {Object.entries(statusCounts).map(([status, count]) => (
            <span key={status} className="px-2 py-1 bg-gray-100 rounded-lg" title={status}>
              {t(getStatusDisplayInfo(status as LinkValidatorStatus).labelKey)} {count}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            onClick={handlePurgeExpired}
            disabled={expiredCount === 0}
            className="px-3 py-2 text-sm font-medium text-amber-600 hover:bg-amber-50 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Clock size={15} />
            {t('cache.cleanExpired')}
          </button>
          <button
            onClick={handleClearAll}
            disabled={entries.length === 0}
            className="px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <Trash2 size={15} />
            {t('cache.clearAll')}
          </button>
        </div>
      </div>

      {/* 明细列表 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {entries.length === 0 ? (
          <EmptyState
            icon={Database}
            title={t('cache.emptyTitle')}
            description={t('cache.emptyDesc')}
            onBack={onBack}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title={t('cache.noMatch')}
            description={t('cache.noMatchDesc')}
            actionLabel={t('cache.clearFilter')}
            onAction={() => { setQuery(''); setStatusFilter('all'); setPage(0); }}
            onBack={onBack}
          />
        ) : (
          <div className="h-full overflow-auto bg-white rounded-2xl border border-gray-200 shadow-sm">
            <div className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur border-b border-gray-200 px-5 py-2.5 flex items-center justify-between text-xs font-semibold text-gray-500">
              <span>{t('cache.entryCountX', { count: filtered.length })}</span>
              <span>{t('cache.pageX', { current: currentPage + 1, total: pageCount })}</span>
            </div>
            <div className="divide-y divide-gray-100">
              {pageItems.map(entry => (
                <CacheEntryRow
                  key={entry.key}
                  entry={entry}
                  now={now}
                  expanded={expandedKey === entry.key}
                  copied={copiedKey === entry.key}
                  onToggle={() => setExpandedKey(expandedKey === entry.key ? null : entry.key)}
                  onOpen={() => openUrl(entry.url)}
                  onInvalidate={() => handleInvalidate(entry)}
                  onCopy={() => handleCopyKey(entry.key)}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 分页 */}
      {filtered.length > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-3 flex-shrink-0 text-sm">
          <button
            onClick={() => setPage(Math.max(0, currentPage - 1))}
            disabled={currentPage === 0}
            className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            title={t('cache.prevPage')}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-gray-600 font-medium min-w-[120px] text-center">
            {t('cache.pageSummary', { current: currentPage + 1, total: pageCount, count: filtered.length })}
          </span>
          <button
            onClick={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
            disabled={currentPage >= pageCount - 1}
            className="p-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            title={t('cache.nextPage')}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

interface SummaryCardProps {
  icon: typeof Layers;
  label: string;
  value: string;
  hint: string;
  tone: 'indigo' | 'emerald' | 'amber' | 'blue';
}

const TONE_CLASS: Record<SummaryCardProps['tone'], { bg: string; text: string }> = {
  indigo: { bg: 'bg-indigo-50', text: 'text-indigo-600' },
  emerald: { bg: 'bg-emerald-50', text: 'text-emerald-600' },
  amber: { bg: 'bg-amber-50', text: 'text-amber-600' },
  blue: { bg: 'bg-blue-50', text: 'text-blue-600' }
};

function SummaryCard({ icon: Icon, label, value, hint, tone }: SummaryCardProps) {
  const toneClass = TONE_CLASS[tone];
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm px-4 py-3 flex items-center gap-3">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${toneClass.bg} ${toneClass.text}`}>
        <Icon size={18} />
      </div>
      <div className="min-w-0">
        <div className="text-xs text-gray-500">{label}</div>
        <div className="text-lg font-bold text-gray-900 leading-tight">{value}</div>
        <div className="text-[10px] text-gray-400 truncate" title={hint}>{hint}</div>
      </div>
    </div>
  );
}

interface EmptyStateProps {
  icon: typeof Database;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  onBack: () => void;
}

function EmptyState({ icon: Icon, title, description, actionLabel, onAction, onBack }: EmptyStateProps) {
  const { t } = useI18n();
  return (
    <div className="h-full bg-white rounded-2xl border border-gray-200 shadow-sm flex flex-col items-center justify-center text-center px-6">
      <div className="w-20 h-20 bg-gradient-to-br from-gray-100 to-gray-200 rounded-3xl flex items-center justify-center mb-5 shadow-inner">
        <Icon size={36} className="text-gray-300" />
      </div>
      <p className="text-lg font-medium text-gray-600">{title}</p>
      <p className="text-sm mt-2 text-gray-400 max-w-md">{description}</p>
      <div className="flex items-center gap-2 mt-6">
        {actionLabel && onAction && (
          <button
            onClick={onAction}
            className="px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-xl transition-all"
          >
            {actionLabel}
          </button>
        )}
        <button
          onClick={onBack}
          className="px-4 py-2 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all flex items-center gap-1.5"
        >
          <ArrowLeft size={15} />
          {t('cache.backToResult')}
        </button>
      </div>
    </div>
  );
}

interface CacheEntryRowProps {
  entry: CacheEntryDetail;
  now: number;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onInvalidate: () => void;
  onCopy: () => void;
}

function CacheEntryRow({
  entry, now, expanded, copied, onToggle, onOpen, onInvalidate, onCopy
}: CacheEntryRowProps) {
  const { t } = useI18n();
  const statusInfo = getStatusDisplayInfo(entry.status);
  const fresh = isCacheEntryFresh(entry, now);
  const remainingMs = Math.max(0, entry.expiresAt - now);
  const progress = entry.ttl > 0 ? Math.min(100, Math.max(0, (remainingMs / entry.ttl) * 100)) : 0;

  return (
    <div className={`px-5 py-4 transition-colors ${fresh ? 'hover:bg-gray-50/70' : 'bg-amber-50/30 hover:bg-amber-50/50'}`}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${statusInfo.bgColor} ${statusInfo.color} ${statusInfo.borderColor}`} title={t(statusInfo.descriptionKey)}>
              <span>{statusInfo.emoji}</span>
              {t(statusInfo.labelKey)}
            </span>
            {entry.statusCode !== undefined && (
              <span className="text-[11px] font-mono text-gray-500 bg-gray-100 px-2 py-0.5 rounded">HTTP {entry.statusCode}</span>
            )}
            {entry.isNegative && (
              <span className="text-[11px] text-amber-700 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                {t('cache.negativeTag')}
              </span>
            )}
            <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${
              fresh
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                : 'text-amber-700 bg-amber-100 border-amber-200'
            }`}>
              {fresh ? t('cache.validHit') : t('cache.expiredMiss')}
            </span>
          </div>

          <button
            onClick={onOpen}
            className="mt-2 block text-sm font-medium text-gray-900 hover:text-blue-600 truncate max-w-full text-left"
            title={t('cache.openTarget', { url: entry.url })}
          >
            {entry.url}
          </button>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500">
            <span className="flex items-center gap-1">
              <Clock size={11} />
              {t('cache.validatedAt', { time: formatFullTime(entry.validatedAt) })}
            </span>
            <span>{t('cache.expiresAtLabel', { time: formatFullTime(entry.expiresAt) })}</span>
            <span>{t('cache.ttlLabel', { duration: formatCacheDuration(entry.ttl) })}</span>
            {entry.responseTime !== undefined && <span>{t('cache.responseMs', { ms: entry.responseTime })}</span>}
          </div>

          <div className="mt-2 flex items-center gap-2 max-w-md">
            <Timer size={12} className="text-gray-400 flex-shrink-0" />
            <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${fresh ? 'bg-gradient-to-r from-blue-500 to-indigo-500' : 'bg-amber-400'}`}
                style={{ width: `${progress}%` }}
              />
            </div>
            <span className={`text-[11px] font-medium flex-shrink-0 ${fresh ? 'text-blue-600' : 'text-amber-600'}`}>
              {t('cache.remaining', { duration: formatRemaining(remainingMs) })}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={onOpen} className="p-2 text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all" title={t('validator.openLink')}>
            <ExternalLink size={15} />
          </button>
          <button onClick={onInvalidate} className="p-2 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all" title={t('cache.invalidateTitle')}>
            <Trash2 size={15} />
          </button>
          <button
            onClick={onToggle}
            className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-all flex items-center gap-1"
            title={expanded ? t('cache.collapseDetails') : t('cache.expandDetails')}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            <span className="text-xs">{t('cache.detailTitle')}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs">
          <DetailField label={t('cache.keyLabel')} value={entry.key} mono copyable copied={copied} onCopy={onCopy} fullWidth />
          <DetailField label={t('cache.normalizedUrl')} value={entry.url} mono />
          <DetailField label={t('cache.strategyLabel')} value={`v${entry.strategyVersion} · ${entry.timeout}ms`} />
          <DetailField label={t('cache.descLabel')} value={statusInfo.descriptionKey} />
          <DetailField label={t('cache.conclusionLabel')} value={entry.isNegative ? t('cache.negativeCache') : t('cache.positiveCache')} />
          {entry.statusText && <DetailField label={t('cache.statusTextLabel')} value={entry.statusText} />}
          {entry.redirectUrl && <DetailField label={t('cache.redirectTarget')} value={entry.redirectUrl} mono />}
          {entry.errorMessage && <DetailField label={t('cache.errorMessage')} value={entry.errorMessage} />}
        </div>
      )}
    </div>
  );
}

interface DetailFieldProps {
  label: string;
  value: string;
  mono?: boolean;
  copyable?: boolean;
  copied?: boolean;
  onCopy?: () => void;
  fullWidth?: boolean;
}

function DetailField({ label, value, mono, copyable, copied, onCopy, fullWidth }: DetailFieldProps) {
  const { t } = useI18n();
  return (
    <div className={`min-w-0 ${fullWidth ? 'md:col-span-2' : ''}`}>
      <div className="text-gray-400 mb-0.5 flex items-center gap-2">
        {label}
        {copyable && (
          <button
            onClick={onCopy}
            className="inline-flex items-center gap-1 text-blue-500 hover:text-blue-700"
            title={t('cache.copyKey')}
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
            {copied ? t('common.copied') : t('common.copy')}
          </button>
        )}
      </div>
      <div className={`text-gray-700 break-all ${mono ? 'font-mono text-[11px] bg-gray-50 border border-gray-100 rounded-lg px-2 py-1.5' : ''}`}>
        {value}
      </div>
    </div>
  );
}
