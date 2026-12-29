import {
  LayoutDashboard,
  Copy,
  FolderOpen,
  BarChart3,
  List,
  Shield,
  Link2,
  GitMerge,
  Settings,
  Cloud,
  type LucideIcon
} from 'lucide-react';
import type { NavItem } from '../types';
import { useI18n } from '../hooks/useI18n';

interface SidebarProps {
  activeItem: NavItem;
  onItemClick: (item: NavItem) => void;
  stats: {
    totalBookmarks: number;
    duplicateCount: number;
    emptyFolderCount: number;
  };
  collapsed?: boolean;
  logo?: string;
}

interface NavItemConfig {
  id: NavItem;
  labelKey: string;
  icon: LucideIcon;
  badge?: number;
}

export function Sidebar({ activeItem, onItemClick, stats, collapsed = false, logo = 'icon48' }: SidebarProps) {
  const { t } = useI18n();

  const navItems: NavItemConfig[] = [
    { id: 'overview', labelKey: 'nav.overview', icon: LayoutDashboard },
    { id: 'list', labelKey: 'nav.list', icon: List },
    { id: 'duplicates', labelKey: 'nav.duplicates', icon: Copy, badge: stats.duplicateCount },
    { id: 'empty', labelKey: 'nav.empty', icon: FolderOpen, badge: stats.emptyFolderCount },
    { id: 'validator', labelKey: 'nav.validator', icon: Link2 },
    { id: 'merge', labelKey: 'nav.merge', icon: GitMerge },
    { id: 'sync', labelKey: 'nav.sync', icon: Cloud },
    { id: 'analysis', labelKey: 'nav.analysis', icon: BarChart3 },
    { id: 'privacy', labelKey: 'nav.privacy', icon: Shield },
    { id: 'settings', labelKey: 'nav.settings', icon: Settings }
  ];

  // 获取 logo 图片路径
  const getLogoSrc = () => {
    // 处理 logos 目录的 logo (logo1, logo2, ... logo18)
    if (logo.startsWith('logo')) {
      const num = logo.replace('logo', '');
      return `/logos/${num}.png`;
    }
    // 处理 SVG 图标
    if (logo === 'icon.svg') {
      return '/icons/icon.svg';
    }
    // 兼容旧版 icons 目录格式
    return `/icons/${logo}.png`;
  };

  return (
    <div className="h-full flex flex-col">
      {/* Logo */}
      <div className="border-b border-gray-200 dark:border-gray-700 p-4 flex items-center justify-center h-16 flex-shrink-0">
        <div className="flex items-center gap-3 overflow-hidden">
          <img
            src={getLogoSrc()}
            alt={t('app.name')}
            className="w-10 h-10 rounded-xl shadow-lg flex-shrink-0"
            onError={(e) => {
              (e.target as HTMLImageElement).src = '/logos/1.png';
            }}
          />
          <div
            className={`flex flex-col transition-all duration-300 ease-in-out ${
              collapsed ? 'w-0 opacity-0 overflow-hidden' : 'w-auto opacity-100'
            }`}
          >
            <h1 className="font-bold text-gray-900 dark:text-white text-base whitespace-nowrap">{t('app.name')}</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">{t('app.tagline')}</p>
          </div>
        </div>
      </div>

      {/* 导航菜单 */}
      <nav className="flex-1 p-3 space-y-1 overflow-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeItem === item.id;
          const label = t(item.labelKey);

          return (
            <button
              key={item.id}
              onClick={() => onItemClick(item.id)}
              title={collapsed ? label : undefined}
              className={`w-full flex items-center rounded-xl transition-all duration-300 ease-in-out relative overflow-hidden ${
                collapsed ? 'justify-center p-3' : 'px-4 py-3 gap-3'
              } ${
                isActive
                  ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-md'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
            >
              <Icon size={20} className="flex-shrink-0" />
              <span
                className={`font-medium text-left whitespace-nowrap transition-all duration-300 ease-in-out ${
                  collapsed ? 'w-0 opacity-0 overflow-hidden' : 'flex-1 opacity-100'
                }`}
              >
                {label}
              </span>
              {!collapsed && item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`px-2 py-0.5 text-xs rounded-full flex-shrink-0 transition-all duration-300 ${
                    isActive ? 'bg-white/20 text-white' : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'
                  }`}
                >
                  {item.badge}
                </span>
              )}
              {collapsed && item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-4 h-4 flex items-center justify-center text-[10px] rounded-full ${
                    isActive ? 'bg-white text-blue-600' : 'bg-red-500 text-white'
                  }`}
                >
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 底部信息 */}
      <div className="border-t border-gray-200 dark:border-gray-700 p-4 flex-shrink-0">
        <div className="bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 rounded-xl overflow-hidden">
          <div
            className={`transition-all duration-300 ease-in-out ${
              collapsed ? 'p-2 text-center' : 'p-4'
            }`}
          >
            <p
              className={`text-sm text-gray-600 dark:text-gray-400 mb-2 whitespace-nowrap transition-all duration-300 ${
                collapsed ? 'h-0 opacity-0 overflow-hidden mb-0' : 'h-auto opacity-100'
              }`}
            >
              {t('overview.totalBookmarksNow')}
            </p>
            <p
              className={`font-bold text-gray-900 dark:text-white whitespace-nowrap transition-all duration-300 ${
                collapsed ? 'text-base' : 'text-2xl'
              }`}
            >
              {stats.totalBookmarks.toLocaleString()}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}