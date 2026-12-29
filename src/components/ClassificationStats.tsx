import { useMemo, useState } from 'react';
import { getTranslator } from '../i18n';
import { useI18n } from '../hooks/useI18n';
import {
  Globe,
  Clock,
  ChevronDown,
  ChevronRight,
  Search,
  X,
  Info,
  TrendingUp,
  Layers
} from 'lucide-react';
import type { BookmarkNode, ClassificationStats as ClassificationStatsData } from '../types';
import { buildClassificationStats } from '../utils/bookmarkHelpers';

interface ClassificationStatsProps {
  bookmarks: BookmarkNode[];
}

type TimeKey = 'recent' | 'medium' | 'older' | 'unknown';

const TIME_META: Record<TimeKey, { labelKey: string; bar: string; dot: string }> = {
  recent: { labelKey: 'classification.bucketRecent', bar: 'bg-blue-500', dot: 'bg-blue-500' },
  medium: { labelKey: 'classification.bucketD31_90', bar: 'bg-purple-500', dot: 'bg-purple-500' },
  older: { labelKey: 'classification.bucketOver90', bar: 'bg-amber-500', dot: 'bg-amber-500' },
  unknown: { labelKey: 'classification.bucketUnknown', bar: 'bg-gray-400', dot: 'bg-gray-400' }
};

function timeMeta(key: string) {
  return TIME_META[key as TimeKey] ?? TIME_META.unknown;
}

function sharePercent(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 100) : 0;
}

/** 基于统计结果生成简短结论，帮助用户理解结构而不需要自己算 */
function buildInsights(stats: ClassificationStatsData): string[] {
  const t = getTranslator();
  const insights: string[] = [];
  const { domain, site, time, totalBookmarks } = stats;

  if (domain.totalGroups > 0) {
    const singletonShare = sharePercent(domain.singletonGroups, domain.totalGroups);
    insights.push(
      singletonShare >= 50
        ? t('classification.insightLongTail', { total: domain.totalGroups, singleton: domain.singletonGroups, share: singletonShare })
        : t('classification.insightTail', { total: domain.totalGroups, singleton: domain.singletonGroups })
    );
  }

  if (domain.topShare > 0) {
    insights.push(t('classification.insightTop', { count: domain.top.length, share: domain.topShare }));
  }

  if (site.totalGroups > domain.totalGroups) {
    const average = (site.totalGroups / Math.max(1, domain.totalGroups)).toFixed(1);
    insights.push(t('classification.insightSpread', { count: average }));
  }

  if (totalBookmarks > 0) {
    const recentCount = time.buckets.find(bucket => bucket.key === 'recent')?.count ?? 0;
    insights.push(t('classification.insightRecent', { count: recentCount, share: sharePercent(recentCount, totalBookmarks) }));
  }

  return insights.slice(0, 3);
}

/**
 * 概览页的「归类结构」统计模块。
 * 只读展示主域名、完整站点与添加时间三个维度，不提供任何执行或写入入口。
 */
export function ClassificationStats({ bookmarks }: ClassificationStatsProps) {
  const { t } = useI18n();
  const [dimension, setDimension] = useState<'domain' | 'site'>('domain');
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(60);
  const [expandedDomain, setExpandedDomain] = useState<string | null>(null);

  const stats = useMemo(() => buildClassificationStats(bookmarks), [bookmarks]);
  const insights = useMemo(() => buildInsights(stats), [stats]);
  const maxMonthly = useMemo(
    () => Math.max(0, ...stats.time.monthly.map(item => item.count)),
    [stats]
  );

  const current = dimension === 'domain' ? stats.domain : stats.site;
  const maxTopCount = current.top[0]?.count ?? 0;

  const filteredAll = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return current.all;
    return current.all.filter(item => item.key.toLowerCase().includes(keyword));
  }, [current.all, query]);
  const visibleAll = filteredAll.slice(0, limit);

  const switchDimension = (next: 'domain' | 'site') => {
    setDimension(next);
    setShowAll(false);
    setQuery('');
    setLimit(60);
    setExpandedDomain(null);
  };

  if (stats.totalBookmarks === 0) {
    return (
      <section>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">{t('classification.structureTitle')}</h3>
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 text-center py-12">
          <Globe size={32} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
          <p className="text-sm text-gray-500 dark:text-gray-400">{t('classification.noData')}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('classification.structureTitle')}</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          {t('classification.subtitle')}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* 域名分布 */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-gray-700">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                <Globe size={18} className="text-blue-600 dark:text-blue-300" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{t('classification.domainDistTitle')}</h4>
                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                  {t('classification.overviewSummary', { domains: stats.domain.totalGroups, sites: stats.site.totalGroups })}
                </p>
              </div>
            </div>
            <div
              role="group"
              aria-label={t('classification.dimTitle')}
              className="inline-flex flex-shrink-0 rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-100 dark:bg-gray-900 p-0.5"
            >
              <button
                type="button"
                onClick={() => switchDimension('domain')}
                aria-pressed={dimension === 'domain'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  dimension === 'domain'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {t('classification.colDomainName')}
              </button>
              <button
                type="button"
                onClick={() => switchDimension('site')}
                aria-pressed={dimension === 'site'}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  dimension === 'site'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {t('classification.colFullSite')}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {current.top.map((item, index) => {
              const children = dimension === 'domain' ? stats.domainChildren[item.key] : undefined;
              const expandable = Boolean(children && children.length > 0);
              const expanded = expandedDomain === item.key;
              return (
                <div key={item.key}>
                  <button
                    type="button"
                    onClick={() => expandable && setExpandedDomain(expanded ? null : item.key)}
                    disabled={!expandable}
                    title={expandable ? t('classification.siteDistHint') : item.key}
                    className={`w-full text-left ${expandable ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <span className="flex items-center gap-1 min-w-0 text-gray-700 dark:text-gray-200">
                        <span className="w-4 flex-shrink-0 text-[10px] text-gray-400 tabular-nums">{index + 1}</span>
                        <span className="truncate">{item.key}</span>
                        {expandable && (
                          expanded
                            ? <ChevronDown size={12} className="flex-shrink-0 text-gray-400" />
                            : <ChevronRight size={12} className="flex-shrink-0 text-gray-400" />
                        )}
                      </span>
                      <span className="flex-shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                        {item.count} · {sharePercent(item.count, stats.totalBookmarks)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${dimension === 'domain' ? 'bg-blue-500' : 'bg-purple-500'}`}
                        style={{ width: `${maxTopCount > 0 ? (item.count / maxTopCount) * 100 : 0}%` }}
                      />
                    </div>
                  </button>

                  {expanded && children && (
                    <div className="mt-2 ml-4 pl-3 border-l border-dashed border-gray-200 dark:border-gray-600 space-y-1">
                      {children.map(child => (
                        <div
                          key={child.key}
                          className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400"
                        >
                          <span className="truncate" title={child.key}>{child.key}</span>
                          <span className="flex-shrink-0 tabular-nums">{child.count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2 text-xs">
            <span className="text-gray-500 dark:text-gray-400">
              {current.restGroups > 0
                ? t('classification.restGroups', { groups: current.restGroups, type: dimension === 'domain' ? t('classification.typeDomain') : t('classification.typeSite'), count: current.restBookmarks })
                : t('classification.allShown')}
            </span>
            {current.restGroups > 0 && (
              <button
                type="button"
                onClick={() => setShowAll(prev => !prev)}
                className="flex-shrink-0 text-blue-600 dark:text-blue-400 hover:underline"
              >
                {showAll ? t('classification.collapse') : t('classification.viewAll')}
              </button>
            )}
          </div>

          {showAll && (
            <div className="mt-3 space-y-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={query}
                  onChange={event => {
                    setQuery(event.target.value);
                    setLimit(60);
                  }}
                  placeholder={dimension === 'domain' ? t('classification.searchDomain') : t('classification.searchSite')}
                  className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label={t('classification.clearSearch')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700">
                {visibleAll.map(item => (
                  <div key={item.key} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span className="truncate text-gray-700 dark:text-gray-200" title={item.key}>{item.key}</span>
                    <span className="flex-shrink-0 tabular-nums text-gray-500 dark:text-gray-400">{item.count}</span>
                  </div>
                ))}
                {filteredAll.length === 0 && (
                  <p className="py-6 text-center text-xs text-gray-400">{t('classification.noMatch')}</p>
                )}
              </div>

              {visibleAll.length < filteredAll.length && (
                <button
                  type="button"
                  onClick={() => setLimit(value => value + 60)}
                  className="w-full py-1.5 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {t('classification.showMore', { shown: visibleAll.length, total: filteredAll.length })}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 添加时间分布 */}
        <div className="flex h-full min-h-0 flex-col bg-white dark:bg-gray-800 rounded-2xl p-5 shadow-sm border border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-2 mb-4 flex-shrink-0">
            <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center">
              <Clock size={18} className="text-purple-600 dark:text-purple-300" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{t('classification.timeDistTitle')}</h4>
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('classification.timeDistDesc')}</p>
            </div>
          </div>

          <div className="h-3 w-full flex flex-shrink-0 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700 mb-3">
            {stats.time.buckets.filter(bucket => bucket.count > 0).map(bucket => (
              <div
                key={bucket.key}
                className={timeMeta(bucket.key).bar}
                style={{ width: `${bucket.share}%` }}
                title={t('classification.bucketCount', { label: t(timeMeta(bucket.key).labelKey), count: bucket.count })}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-2 mb-4 flex-shrink-0">
            {stats.time.buckets.map(bucket => (
              <div key={bucket.key} className="flex items-center gap-1.5 text-xs">
                <span className={`w-2 h-2 flex-shrink-0 rounded-full ${timeMeta(bucket.key).dot}`} />
                <span className="truncate text-gray-500 dark:text-gray-400">{t(timeMeta(bucket.key).labelKey)}</span>
                <span className="ml-auto tabular-nums text-gray-700 dark:text-gray-200">{bucket.count}</span>
                <span className="w-8 text-right tabular-nums text-gray-400">{bucket.share}%</span>
              </div>
            ))}
          </div>

          {/* 最近 12 个月新增：占据卡片剩余高度 */}
          <div className="flex flex-1 min-h-0 flex-col pt-3 border-t border-gray-100 dark:border-gray-700">
            <div className="flex items-center gap-1.5 mb-2 flex-shrink-0">
              <TrendingUp size={13} className="text-gray-400" />
              <span className="text-xs text-gray-500 dark:text-gray-400">{t('classification.recent12')}</span>
              <span className="ml-auto text-[11px] text-gray-400">{t('classification.peak', { count: maxMonthly })}</span>
            </div>

            {/* 绘图区：flex-1 撑满可用高度；min-h 为单列布局兜底；pt-4 给最高柱的数值标签留位 */}
            <div className="relative flex-1 min-h-[5rem] pt-4">
              <div className="flex h-full items-end gap-1">
                {stats.time.monthly.map(item => {
                  const barHeight = `${(maxMonthly > 0 ? Math.max(3, (item.count / maxMonthly) * 100) : 3).toFixed(2)}%`;
                  return (
                    <div
                      key={item.month}
                      className="relative h-full flex-1 min-w-0"
                      title={t('classification.monthCount', { month: item.month, count: item.count })}
                    >
                      {item.count > 0 && (
                        <span
                          className="absolute inset-x-0 text-center text-[9px] leading-none tabular-nums text-gray-400"
                          style={{ bottom: `calc(${barHeight} + 3px)` }}
                        >
                          {item.count}
                        </span>
                      )}
                      <div
                        className="absolute inset-x-0 bottom-0 rounded-t bg-blue-500/80 dark:bg-blue-400/70"
                        style={{ height: barHeight }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-1 mt-1 flex-shrink-0">
              {stats.time.monthly.map(item => (
                <span
                  key={item.month}
                  title={t('classification.monthCount', { month: item.month, count: item.count })}
                  className="flex-1 min-w-0 text-center text-[9px] leading-none tabular-nums whitespace-nowrap text-gray-400"
                >
                  {item.month}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {insights.length > 0 && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 p-3">
          <div className="flex items-center gap-1.5 mb-2">
            <Layers size={14} className="text-blue-500" />
            <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{t('classification.insightTitle')}</span>
            <Info size={12} className="text-gray-400" />
          </div>
          <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {insights.map(text => (
              <li key={text} className="flex gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                <span className="flex-shrink-0 text-gray-300 dark:text-gray-600">•</span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
