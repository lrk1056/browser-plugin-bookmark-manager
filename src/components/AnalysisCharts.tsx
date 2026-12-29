import { useMemo } from 'react';
import { useI18n } from '../hooks/useI18n';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
import { Bookmark, Folder, Layers, TrendingUp, Clock, Globe } from 'lucide-react';
import type { BookmarkNode, BookmarkProfile } from '../types';

interface AnalysisChartsProps {
  bookmarks: BookmarkNode[];
}

// 颜色配置
const COLORS = ['#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#6366f1', '#ef4444', '#14b8a6'];

export function AnalysisCharts({ bookmarks }: AnalysisChartsProps) {
  const { t } = useI18n();
  // 生成书签画像数据
  const profile = useMemo((): BookmarkProfile => {
    let totalBookmarks = 0;
    let totalFolders = 0;
    let maxDepth = 0;
    let totalDepth = 0;
    const domainCounts = new Map<string, number>();
    const recentBookmarks: Array<{ id: string; title: string; url: string; dateAdded: number }> = [];
    const monthlyData = new Map<string, number>();

    const traverse = (nodes: BookmarkNode[], depth: number) => {
      if (depth > maxDepth) maxDepth = depth;

      nodes.forEach((node) => {
        if (node.url) {
          totalBookmarks++;
          totalDepth += depth;

          // 记录最近的书签（最多10个）
          if (node.dateAdded) {
            recentBookmarks.push({
              id: node.id,
              title: node.title,
              url: node.url,
              dateAdded: node.dateAdded
            });
          }

          // 统计月份数据
          if (node.dateAdded) {
            const date = new Date(node.dateAdded);
            const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            monthlyData.set(monthKey, (monthlyData.get(monthKey) || 0) + 1);
          }

          // 统计域名
          try {
            const urlObj = new URL(node.url);
            const domain = urlObj.hostname;
            domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
          } catch {
            // 忽略无效URL
          }
        } else {
          totalFolders++;
        }

        if (node.children) {
          traverse(node.children, depth + 1);
        }
      });
    };

    traverse(bookmarks, 0);

    // 排序并限制最近书签数量
    recentBookmarks.sort((a, b) => b.dateAdded - a.dateAdded);

    // 生成域名分布（取前8个）
    const sortedDomains = Array.from(domainCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, value]) => ({ name, value }));

    // 生成月度增长数据（最近12个月）
    const sortedMonths = Array.from(monthlyData.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([month, count]) => ({ month, count }));

    return {
      totalCount: totalBookmarks + totalFolders,
      folderCount: totalFolders,
      maxDepth,
      avgDepth: totalBookmarks > 0 ? Math.round(totalDepth / totalBookmarks) : 0,
      totalBookmarks,
      totalFolders,
      domainDistribution: sortedDomains,
      recentBookmarks: recentBookmarks.slice(0, 10),
      monthlyGrowth: sortedMonths
    };
  }, [bookmarks]);

  // 格式化日期
  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-8">
      {/* 概览卡片 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
              <Bookmark size={20} className="text-blue-600" />
            </div>
            <span className="text-sm text-gray-500">{t('analysis.totalBookmarks')}</span>
          </div>
          <p className="text-2xl font-bold text-gray-900">{profile.totalBookmarks.toLocaleString()}</p>
        </div>

        <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
              <Folder size={20} className="text-purple-600" />
            </div>
            <span className="text-sm text-gray-500">{t('analysis.folderCount')}</span>
          </div>
          <p className="text-2xl font-bold text-gray-900">{profile.totalFolders.toLocaleString()}</p>
        </div>

        <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
              <Layers size={20} className="text-green-600" />
            </div>
            <span className="text-sm text-gray-500">{t('analysis.maxDepth')}</span>
          </div>
          <p className="text-2xl font-bold text-gray-900">{profile.maxDepth} {t('analysis.depthUnit')}</p>
        </div>

        <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center">
              <TrendingUp size={20} className="text-orange-600" />
            </div>
            <span className="text-sm text-gray-500">{t('analysis.avgDepth')}</span>
          </div>
          <p className="text-2xl font-bold text-gray-900">{profile.avgDepth} {t('analysis.depthUnit')}</p>
        </div>
      </div>

      {/* 图表区域 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 域名分布饼图 */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <Globe size={20} className="text-blue-600" />
            <h3 className="font-semibold text-gray-900">{t('analysis.domainTop8')}</h3>
          </div>
          <div className="h-[300px]">
            {profile.domainDistribution.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={profile.domainDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={100}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {profile.domainDistribution.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-400">
                {t('common.noData')}
              </div>
            )}
          </div>
        </div>

        {/* 月度增长柱状图 */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <TrendingUp size={20} className="text-purple-600" />
            <h3 className="font-semibold text-gray-900">{t('analysis.monthlyTrend')}</h3>
          </div>
          <div className="h-[300px]">
            {profile.monthlyGrowth.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={profile.monthlyGrowth}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-400">
                {t('common.noData')}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 最近添加的书签 */}
      <div className="bg-white rounded-xl p-6 border border-gray-200 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <Clock size={20} className="text-green-600" />
          <h3 className="font-semibold text-gray-900">{t('analysis.recentBookmarks')}</h3>
        </div>
        {profile.recentBookmarks.length > 0 ? (
          <div className="divide-y divide-gray-100">
            {profile.recentBookmarks.map((bookmark) => (
              <div key={bookmark.id} className="py-4 flex items-center gap-4">
                <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Bookmark size={16} className="text-blue-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-sm font-medium text-gray-900 truncate">{bookmark.title}</h4>
                  <a
                    href={bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline truncate block"
                  >
                    {bookmark.url}
                  </a>
                </div>
                <span className="text-xs text-gray-400 flex-shrink-0">
                  {formatDate(bookmark.dateAdded)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-gray-400">
            {t('common.noData')}
          </div>
        )}
      </div>
    </div>
  );
}
