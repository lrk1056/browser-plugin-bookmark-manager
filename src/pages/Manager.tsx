import { useState, useMemo } from 'react';
import {
  Bookmark,
  Folder,
  Copy,
  FolderOpen
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { Sidebar } from '../components/Sidebar';
import { StatCard } from '../components/StatCard';
import { DuplicateList } from '../components/DuplicateList';
import { EmptyFolderList } from '../components/EmptyFolderList';
import { ClassificationStats } from '../components/ClassificationStats';
import { AnalysisCharts } from '../components/AnalysisCharts';
import { BookmarkList } from '../components/BookmarkList';
import { BookmarkMerge } from '../components/BookmarkMerge';
import { PrivacyAuth } from '../components/PrivacyAuth';
import { PrivacySettingsPanel } from '../components/PrivacySettings';
import { PrivacyBookmarkList } from '../components/PrivacyBookmarkList';
import { useBookmarks } from '../hooks/useBookmarks';
import { usePrivacyBookmarks } from '../hooks/usePrivacyBookmarks';
import { usePreferences } from '../hooks/usePreferences';
import { useI18n } from '../hooks/useI18n';
import { LinkValidatorPage } from './LinkValidator';
import { SettingsPage } from './Settings';
import { SyncPage } from './Sync';
import type { NavItem, DuplicateMatchMode } from '../types';

export function Manager() {
  const [activeNav, setActiveNav] = useState<NavItem>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [duplicateMatchMode, setDuplicateMatchMode] = useState<DuplicateMatchMode>('exact');
  const [privacyView, setPrivacyView] = useState<'auth' | 'settings' | 'list'>('auth');

  const {
    rawBookmarks,
    loading,
    error,
    stats,
    refresh,
    emptyFolders,
    duplicates,
    renameBookmark,
    moveBookmarkLocal,
    deleteBookmarkLocal,
    deleteBookmarksLocal
  } = useBookmarks();

  // 隐私书签 Hook
  const {
    settings: privacySettings,
    saveSettings: savePrivacySettings,
    setupPassword,
    authenticate,
    lock,
    isAuthValid,
    filterPublicBookmarks
  } = usePrivacyBookmarks();

  // 偏好设置 Hook
  const { settings: preferencesSettings } = usePreferences();

  // i18n 翻译 hook
  const { t } = useI18n();

  // 过滤后的公开书签（不含隐私）
  const publicBookmarks = useMemo(() => {
    return filterPublicBookmarks(rawBookmarks);
  }, [rawBookmarks, filterPublicBookmarks]);

  // 查重为惰性计算函数：按当前匹配模式缓存，避免每次渲染重算整棵书签树；
  // 概览卡片与侧边栏角标也改用这一口径，避免与页面显示的分组数不一致
  const duplicateGroups = useMemo(
    () => duplicates(duplicateMatchMode, privacySettings.privateFolderIds),
    [duplicates, duplicateMatchMode, privacySettings.privateFolderIds]
  );

  // 计算公开的统计数据（不含隐私书签）
  const publicStats = useMemo(() => {
    let totalBookmarks = 0;
    let totalFolders = 0;
    let maxDepth = 0;

    const traverse = (nodes: typeof publicBookmarks, depth: number) => {
      if (depth > maxDepth) maxDepth = depth;
      nodes.forEach(node => {
        if (node.url) {
          totalBookmarks++;
        } else {
          totalFolders++;
        }
        if (node.children) {
          traverse(node.children, depth + 1);
        }
      });
    };

    traverse(publicBookmarks, 0);

    return {
      totalBookmarks,
      totalFolders,
      maxDepth
    };
  }, [publicBookmarks]);

  // 处理隐私设置保存
  const handleSavePrivacySettings = async (folderIds: string[]) => {
    await savePrivacySettings({
      ...privacySettings,
      privateFolderIds: folderIds
    });
    await refresh(); // 刷新书签数据
  };

  // 处理隐私密码设置
  const handleSetupPrivacyPassword = async (password: string) => {
    await setupPassword(password);
    // 只有在非重置情况下（密码非空）才跳转到设置页面
    if (password) {
      setPrivacyView('settings');
    }
  };

  // 渲染内容区域
  const renderContent = () => {
    switch (activeNav) {
      case 'overview':
        return (
          <div className="space-y-8">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('overview.title')}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t('overview.description')}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatCard
                title={t('overview.totalBookmarks')}
                value={publicStats.totalBookmarks.toLocaleString()}
                icon={Bookmark}
                color="blue"
              />
              <StatCard
                title={t('overview.totalFolders')}
                value={publicStats.totalFolders.toLocaleString()}
                icon={Folder}
                color="purple"
              />
              <StatCard
                title={t('overview.emptyFolders')}
                value={stats.emptyFolders.toLocaleString()}
                description={t('overview.suggestCleanup')}
                icon={FolderOpen}
                color="orange"
              />
              <StatCard
                title={t('overview.duplicateGroups')}
                value={duplicateGroups.length.toLocaleString()}
                description={t('overview.canMerge')}
                icon={Copy}
                color="red"
              />
            </div>

            {/* 归类结构统计（只读，不写入书签） */}
            <ClassificationStats bookmarks={publicBookmarks} />

            {/* 快速操作提示 */}
            <div className="bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 rounded-2xl p-8 border border-blue-100 dark:border-blue-800">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">{t('overview.quickStart')}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  onClick={() => setActiveNav('duplicates')}
                  className="p-4 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-500 hover:shadow-md transition-all text-left"
                >
                  <Copy size={24} className="text-blue-600 mb-3" />
                  <h4 className="font-medium text-gray-900 dark:text-white">{t('overview.cleanDuplicates')}</h4>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('overview.cleanDuplicatesDesc')}</p>
                </button>
                <button
                  onClick={() => setActiveNav('empty')}
                  className="p-4 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-orange-300 dark:hover:border-orange-500 hover:shadow-md transition-all text-left"
                >
                  <FolderOpen size={24} className="text-orange-600 mb-3" />
                  <h4 className="font-medium text-gray-900 dark:text-white">{t('overview.deleteEmpty')}</h4>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('overview.deleteEmptyDesc')}</p>
                </button>
              </div>
            </div>
          </div>
        );

      case 'duplicates':
        return (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('duplicates.title')}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t('duplicates.description')}</p>
            </div>
            <DuplicateList
              duplicates={duplicateGroups}
              matchMode={duplicateMatchMode}
              onMatchModeChange={setDuplicateMatchMode}
              onDelete={deleteBookmarksLocal}
            />
          </div>
        );

      case 'empty':
        return (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('empty.title')}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t('empty.description')}</p>
            </div>
            <EmptyFolderList
              folders={emptyFolders(privacySettings.privateFolderIds)}
              onDelete={deleteBookmarksLocal}
            />
          </div>
        );

      case 'merge':
        return (
          <div className="flex flex-col h-full">
            <BookmarkMerge
              bookmarks={publicBookmarks}
              privateBookmarks={rawBookmarks}
              onRefresh={refresh}
            />
          </div>
        );

      case 'analysis':
        return (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('analysis.title')}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t('analysis.description')}</p>
            </div>
            <AnalysisCharts bookmarks={publicBookmarks} />
          </div>
        );

      case 'list':
        return (
          <div className="flex flex-col h-full">
            <div className="mb-4">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('list.title')}</h2>
              <p className="text-gray-500 dark:text-gray-400">{t('list.description')}</p>
            </div>
            <div className="flex-1 min-h-0">
              <BookmarkList
                bookmarks={publicBookmarks}
                onDelete={deleteBookmarkLocal}
                onDeleteMany={deleteBookmarksLocal}
                onRename={renameBookmark}
                onMove={moveBookmarkLocal}
              />
            </div>
          </div>
        );

      case 'privacy':
        return (
          <div className="flex flex-col h-full">
            {privacyView === 'auth' && (
              <div className="flex-1 flex flex-col">
                <div className="mb-4">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('privacy.title')}</h2>
                  <p className="text-gray-500 dark:text-gray-400">{t('privacy.description')}</p>
                </div>
                <div className="flex-1 bg-white rounded-xl border border-gray-200 p-6">
                  <PrivacyAuth
                    hasPassword={privacySettings.hasPassword}
                    onAuthenticate={(password) => {
                      const success = authenticate(password);
                      if (success) {
                        setPrivacyView('list');
                      }
                      return success;
                    }}
                    onSetupPassword={async (password) => {
                      await handleSetupPrivacyPassword(password);
                    }}
                  />
                </div>
              </div>
            )}

            {privacyView === 'list' && isAuthValid && (
              <div className="flex-1 flex flex-col">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('privacy.title')}</h2>
                    <p className="text-gray-500">{t('privacy.myPrivacySpace')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPrivacyView('settings')}
                      className="px-4 py-2 text-sm font-medium text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                    >
                      {t('privacy.privacySettings')}
                    </button>
                    <button
                      onClick={lock}
                      className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                    >
                      {t('privacy.lock')}
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0">
                  <PrivacyBookmarkList
                    bookmarks={rawBookmarks}
                    privateFolderIds={privacySettings.privateFolderIds}
                    onDelete={deleteBookmarkLocal}
                  />
                </div>
              </div>
            )}

            {privacyView === 'settings' && (
              <div className="flex-1 flex flex-col">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('privacy.privacySettings')}</h2>
                    <p className="text-gray-500">{t('privacy.configPrivacyFolders')}</p>
                  </div>
                  <button
                    onClick={() => setPrivacyView('list')}
                    className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                  >
                    {t('privacy.backToList')}
                  </button>
                </div>
                <div className="flex-1 bg-white rounded-xl border border-gray-200 p-6 overflow-auto">
                  <PrivacySettingsPanel
                    bookmarks={rawBookmarks}
                    privateFolderIds={privacySettings.privateFolderIds}
                    onSave={handleSavePrivacySettings}
                  />
                </div>
              </div>
            )}

            {privacyView === 'list' && !isAuthValid && privacySettings.hasPassword && (
              <div className="flex-1 flex flex-col">
                <div className="mb-4">
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{t('privacy.title')}</h2>
                  <p className="text-gray-500 dark:text-gray-400">{t('privacy.description')}</p>
                </div>
                <div className="flex-1 bg-white rounded-xl border border-gray-200 p-6">
                  <div className="text-center py-12">
                    <p className="text-gray-500 mb-4">{t('privacy.reverify')}</p>
                    <button
                      onClick={() => setPrivacyView('auth')}
                      className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors"
                    >
                      {t('privacy.reAuthenticate')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );

      case 'validator':
        return (
          <div className="flex flex-col h-full">
            <LinkValidatorPage
              bookmarks={publicBookmarks}
              onDelete={deleteBookmarkLocal}
              onDeleteMany={deleteBookmarksLocal}
            />
          </div>
        );

      case 'settings':
        return (
          <div className="flex flex-col h-full">
            <SettingsPage language={preferencesSettings.language} />
          </div>
        );

      case 'sync':
        return (
          <div className="flex flex-col h-full">
            <SyncPage />
          </div>
        );

      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">{t('common.loading')}</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <span className="text-red-600 text-2xl">!</span>
          </div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">{t('common.error')}</h2>
          <p className="text-gray-500">{error}</p>
          <button
            onClick={refresh}
            className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  // 处理切换到隐私书签时重置视图
  const handleNavClick = (item: NavItem) => {
    setActiveNav(item);
    if (item === 'privacy') {
      // 如果已经验证过且在有效期内，直接显示列表
      if (isAuthValid) {
        setPrivacyView('list');
      } else {
        setPrivacyView('auth');
      }
    }
  };

  return (
    <Layout
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
      sidebar={
        <Sidebar
          activeItem={activeNav}
          onItemClick={handleNavClick}
          collapsed={sidebarCollapsed}
          logo={preferencesSettings.logo}
          stats={{
            totalBookmarks: publicStats.totalBookmarks,
            duplicateCount: duplicateGroups.length,
            emptyFolderCount: stats.emptyFolders
          }}
        />
      }
    >
      {renderContent()}
    </Layout>
  );
}
