import { type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

interface LayoutProps {
  children: ReactNode;
  sidebar?: ReactNode;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export function Layout({ children, sidebar, sidebarCollapsed = false, onToggleSidebar }: LayoutProps) {
  const { t } = useI18n();
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex">
      {/* 侧边栏 */}
      {sidebar && (
        <aside
          className={`bg-white dark:bg-gray-800 shadow-lg flex-shrink-0 transition-all duration-300 ease-in-out relative ${
            sidebarCollapsed ? 'w-20' : 'w-56'
          }`}
        >
          {sidebar}

          {/* 折叠/展开按钮 */}
          <button
            onClick={onToggleSidebar}
            className="absolute -right-3 top-1/2 transform -translate-y-1/2 w-6 h-12 bg-white dark:bg-gray-800 shadow-md border border-gray-200 dark:border-gray-700 rounded-full flex items-center justify-center hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors z-10"
            title={sidebarCollapsed ? t('common.expandSidebar') : t('common.collapseSidebar')}
          >
            {sidebarCollapsed ? (
              <ChevronRight size={14} className="text-gray-600 dark:text-gray-400" />
            ) : (
              <ChevronLeft size={14} className="text-gray-600 dark:text-gray-400" />
            )}
          </button>
        </aside>
      )}

      {/* 主内容区 */}
      <main className="flex-1 overflow-auto h-screen">
        <div className="h-full max-w-7xl mx-auto px-6 py-8 flex flex-col">
          {children}
        </div>
      </main>
    </div>
  );
}