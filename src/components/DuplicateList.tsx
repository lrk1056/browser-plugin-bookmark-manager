import { useMemo, useState, type ReactNode } from 'react';
import { getTranslator } from '../i18n';
import { useI18n } from '../hooks/useI18n';
import {
  Copy,
  Trash2,
  ExternalLink,
  CheckCircle2,
  Settings2,
  Search,
  X,
  Info,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ShieldAlert,
  Star
} from 'lucide-react';
import { ConfirmDeleteDialog, ActionErrorToast, ActionSuccessToast } from './ConfirmDeleteDialog';
import type { DuplicateGroup, DuplicateMatchMode } from '../types';

interface DuplicateListProps {
  duplicates: DuplicateGroup[];
  matchMode: DuplicateMatchMode;
  onMatchModeChange: (mode: DuplicateMatchMode) => void;
  onDelete: (ids: string[]) => Promise<void>;
}

interface PendingDelete {
  ids: string[];
  label: string;
}

const matchModeOptions: {
  value: DuplicateMatchMode;
  labelKey: string;
  descKey: string;
  hintKey: string;
  hintClass: string;
}[] = [
  {
    value: 'exact',
    labelKey: 'duplicates.exact',
    descKey: 'duplicates.exactDesc',
    hintKey: 'duplicates.safest',
    hintClass: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
  },
  {
    value: 'removeParams',
    labelKey: 'duplicates.removeParams',
    descKey: 'duplicates.removeParamsDesc',
    hintKey: 'duplicates.safer',
    hintClass: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
  },
  {
    value: 'normalize',
    labelKey: 'duplicates.normalize',
    descKey: 'duplicates.normalizeDesc',
    hintKey: 'duplicates.needsReview',
    hintClass: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
  }
];

const CHECKBOX_STYLE =
  'w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

const DISABLED_STYLE =
  'disabled:cursor-not-allowed disabled:opacity-50 disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-gray-700 dark:disabled:text-gray-500';

/** URL 解码并处理可能的错误 */
function safeDecodeURIComponent(str: string): string {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

interface ParsedUrl {
  protocol: string;
  host: string;
  pathname: string;
  search: string;
  hash: string;
  params: Map<string, string>;
}

/** 解析 URL 为结构化数据，解析失败时降级为字符串切分 */
function parseUrlDetailed(url: string): ParsedUrl {
  try {
    const urlObj = new URL(url);
    const params = new Map<string, string>();
    urlObj.searchParams.forEach((value, key) => params.set(key, value));
    return {
      protocol: urlObj.protocol,
      host: urlObj.host,
      pathname: urlObj.pathname,
      search: urlObj.search,
      hash: urlObj.hash,
      params
    };
  } catch {
    const params = new Map<string, string>();
    let pathname = '';
    let search = '';
    let hash = '';

    const hashIndex = url.indexOf('#');
    if (hashIndex !== -1) hash = url.substring(hashIndex);

    const searchIndex = url.indexOf('?');
    if (searchIndex !== -1) {
      const endIndex = hashIndex !== -1 ? hashIndex : url.length;
      search = url.substring(searchIndex, endIndex);
      pathname = url.substring(0, searchIndex);
      const queryString = search.substring(1);
      if (queryString) {
        queryString.split('&').forEach(pair => {
          const eq = pair.indexOf('=');
          const rawKey = eq === -1 ? pair : pair.slice(0, eq);
          const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
          const key = safeDecodeURIComponent(rawKey.replace(/\+/g, ' '));
          if (key) params.set(key, safeDecodeURIComponent(rawValue.replace(/\+/g, ' ')));
        });
      }
    } else {
      pathname = hashIndex !== -1 ? url.substring(0, hashIndex) : url;
    }

    const protocolMatch = pathname.match(/^([^:]+:)?\/\/([^/]+)(\/.*)?$/);
    if (protocolMatch) {
      return {
        protocol: protocolMatch[1] || 'http:',
        host: protocolMatch[2] || '',
        pathname: protocolMatch[3] || '/',
        search,
        hash,
        params
      };
    }
    return { protocol: '', host: '', pathname, search, hash, params };
  }
}

/** 渲染带差异高亮的 URL：路径差异、参数差异、锚点差异 */
function HighlightedUrlWithDiff({ url, groupUrls }: { url: string; groupUrls: string[] }) {
  const current = parseUrlDetailed(url);
  const all = groupUrls.map(parseUrlDetailed);
  const elements: ReactNode[] = [];
  let key = 0;

  const DIFF_CLASS = 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 px-0.5 rounded';
  const VALUE_DIFF_CLASS = 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 px-0.5 rounded';

  elements.push(
    <span key={key++}>{safeDecodeURIComponent(`${current.protocol}//${current.host}`)}</span>
  );

  // 路径差异：只高亮组内不一致的中间片段
  const pathnames = all.map(p => p.pathname);
  const hasPathDiff = pathnames.length > 1 && new Set(pathnames).size > 1;
  if (hasPathDiff) {
    let commonPrefixLength = 0;
    const minPathLen = Math.min(...pathnames.map(p => p.length));
    for (let i = 0; i < minPathLen; i++) {
      if (pathnames.every(p => p[i] === pathnames[0][i])) commonPrefixLength++;
      else break;
    }

    let commonSuffixLength = 0;
    const remainingLen = minPathLen - commonPrefixLength;
    for (let i = 0; i < remainingLen; i++) {
      const char = pathnames[0][pathnames[0].length - 1 - i];
      if (pathnames.every(p => p[p.length - 1 - i] === char)) commonSuffixLength++;
      else break;
    }

    const pathname = current.pathname;
    const diffStart = commonPrefixLength;
    const diffEnd = pathname.length - commonSuffixLength;
    if (diffStart > 0) {
      elements.push(<span key={key++}>{safeDecodeURIComponent(pathname.slice(0, diffStart))}</span>);
    }
    if (diffStart < diffEnd) {
      elements.push(
        <span key={key++} className={DIFF_CLASS}>
          {safeDecodeURIComponent(pathname.slice(diffStart, diffEnd))}
        </span>
      );
    }
    if (diffEnd < pathname.length) {
      elements.push(<span key={key++}>{safeDecodeURIComponent(pathname.slice(diffEnd))}</span>);
    }
  } else {
    elements.push(<span key={key++}>{safeDecodeURIComponent(current.pathname)}</span>);
  }

  // 参数差异：按当前 URL 的真实参数顺序渲染，每个参数一个节点，
  // 既不改变展示顺序，也避免把 "&" 插进 key=value 中间或生成多余的 "?"
  const paramNodes: ReactNode[] = [];
  Array.from(current.params.keys()).forEach(name => {
    const value = current.params.get(name);
    if (value === undefined) return;
    const values = all.map(p => p.params.get(name)).filter((v): v is string => v !== undefined);
    const inAll = values.length === all.length;
    const differs = new Set(values).size > 1;
    const className = !inAll ? DIFF_CLASS : differs ? VALUE_DIFF_CLASS : '';
    paramNodes.push(
      <span key={`param-${name}`} className={className}>
        {name}={safeDecodeURIComponent(value)}
      </span>
    );
  });

  if (paramNodes.length > 0) {
    elements.push(<span key={key++}>?</span>);
    paramNodes.forEach((node, index) => {
      if (index > 0) elements.push(<span key={key++}>&</span>);
      elements.push(node);
    });
  }

  if (current.hash) {
    const hasHashDiff = new Set(all.map(p => p.hash)).size > 1;
    elements.push(
      <span key={key++} className={hasHashDiff ? DIFF_CLASS : undefined}>
        {safeDecodeURIComponent(current.hash)}
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs text-blue-600 dark:text-blue-400 hover:underline block truncate mt-1 font-mono"
      title={safeDecodeURIComponent(url)}
    >
      {elements}
    </a>
  );
}

function splitFolderPath(path: string): string[] {
  return path.split(' / ').map(part => part.trim()).filter(Boolean);
}

/** 渲染带差异高亮的文件夹路径；路径由 ' / ' 连接，不能按 '/' 切分 */
function HighlightedPath({ path, groupPaths }: { path: string; groupPaths: string[] }) {
  const { t } = useI18n();
  const current = splitFolderPath(path);
  const all = groupPaths.map(splitFolderPath);

  if (current.length === 0) {
    return <p className="text-xs text-gray-400 truncate mt-1">{t('common.rootFolder')}</p>;
  }

  const maxLength = Math.max(current.length, ...all.map(parts => parts.length));
  const diffIndices = new Set<number>();
  for (let i = 0; i < maxLength; i++) {
    if (new Set(all.map(parts => parts[i] || '')).size > 1) diffIndices.add(i);
  }

  return (
    <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-1 font-mono" title={path}>
      {current.map((part, index) => (
        <span key={index}>
          {index > 0 && <span className="text-gray-400"> / </span>}
          <span className={diffIndices.has(index)
            ? 'bg-yellow-100 dark:bg-yellow-900/40 text-yellow-700 dark:text-yellow-300 rounded px-0.5'
            : ''}>
            {part}
          </span>
        </span>
      ))}
    </p>
  );
}

function resolveRetainedId(group: DuplicateGroup, retainedByGroup: Record<string, string>): string {
  const saved = retainedByGroup[group.key];
  return saved && group.items.some(item => item.id === saved)
    ? saved
    : (group.items[0]?.id ?? '');
}

function isCrossFolderGroup(group: DuplicateGroup): boolean {
  return new Set(group.items.map(item => item.parentId || item.path)).size > 1;
}

function formatAddedTime(timestamp?: number): string {
  const t = getTranslator();
  if (!timestamp) return t('duplicates.unknownAddedTime');
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return t('duplicates.unknownAddedTime');
  return t('duplicates.addedOn', { date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` });
}

export function DuplicateList({
  duplicates,
  matchMode,
  onMatchModeChange,
  onDelete
}: DuplicateListProps) {
  const { t } = useI18n();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [retainedByGroup, setRetainedByGroup] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyCrossFolder, setOnlyCrossFolder] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  const stats = useMemo(() => ({
    itemCount: duplicates.reduce((sum, group) => sum + group.items.length, 0),
    removable: duplicates.reduce((sum, group) => sum + Math.max(0, group.items.length - 1), 0),
    crossFolder: duplicates.filter(isCrossFolderGroup).length
  }), [duplicates]);

  const allIds = useMemo(
    () => new Set(duplicates.flatMap(group => group.items.map(item => item.id))),
    [duplicates]
  );
  // 切换匹配模式或删除后，自动丢弃已不属于任何重复组的选择
  const validSelectedIds = useMemo(
    () => Array.from(selectedIds).filter(id => allIds.has(id)),
    [selectedIds, allIds]
  );

  const visibleGroups = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return duplicates.filter(group => {
      if (onlyCrossFolder && !isCrossFolderGroup(group)) return false;
      if (!keyword) return true;
      return group.title.toLowerCase().includes(keyword)
        || group.url.toLowerCase().includes(keyword)
        || group.items.some(item =>
          item.title.toLowerCase().includes(keyword)
          || item.url.toLowerCase().includes(keyword)
          || item.path.toLowerCase().includes(keyword));
    });
  }, [duplicates, query, onlyCrossFolder]);

  // 「每组保留一个」时所有{t('duplicates.deletable')}的项；保留项可由用户逐组指定
  const redundantIds = useMemo(
    () => duplicates.flatMap(group => {
      const retainedId = resolveRetainedId(group, retainedByGroup);
      return group.items.filter(item => item.id !== retainedId).map(item => item.id);
    }),
    [duplicates, retainedByGroup]
  );

  const validSelectedSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);
  const visibleIds = useMemo(
    () => visibleGroups.flatMap(group => group.items.map(item => item.id)),
    [visibleGroups]
  );
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => validSelectedSet.has(id));

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (isDeleting || visibleIds.length === 0) return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleIds.forEach(id => next.delete(id));
      else visibleIds.forEach(id => next.add(id));
      return next;
    });
  };

  const toggleGroupSelection = (group: DuplicateGroup) => {
    if (isDeleting) return;
    const ids = group.items.map(item => item.id);
    const allSelected = ids.every(id => validSelectedSet.has(id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allSelected) ids.forEach(id => next.delete(id));
      else ids.forEach(id => next.add(id));
      return next;
    });
  };

  const toggleGroupCollapse = (key: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const requestDelete = (ids: string[], label: string) => {
    if (isDeleting || ids.length === 0) return;
    setPendingDelete({ ids, label });
    setActionError(null);
    setSuccessMessage(null);
  };

  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    setIsDeleting(true);
    setActionError(null);
    setSuccessMessage(null);
    try {
      await onDelete(target.ids);
      // 只移除已删除项，保留用户对其余条目的勾选
      setSelectedIds(prev => {
        const next = new Set(prev);
        target.ids.forEach(id => next.delete(id));
        return next;
      });
      setSuccessMessage(t('duplicates.deletedCount', { count: target.ids.length }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('duplicates.deleteFailedKept'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleKeepOne = (group: DuplicateGroup) => {
    const retainedId = resolveRetainedId(group, retainedByGroup);
    const ids = group.items.filter(item => item.id !== retainedId).map(item => item.id);
    const retainedTitle = group.items.find(item => item.id === retainedId)?.title || t('duplicates.firstBookmark');
    requestDelete(ids, t('duplicates.deleteGroupDesc', { title: group.title, count: ids.length, retained: retainedTitle }));
  };

  const currentModeLabel = t(matchModeOptions.find(option => option.value === matchMode)?.labelKey ?? 'duplicates.exact');

  return (
    <div className="space-y-5">
      {/* 匹配规则 */}
      <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Settings2 size={18} className="text-gray-500" />
          <h3 className="font-semibold text-gray-900 dark:text-white">{t('duplicates.ruleTitle')}</h3>
          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">{t('duplicates.currentMode')} {currentModeLabel}</span>
        </div>
        <div className="grid gap-2 lg:grid-cols-3">
          {matchModeOptions.map(option => (
            <label
              key={option.value}
              className={`flex items-start gap-2.5 p-3 rounded-lg cursor-pointer transition-colors ${
                matchMode === option.value
                  ? 'bg-blue-50 dark:bg-blue-900/20 border border-blue-300 dark:border-blue-700'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-700/40 border border-transparent'
              }`}
            >
              <input
                type="radio"
                name="matchMode"
                value={option.value}
                checked={matchMode === option.value}
                onChange={() => onMatchModeChange(option.value)}
                className="mt-1 w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{t(option.labelKey)}</span>
                  <span className={`text-[11px] px-1.5 py-0.5 rounded ${option.hintClass}`}>{t(option.hintKey)}</span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">{t(option.descKey)}</p>
              </div>
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400 flex items-start gap-1.5">
          <Info size={14} className="mt-0.5 flex-shrink-0" />
          {t('duplicates.normalizeNote')}
          {t('duplicates.irreversibleNote')}
        </p>
      </section>

      {duplicates.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 text-center py-16">
          <div className="w-20 h-20 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={40} className="text-green-500" />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">{t('duplicates.noDupTitle')}</h3>
          <p className="text-gray-500 dark:text-gray-400">{t('duplicates.noDupDesc')}</p>
        </div>
      ) : (
        <>
          {/* 汇总与批量操作 */}
          <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600 dark:text-gray-300">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>{t('duplicates.foundSummary', { groups: duplicates.length })}</span>
                <span>{t('duplicates.totalSummary', { count: stats.itemCount })}</span>
                <span>{t('duplicates.cleanableSummary', { count: stats.removable })}</span>
                <span>{t('duplicates.crossFolderSummary', { groups: stats.crossFolder })}</span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={onlyCrossFolder}
                  onChange={event => setOnlyCrossFolder(event.target.checked)}
                  className={CHECKBOX_STYLE}
                />
                {t('duplicates.onlyCross')}
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder={t('duplicates.searchPlaceholder')}
                  className="w-full pl-9 pr-8 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                {query && (
                  <button
                    onClick={() => setQuery('')}
                    aria-label={t('duplicates.clearSearch')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                onClick={toggleSelectAllVisible}
                disabled={isDeleting || visibleIds.length === 0}
                className={`px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 ${DISABLED_STYLE}`}
              >
                {allVisibleSelected ? t('merge.filter.deselectAll') : t('duplicates.selectAllCurrent')}
              </button>
              <button
                onClick={() => setSelectedIds(new Set(redundantIds))}
                disabled={isDeleting || redundantIds.length === 0}
                title={t('duplicates.keepOneHint')}
                className={`px-3 py-2 text-sm rounded-lg border border-orange-300 dark:border-orange-700 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-900/20 ${DISABLED_STYLE}`}
              >
                {t('duplicates.selectRedundant', { count: redundantIds.length })}
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                disabled={isDeleting || validSelectedIds.length === 0}
                className={`px-3 py-2 text-sm rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 ${DISABLED_STYLE}`}
              >
                {t('merge.filter.clearSelection')}
              </button>
              <button
                onClick={() => requestDelete(validSelectedIds, t('duplicates.selectedCount', { count: validSelectedIds.length }))}
                disabled={isDeleting || validSelectedIds.length === 0}
                className={`px-4 py-2 text-sm rounded-lg bg-red-600 enabled:hover:bg-red-700 text-white flex items-center gap-2 ${DISABLED_STYLE}`}
              >
                <Trash2 size={16} />
                {t('duplicates.deleteSelected', { count: validSelectedIds.length })}
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
              {t('duplicates.selectionSummary', { selected: validSelectedIds.length, shown: visibleGroups.length, total: duplicates.length })}
            </p>
          </section>

          {visibleGroups.length === 0 ? (
            <div className="text-center py-12 text-sm text-gray-500 dark:text-gray-400">
              {t('duplicates.noFilteredGroups')}
            </div>
          ) : (
            <div className="space-y-4">
              {visibleGroups.map((group, groupIndex) => {
                const retainedId = resolveRetainedId(group, retainedByGroup);
                const crossFolder = isCrossFolderGroup(group);
                const collapsed = collapsedGroups.has(group.key);
                const groupIds = group.items.map(item => item.id);
                const selectedInGroup = groupIds.filter(id => validSelectedSet.has(id)).length;
                const allGroupSelected = groupIds.every(id => validSelectedSet.has(id));

                return (
                  <div key={group.key} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <div className="px-4 py-3 bg-gradient-to-r from-orange-50 to-red-50 dark:from-orange-900/20 dark:to-red-900/20 border-b border-gray-100 dark:border-gray-700">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={allGroupSelected}
                          onChange={() => toggleGroupSelection(group)}
                          disabled={isDeleting}
                          title={t('duplicates.groupToggle')}
                          className={`${CHECKBOX_STYLE} mt-1.5`}
                        />
                        <button
                          onClick={() => toggleGroupCollapse(group.key)}
                          aria-label={collapsed ? t('duplicates.expandGroup') : t('duplicates.collapseGroup')}
                          className="mt-1 p-1 text-gray-500 hover:bg-white/60 dark:hover:bg-gray-700 rounded"
                        >
                          {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                        </button>
                        <div className="w-9 h-9 bg-orange-100 dark:bg-orange-900/40 rounded-lg flex items-center justify-center flex-shrink-0">
                          <Copy size={18} className="text-orange-600 dark:text-orange-300" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs text-gray-400">#{groupIndex + 1}</span>
                            <h4 className="font-medium text-gray-900 dark:text-white truncate" title={group.title}>
                              {group.title || t('validator.untitled')}
                            </h4>
                            <span className="px-2 py-0.5 bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300 text-xs rounded-full">
                              {t('duplicates.groupItemsSummary', { count: group.items.length, selected: selectedInGroup })}
                            </span>
                            {crossFolder ? (
                              <span className="flex items-center gap-1 text-xs text-yellow-700 dark:text-yellow-300">
                                <ShieldAlert size={13} /> {t('duplicates.crossFolderNote')}
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-300">
                                <ShieldCheck size={13} /> {t('duplicates.sameFolder')}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-1" title={group.url}>
                            {t('duplicates.representativeUrl', { url: safeDecodeURIComponent(group.url) })}
                          </p>
                          <p className="text-[11px] text-gray-400 dark:text-gray-500 truncate mt-0.5 font-mono" title={group.key}>
                            {t('duplicates.matchBasis', { key: group.key })}
                          </p>
                        </div>
                        <button
                          onClick={() => handleKeepOne(group)}
                          disabled={isDeleting || group.items.length < 2}
                          className={`flex-shrink-0 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-white/80 dark:bg-gray-800/80 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 ${DISABLED_STYLE}`}
                        >
                          {t('duplicates.keepOneDeleteRest', { count: Math.max(0, group.items.length - 1) })}
                        </button>
                      </div>
                    </div>

                    {collapsed ? (
                      <button
                        onClick={() => toggleGroupCollapse(group.key)}
                        className="w-full px-4 py-2 text-left text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/40"
                      >
                        {t('duplicates.collapsedNote', { count: group.items.length })}
                      </button>
                    ) : (
                      <div className="divide-y divide-gray-100 dark:divide-gray-700">
                        {group.items.map((item, itemIndex) => {
                          const retained = item.id === retainedId;
                          return (
                            <div
                              key={item.id}
                              className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                                retained
                                  ? 'bg-green-50/70 dark:bg-green-900/10'
                                  : 'hover:bg-gray-50 dark:hover:bg-gray-700/30'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={validSelectedSet.has(item.id)}
                                onChange={() => toggleSelection(item.id)}
                                disabled={isDeleting}
                                className={`${CHECKBOX_STYLE} mt-1`}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs text-gray-400">#{itemIndex + 1}</span>
                                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                                    {item.title || t('validator.untitled')}
                                  </p>
                                  {retained ? (
                                    <span className="flex items-center gap-1 px-1.5 py-0.5 text-[11px] rounded bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300">
                                      <Star size={11} /> {t('duplicates.willKeep')}
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 text-[11px] rounded bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400">
                                      {t('duplicates.deletable')}
                                    </span>
                                  )}
                                </div>
                                <HighlightedUrlWithDiff url={item.url} groupUrls={group.items.map(i => i.url)} />
                                <HighlightedPath path={item.path} groupPaths={group.items.map(i => i.path)} />
                                <div className="flex items-center gap-3 mt-1 flex-wrap">
                                  <span className="text-[11px] text-gray-400">{formatAddedTime(item.dateAdded)}</span>
                                  {!retained && (
                                    <button
                                      onClick={() => setRetainedByGroup(prev => ({ ...prev, [group.key]: item.id }))}
                                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                                    >
                                      {t('duplicates.setAsRetained')}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 flex-shrink-0">
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={t('common.visitLink')}
                                  className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg"
                                >
                                  <ExternalLink size={16} />
                                </a>
                                <button
                                  onClick={() => requestDelete([item.id], t('duplicates.quotedTitle', { title: item.title || t('duplicates.thisBookmark') }))}
                                  disabled={isDeleting}
                                  title={t('duplicates.deleteOneTitle')}
                                  className={`p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg ${DISABLED_STYLE}`}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <ConfirmDeleteDialog
        open={Boolean(pendingDelete)}
        title={(pendingDelete?.ids.length ?? 0) > 1 ? t('duplicates.batchDeleteTitle') : t('duplicates.deleteTitle')}
        description={t('duplicates.deleteConfirmCount', { target: pendingDelete?.label || t('duplicates.thisBookmark'), count: pendingDelete?.ids.length ?? 0 })}
        warning={t('duplicates.deleteWarning')}
        isDeleting={isDeleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ActionErrorToast message={actionError} onDismiss={() => setActionError(null)} />
      <ActionSuccessToast message={successMessage} onDismiss={() => setSuccessMessage(null)} />
    </div>
  );
}
