import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import {
  Cloud,
  UploadCloud,
  DownloadCloud,
  History,
  CheckCircle,
  XCircle,
  RefreshCw,
  Server,
  FolderOpen,
  Trash2,
  Plus,
  Edit3,
  Star,
  Monitor,
  Smartphone,
  HardDrive,
  Database,
  Wifi,
  WifiOff,
  AlertCircle,
  Activity,
  ArrowRight,
  Settings,
  FileText,
  Lock,
  Key,
  Globe,
  User,
  Save,
  Link,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  useWebDAVSync,
  NUTSTORE_CONFIG,
  NEXTCLOUD_CONFIG,
  SYNOLOGY_CONFIG,
  GENERIC_NAS_CONFIG,
  type WebDAVServerConfig,
  type FileFormat,
  type EncryptionType,
} from '../hooks/useWebDAVSync';
import { useBookmarks } from '../hooks/useBookmarks';
import { usePrivacyBookmarks } from '../hooks/usePrivacyBookmarks';
import { useI18n } from '../hooks/useI18n';
import { useSyncDevices } from '../hooks/useSyncDevices';
import { SyncDownloadPreview } from '../components/SyncDownloadPreview';
import type { BookmarkNode } from '../types';

interface ServerFormData {
  id?: string;
  name: string;
  serverUrl: string;
  username: string;
  password: string;
  syncPath: string;
  authType: 'Basic' | 'Digest' | 'auto';
  isDefault: boolean;
  fileFormat: FileFormat;
  encryptionType: EncryptionType;
  encryptionPassword: string;
  encryptionScope: ('title' | 'url')[];
}

const defaultFormData: ServerFormData = {
  name: '',
  serverUrl: '',
  username: '',
  password: '',
  syncPath: '/bookmarks/bookmarks_backup',
  authType: 'auto',
  isDefault: false,
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionPassword: '',
  encryptionScope: [],
};

const SERVER_PRESETS = [
  { id: 'nutstore', nameKey: 'sync.presetNutstore', icon: Cloud, config: NUTSTORE_CONFIG },
  { id: 'nextcloud', nameKey: 'sync.presetNextcloud', icon: Database, config: NEXTCLOUD_CONFIG },
  { id: 'synology', nameKey: 'sync.presetSynology', icon: HardDrive, config: SYNOLOGY_CONFIG },
  { id: 'generic', nameKey: 'sync.presetGeneric', icon: HardDrive, config: GENERIC_NAS_CONFIG },
];

function getServerIcon(server: WebDAVServerConfig) {
  const url = server.serverUrl.toLowerCase();
  if (url.includes('jianguoyun')) return Cloud;
  if (url.includes('nextcloud') || url.includes('remote.php')) return Database;
  return Server;
}

export function SyncPage() {
  const { t } = useI18n();
  const { rawBookmarks, refresh } = useBookmarks();
  const { filterPublicBookmarks } = usePrivacyBookmarks();
  const {
    settings,
    syncState,
    syncHistory,
    isLoading,
    defaultServer,
    addServer,
    updateServer,
    deleteServer,
    setDefaultServer,
    testServerConnection,
    uploadToServer,
    downloadFromServer,
    deleteCloudFile,
    clearHistory,
  } = useWebDAVSync();
  const { devices, currentDeviceId, registerSync } = useSyncDevices();

  const [activeView, setActiveView] = useState<'overview' | 'servers' | 'history'>('overview');
  const [showAddServer, setShowAddServer] = useState(false);
  const [editingServer, setEditingServer] = useState<WebDAVServerConfig | null>(null);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ serverId: string; success: boolean; message: string } | null>(null);
  const [syncResult, setSyncResult] = useState<{ success: boolean; message: string } | null>(null);
  const [formData, setFormData] = useState<ServerFormData>(defaultFormData);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  // 下载预览相关状态
  const [showDownloadPreview, setShowDownloadPreview] = useState(false);
  const [cloudBookmarks, setCloudBookmarks] = useState<BookmarkNode[] | null>(null);
  // 删除云端文件确认对话框状态
  const [showDeleteCloudConfirm, setShowDeleteCloudConfirm] = useState(false);
  const [deletingCloudServer, setDeletingCloudServer] = useState<WebDAVServerConfig | null>(null);
  // 密码可见性状态
  const [showPassword, setShowPassword] = useState(false);

  // 弹窗打开时锁定页面滚动，关闭后恢复
  useEffect(() => {
    if (showAddServer) {
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = ''; };
    }
  }, [showAddServer]);

  const selectedServer = selectedServerId
    ? settings.servers.find(s => s.id === selectedServerId)
    : defaultServer();

  const publicBookmarks = filterPublicBookmarks(rawBookmarks);
  const publicBookmarkCount = countBookmarks(publicBookmarks);
  const totalBookmarkCount = countBookmarks(rawBookmarks);
  const privacyBookmarkCount = totalBookmarkCount - publicBookmarkCount;

  const handleAddServer = () => {
    setEditingServer(null);
    setFormData(defaultFormData);
    setShowAddServer(true);
    setTestResult(null);
  };

  const handleEditServer = (server: WebDAVServerConfig) => {
    setEditingServer(server);
    setFormData({
      name: server.name,
      serverUrl: server.serverUrl,
      username: server.username,
      password: server.password,
      syncPath: server.syncPath,
      authType: server.authType,
      isDefault: server.isDefault,
      fileFormat: server.fileFormat || 'json',
      encryptionType: server.encryptionType || 'none',
      encryptionPassword: server.encryptionPassword || '',
      encryptionScope: server.encryptionScope || [],
    });
    setShowAddServer(true);
    setTestResult(null);
  };

  const applyPreset = (preset: typeof SERVER_PRESETS[0]) => {
    setFormData({
      ...formData,
      name: t(preset.nameKey),
      serverUrl: preset.config.serverUrl || '',
      authType: preset.config.authType as 'Basic' | 'Digest' | 'auto',
    });
  };

  // 表单验证状态
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    serverUrl?: string;
    username?: string;
    password?: string;
    encryptionPassword?: string;
    encryptionScope?: string;
  }>({});

  const validateForm = (): boolean => {
    const errors: typeof formErrors = {};

    // 服务器名称验证
    if (!formData.name?.trim()) {
      errors.name = t('sync.errors.serverName');
    }

    // 服务器地址验证
    if (!formData.serverUrl?.trim()) {
      errors.serverUrl = t('sync.errors.serverUrl');
    } else if (!formData.serverUrl.match(/^https?:\/\//)) {
      errors.serverUrl = t('sync.errors.serverUrlPrefix');
    }

    // 用户名验证
    if (!formData.username?.trim()) {
      errors.username = t('sync.errors.username');
    }

    // 密码验证
    if (!formData.password?.trim()) {
      errors.password = t('sync.errors.password');
    }

    // 加密设置验证
    if (formData.encryptionType !== 'none') {
      // 验证加密范围（仅 JSON 格式）
      if (formData.fileFormat === 'json' && formData.encryptionScope.length === 0) {
        errors.encryptionScope = t('sync.errors.scope');
      }
      // 验证加密密码
      if (!formData.encryptionPassword?.trim()) {
        errors.encryptionPassword = t('sync.errors.encPassword');
      }
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveServer = async () => {
    if (!validateForm()) {
      return;
    }

    const serverData = { ...formData, syncInterval: 60, autoSync: false };
    const result = editingServer
      ? await updateServer(editingServer.id, serverData)
      : await addServer(serverData);

    if (result.success) {
      setShowAddServer(false);
      setFormData(defaultFormData);
      setEditingServer(null);
      setTestResult(null);
      setFormErrors({});
    } else {
      setTestResult({ serverId: '', success: false, message: result.message });
    }
  };

  const handleTestServer = async () => {
    if (!validateForm()) {
      return;
    }

    const testServer: WebDAVServerConfig = {
      id: 'test',
      name: formData.name || 'Test',
      serverUrl: formData.serverUrl,
      username: formData.username,
      password: formData.password,
      syncPath: formData.syncPath,
      authType: formData.authType,
      isDefault: false,
      autoSync: false,
      syncInterval: 60,
      fileFormat: formData.fileFormat,
      encryptionType: formData.encryptionType,
      encryptionPassword: formData.encryptionPassword,
    };
    const result = await testServerConnection(testServer);
    setTestResult({ serverId: 'test', ...result });
  };

  const handleTestExistingServer = async (server: WebDAVServerConfig, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setTestResult({ serverId: server.id, success: true, message: t('sync.testing') });
    const result = await testServerConnection(server);
    setTestResult({ serverId: server.id, ...result });
  };

  const handleDeleteServer = async (serverId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (deleteConfirmId === serverId) {
      await deleteServer(serverId);
      setDeleteConfirmId(null);
      if (selectedServerId === serverId) setSelectedServerId(null);
    } else {
      setDeleteConfirmId(serverId);
      setTimeout(() => setDeleteConfirmId(null), 3000);
    }
  };

  const handleSetDefault = async (serverId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    await setDefaultServer(serverId);
  };

  const handleSelectServer = (server: WebDAVServerConfig) => {
    setSelectedServerId(server.id === selectedServerId ? null : server.id);
  };

  const handleUpload = async () => {
    if (!selectedServer) {
      setSyncResult({ success: false, message: t('sync.selectServerFirst') });
      return;
    }
    setSyncResult(null);
    const result = await uploadToServer(selectedServer, publicBookmarks);
    setSyncResult(result);
    if (result.success) {
      registerSync('upload', selectedServer.name, publicBookmarkCount);
      await refresh();
    }
  };

  const handleDownload = async () => {
    if (!selectedServer) {
      setSyncResult({ success: false, message: t('sync.selectServerFirst') });
      return;
    }
    setSyncResult(null);
    const result = await downloadFromServer(selectedServer);

    if (result.success && result.data) {
      // 打开下载预览对话框
      setCloudBookmarks(result.data);
      setShowDownloadPreview(true);
    } else {
      setSyncResult(result);
    }
  };

  // 处理删除云端文件
  const handleDeleteCloudFile = (server: WebDAVServerConfig) => {
    setDeletingCloudServer(server);
    setShowDeleteCloudConfirm(true);
  };

  const confirmDeleteCloudFile = async () => {
    if (!deletingCloudServer) return;
    setShowDeleteCloudConfirm(false);
    setSyncResult(null);
    const result = await deleteCloudFile(deletingCloudServer);
    setSyncResult(result);
    setDeletingCloudServer(null);
  };

  const handleDownloadMerge = async (
    selectedBookmarks: BookmarkNode[],
    targetFolderId: string,
    createNewFolder: boolean,
    newFolderName: string
  ) => {
    try {
      // 确定目标文件夹ID
      let finalFolderId = targetFolderId;

      if (createNewFolder) {
        const newFolder = await chrome.bookmarks.create({
          parentId: 'root',
          title: newFolderName,
        });
        finalFolderId = newFolder.id;
      }

      // 按路径分组
      const pathMap = new Map<string, string>();
      pathMap.set('', finalFolderId);

      // 导入选中的书签
      for (const bookmark of selectedBookmarks) {
        // 递归导入书签和文件夹
        if (bookmark.children) {
          // 文件夹节点
          const newFolder = await chrome.bookmarks.create({
            parentId: finalFolderId,
            title: bookmark.title,
          });
          // 递归导入子书签
          await importBookmarksRecursive(bookmark.children, newFolder.id);
        } else {
          // 书签节点
          await chrome.bookmarks.create({
            parentId: finalFolderId,
            title: bookmark.title,
            url: bookmark.url,
          });
        }
      }

      // 刷新书签数据
      await refresh();

      // 登记本机设备同步记录
      if (selectedServer) {
        registerSync('download', selectedServer.name, selectedBookmarks.length);
      }

      // 显示成功消息
      setSyncResult({
        success: true,
        message: t('sync.downloadPreview.importSuccess', { count: selectedBookmarks.length }),
      });
    } catch (error) {
      console.error('导入失败:', error);
      setSyncResult({
        success: false,
        message: t('sync.downloadPreview.importFailed', { message: error instanceof Error ? error.message : t('common.unknownError') }),
      });
      throw error;
    }
  };

  // 递归导入书签
  const importBookmarksRecursive = async (bookmarks: BookmarkNode[], parentId: string) => {
    for (const bookmark of bookmarks) {
      if (bookmark.children) {
        const newFolder = await chrome.bookmarks.create({
          parentId,
          title: bookmark.title,
        });
        await importBookmarksRecursive(bookmark.children, newFolder.id);
      } else if (bookmark.url) {
        await chrome.bookmarks.create({
          parentId,
          title: bookmark.title,
          url: bookmark.url,
        });
      }
    }
  };

  const formatRelativeTime = (timestamp: number | null) => {
    if (!timestamp) return t('sync.never');
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (minutes < 1) return t('sync.justNow');
    if (minutes < 60) return t('sync.minutesAgo', { count: minutes });
    if (hours < 24) return t('sync.hoursAgo', { count: hours });
    if (days < 30) return t('sync.daysAgo', { count: days });
    return new Date(timestamp).toLocaleDateString('zh-CN');
  };

  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleString('zh-CN');
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw size={32} className="animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 标题 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{t('sync.title')}</h2>
          <p className="text-gray-500 dark:text-gray-400 mt-1">{t('sync.description')}</p>
        </div>
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1 self-start sm:self-auto">
          {[
            { id: 'overview', label: t('sync.tabOverview') },
            { id: 'servers', label: t('sync.tabServers') },
            { id: 'history', label: t('sync.tabHistory') },
          ].map((v) => (
            <button
              key={v.id}
              onClick={() => setActiveView(v.id as typeof activeView)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
                activeView === v.id
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* 总览视图 */}
      {activeView === 'overview' && (
        <div className="space-y-6">
          {/* 同步状态 + 同步进度 */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* 同步状态主卡片 */}
            <div className="lg:col-span-2 relative overflow-hidden bg-gradient-to-br from-blue-500 via-blue-600 to-purple-600 rounded-2xl p-6 text-white shadow-lg shadow-blue-200/50 dark:shadow-none">
              {/* 装饰性背景 */}
              <div className="absolute -top-12 -right-12 w-44 h-44 bg-white/10 rounded-full pointer-events-none" />
              <div className="absolute -bottom-16 -left-8 w-40 h-40 bg-purple-400/20 rounded-full pointer-events-none" />

              <div className="relative flex items-start gap-4">
                <div className="w-14 h-14 shrink-0 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center">
                  {syncState.isSyncing ? (
                    <RefreshCw size={28} className="animate-spin" />
                  ) : syncState.errorMessage ? (
                    <AlertCircle size={28} />
                  ) : syncState.lastSyncTime ? (
                    <CheckCircle size={28} />
                  ) : (
                    <Cloud size={28} />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-blue-100 text-sm">{t('sync.title')}</p>
                  <h3 className="text-2xl font-bold mt-0.5">
                    {syncState.isSyncing
                      ? t('sync.syncing')
                      : syncState.errorMessage
                        ? t('sync.syncError')
                        : syncState.lastSyncTime
                          ? t('sync.upToDate')
                          : t('sync.notStarted')}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-full">
                      <Server size={14} />
                      <span className="truncate max-w-[180px]">{selectedServer?.name || t('sync.noServerSelected')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-full">
                      <History size={14} />
                      {t('sync.lastSync')}：{formatRelativeTime(syncState.lastSyncTime)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-full">
                      <FolderOpen size={14} />
                      {publicBookmarkCount} {t('sync.bookmarks')}
                    </span>
                  </div>
                </div>
              </div>

              {syncState.errorMessage && (
                <div className="relative mt-4 flex items-start gap-2 px-4 py-3 bg-red-500/80 rounded-xl text-sm">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{syncState.errorMessage}</span>
                </div>
              )}
              {syncResult && !syncState.isSyncing && (
                <div className="relative mt-4 flex items-start gap-2 px-4 py-3 bg-white/15 rounded-xl text-sm">
                  {syncResult.success ? <CheckCircle size={16} className="shrink-0 mt-0.5" /> : <AlertCircle size={16} className="shrink-0 mt-0.5" />}
                  <span>{syncResult.message}</span>
                </div>
              )}

              {/* 快速同步操作 */}
              <div className="relative flex flex-wrap gap-3 mt-5">
                <button
                  onClick={handleUpload}
                  disabled={syncState.isSyncing || !selectedServer}
                  className="flex items-center gap-2 px-5 py-2.5 bg-white text-blue-600 font-medium rounded-xl hover:bg-blue-50 shadow-md transition-all disabled:opacity-50"
                >
                  {syncState.isSyncing ? <RefreshCw size={18} className="animate-spin" /> : <UploadCloud size={18} />}
                  {t('sync.upload')}
                </button>
                <button
                  onClick={handleDownload}
                  disabled={syncState.isSyncing || !selectedServer}
                  className="flex items-center gap-2 px-5 py-2.5 bg-white/15 text-white font-medium rounded-xl hover:bg-white/25 backdrop-blur transition-all disabled:opacity-50"
                >
                  {syncState.isSyncing ? <RefreshCw size={18} className="animate-spin" /> : <DownloadCloud size={18} />}
                  {t('sync.download')}
                </button>
                <button
                  onClick={() => selectedServer && handleDeleteCloudFile(selectedServer)}
                  disabled={syncState.isSyncing || !selectedServer}
                  className="flex items-center gap-2 px-5 py-2.5 bg-white/15 text-white font-medium rounded-xl hover:bg-white/25 backdrop-blur transition-all disabled:opacity-50"
                >
                  <Trash2 size={18} />
                  {t('sync.deleteCloudShort')}
                </button>
              </div>

              {/* 服务器选择 */}
              {settings.servers.length > 0 && (
                <div className="relative flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-white/20">
                  <span className="text-blue-100 text-sm mr-1">{t('sync.selectServer')}：</span>
                  {settings.servers.map((server) => {
                    const Icon = getServerIcon(server);
                    const isActive = selectedServerId === server.id || (!selectedServerId && server.isDefault);
                    return (
                      <button
                        key={server.id}
                        onClick={() => handleSelectServer(server)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm transition-all ${
                          isActive
                            ? 'bg-white text-blue-700 font-medium shadow-sm'
                            : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        <Icon size={15} />
                        {server.name}
                        {server.isDefault && <Star size={12} className="text-amber-400 fill-amber-400" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 同步进度卡片 */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-6 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 text-white flex items-center justify-center">
                    <Activity size={18} />
                  </div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('sync.syncProgress')}</h3>
                </div>
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                  syncState.isSyncing
                    ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300'
                    : syncState.errorMessage
                      ? 'bg-red-50 dark:bg-red-900/40 text-red-600 dark:text-red-400'
                      : syncState.lastSyncTime
                        ? 'bg-green-50 dark:bg-green-900/40 text-green-600 dark:text-green-400'
                        : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                }`}>
                  {syncState.isSyncing && <RefreshCw size={12} className="animate-spin" />}
                  {syncState.isSyncing ? t('sync.stateSyncing') : syncState.errorMessage ? t('sync.stateError') : syncState.lastSyncTime ? t('sync.stateDone') : t('sync.statePending')}
                </span>
              </div>

              <div className="flex-1">
                {syncState.isSyncing ? (
                  <>
                    <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 mb-2">
                      <RefreshCw size={14} className="animate-spin text-blue-500" />
                      {t('sync.syncingWith', { name: selectedServer?.name ?? '' })}
                    </div>
                    <div className="h-2.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full w-full bg-gradient-to-r from-blue-500 to-purple-600 rounded-full animate-pulse" />
                    </div>
                  </>
                ) : syncState.errorMessage ? (
                  <>
                    <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 mb-2">
                      <AlertCircle size={14} />
                      {t('sync.syncProblem')}
                    </div>
                    <div className="h-2.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full w-full bg-gradient-to-r from-red-400 to-red-500 rounded-full" />
                    </div>
                  </>
                ) : syncState.lastSyncTime ? (
                  <>
                    <div className="flex items-center gap-2 text-sm text-green-600 dark:text-green-400 mb-2">
                      <CheckCircle size={14} />
                      {t('sync.lastSyncDone', { time: formatRelativeTime(syncState.lastSyncTime) })}
                    </div>
                    <div className="h-2.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full w-full bg-gradient-to-r from-green-400 to-green-500 rounded-full" />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400 mb-2">
                      <Cloud size={14} />
                      {t('sync.waitingToStart')}
                    </div>
                    <div className="h-2.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div className="h-full w-0 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full" />
                    </div>
                  </>
                )}
              </div>

              <div className="mt-5 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                    <FolderOpen size={14} />
                    {t('sync.localBookmarks')}
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white tabular-nums">{publicBookmarkCount}</span>
                </div>
                {privacyBookmarkCount > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                      <Lock size={14} />
                      {t('sync.privacyBookmarks')}
                    </span>
                    <span className="font-medium text-amber-600 dark:text-amber-400 tabular-nums">{t('sync.notSyncedCount', { count: privacyBookmarkCount })}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                    <Server size={14} />
                    {t('sync.serverCount')}
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-white tabular-nums">{settings.servers.length}</span>
                </div>
              </div>
            </div>
          </div>

          {/* 已同步设备 */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center">
                  <Monitor size={18} />
                </div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('sync.syncedDevices')}</h3>
                {devices.length > 0 && (
                  <span className="px-2 py-0.5 text-xs font-medium bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 rounded-full">
                    {devices.length}
                  </span>
                )}
              </div>
              <button
                onClick={() => setActiveView('servers')}
                className="flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 px-3 py-1.5 rounded-lg transition-colors"
              >
                {t('sync.serverManagement')} <ArrowRight size={14} />
              </button>
            </div>

            {devices.length === 0 ? (
              <div className="text-center py-10">
                <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
                  <Monitor size={26} className="text-gray-400 dark:text-gray-500" />
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {t('sync.noDeviceHistory')}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {devices.map((device) => {
                  const DeviceIcon = /iOS|Android/i.test(device.platform) ? Smartphone : Monitor;
                  const isCurrent = device.id === currentDeviceId;
                  return (
                    <div
                      key={device.id}
                      className={`flex items-start gap-3 p-4 rounded-xl border transition-all card-hover ${
                        isCurrent
                          ? 'border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-900/20'
                          : 'border-gray-100 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50'
                      }`}
                    >
                      <div className={`p-2.5 rounded-xl shrink-0 ${
                        isCurrent
                          ? 'bg-gradient-to-br from-blue-500 to-purple-600 text-white'
                          : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                      }`}>
                        <DeviceIcon size={20} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-semibold text-gray-900 dark:text-white text-sm truncate">{device.name}</h4>
                          {isCurrent && (
                            <span className="px-2 py-0.5 text-[10px] font-medium bg-blue-500 text-white rounded-full shrink-0">{t('sync.thisDevice')}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                          {device.lastAction === 'upload'
                            ? <UploadCloud size={12} className="text-blue-500 shrink-0" />
                            : <DownloadCloud size={12} className="text-green-500 shrink-0" />}
                          <span>
                            {device.lastAction === 'upload' ? t('sync.upload') : t('sync.download')} · {formatRelativeTime(device.lastSyncTime)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">
                          {t('sync.currentServer')}：{device.lastServerName}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 同步历史（最近记录） */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm">
            <div className="flex items-center justify-between p-6 border-b border-gray-100 dark:border-gray-700">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center">
                  <History size={18} />
                </div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-white">{t('sync.history')}</h3>
              </div>
              {syncHistory.length > 0 && (
                <button
                  onClick={() => setActiveView('history')}
                  className="flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 px-3 py-1.5 rounded-lg transition-colors"
                >
                  {t('sync.viewAll')} <ArrowRight size={14} />
                </button>
              )}
            </div>
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {syncHistory.length === 0 ? (
                <div className="p-12 text-center text-gray-500 dark:text-gray-400">
                  <History size={44} className="mx-auto mb-4 text-gray-300 dark:text-gray-600" />
                  <p>{t('sync.noHistory')}</p>
                </div>
              ) : (
                syncHistory.slice(0, 5).map((record) => (
                  <div key={record.id} className="flex items-center gap-4 px-6 py-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                    <div className={`p-2.5 rounded-xl shrink-0 ${
                      record.result === 'success'
                        ? 'bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-400'
                        : 'bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400'
                    }`}>
                      {record.type === 'upload' ? <UploadCloud size={18} /> : record.type === 'download' ? <DownloadCloud size={18} /> : <Trash2 size={18} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-gray-900 dark:text-white text-sm truncate">{record.serverName}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          record.result === 'success'
                            ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400'
                            : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400'
                        }`}>
                          {record.result === 'success' ? t('sync.success') : t('sync.failed')}
                        </span>
                      </div>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                        {formatTime(record.timestamp)} · {record.type === 'delete' ? t('sync.deleteCloudFile') : t('sync.bookmarkCountUnit', { count: record.bookmarkCount })}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 服务器列表视图 */}
      {activeView === 'servers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('sync.serverManagement')}</h3>
            <button onClick={handleAddServer} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              <Plus size={18} /> {t('sync.addServer')}
            </button>
          </div>

          {settings.servers.length === 0 ? (
            <div className="text-center py-20 bg-gradient-to-b from-gray-50 to-white dark:from-gray-800 dark:to-gray-800 rounded-3xl border border-gray-200 dark:border-gray-700">
              <div className="w-20 h-20 mx-auto mb-6 bg-blue-50 dark:bg-blue-900/30 rounded-full flex items-center justify-center">
                <Cloud size={40} className="text-blue-300" />
              </div>
              <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-200 mb-2">{t('sync.noServers')}</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{t('sync.noServersDesc')}</p>
              <button
                onClick={handleAddServer}
                className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 shadow-lg shadow-blue-200 transition-all"
              >
                <Plus size={20} /> {t('sync.addServer')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {settings.servers.map((server) => {
                const Icon = getServerIcon(server);
                const isSelected = selectedServerId === server.id;
                const isTesting = testResult?.serverId === server.id;
                return (
                  <div
                    key={server.id}
                    onClick={() => handleSelectServer(server)}
                    className={`relative bg-white dark:bg-gray-800 rounded-2xl border-2 p-5 cursor-pointer transition-all duration-200 ${
                      isSelected
                        ? 'border-blue-500 shadow-lg shadow-blue-100 dark:shadow-none ring-4 ring-blue-50 dark:ring-blue-900/40'
                        : server.isDefault
                          ? 'border-amber-300 dark:border-amber-600 shadow-md'
                          : 'border-gray-200 dark:border-gray-700 hover:border-blue-300 hover:shadow-md'
                    }`}
                  >
                    {/* 默认徽章 */}
                    {server.isDefault && (
                      <div className="absolute -top-3 left-5 px-3 py-1 bg-gradient-to-r from-amber-400 to-amber-500 text-white text-xs font-medium rounded-full flex items-center gap-1 shadow-sm">
                        <Star size={10} className="fill-white" /> {t('sync.defaultServer')}
                      </div>
                    )}

                    {/* 选中指示器 */}
                    {isSelected && (
                      <div className="absolute -top-2 -right-2 w-6 h-6 bg-blue-500 rounded-full flex items-center justify-center shadow-md">
                        <CheckCircle size={14} className="text-white" />
                      </div>
                    )}

                    <div className="flex items-start gap-4">
                      {/* 服务器图标 */}
                      <div className={`p-4 rounded-xl transition-colors ${
                        isSelected
                          ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                      }`}>
                        <Icon size={28} />
                      </div>

                      {/* 服务器信息 */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="font-semibold text-gray-900 dark:text-white truncate">{server.name}</h4>
                        </div>

                        <p className="text-sm text-gray-500 dark:text-gray-400 truncate mb-2" title={server.serverUrl}>
                          {server.serverUrl}
                        </p>

                        {/* 配置标签组 */}
                        <div className="flex flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs rounded-md">
                            {server.authType === 'auto' ? t('sync.authAuto') : server.authType}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 text-xs rounded-md font-medium">
                            {server.fileFormat?.toUpperCase() || 'JSON'}
                          </span>
                          {server.encryptionType !== 'none' && (
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-md ${
                              server.encryptionType === 'aes'
                                ? 'bg-green-50 dark:bg-green-900/40 text-green-600 dark:text-green-400'
                                : 'bg-orange-50 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400'
                            }`}>
                              <Lock size={10} />
                              {server.encryptionType === 'aes' ? 'AES' : t('sync.password')}
                              {server.encryptionScope && server.encryptionScope.length > 0 &&
                                ` (${server.encryptionScope.join('+')})`
                              }
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 操作按钮 */}
                    <div className="flex items-center gap-2 mt-5 pt-4 border-t border-gray-100 dark:border-gray-700 flex-wrap">
                      <button
                        onClick={(e) => handleTestExistingServer(server, e)}
                        disabled={isTesting}
                        className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors disabled:opacity-50"
                      >
                        {isTesting ? <RefreshCw size={14} className="animate-spin" /> : <Wifi size={14} />}
                        {t('sync.testShort')}
                      </button>

                      {!server.isDefault && (
                        <button
                          onClick={(e) => handleSetDefault(server.id, e)}
                          className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded-lg transition-colors"
                        >
                          <Star size={14} />
                          {t('sync.setDefault')}
                        </button>
                      )}

                      <div className="flex-1"></div>

                      <button
                        onClick={(e) => { e.stopPropagation(); handleEditServer(server); }}
                        className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors"
                      >
                        <Edit3 size={14} />
                        {t('sync.editShort')}
                      </button>

                      <button
                        onClick={(e) => handleDeleteServer(server.id, e)}
                        className="flex items-center gap-1.5 px-3 py-2 text-sm text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors"
                      >
                        <Trash2 size={14} />
                        {t('common.delete')}
                      </button>
                    </div>

                    {/* 测试结果 */}
                    {testResult?.serverId === server.id && (
                      <div className={`mt-4 p-3 rounded-lg flex items-center gap-2 text-sm ${testResult.success ? 'bg-green-50 dark:bg-green-900/40 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800' : 'bg-red-50 dark:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'}`}>
                        {testResult.success ? <Wifi size={16} /> : <WifiOff size={16} />}
                        <span className="font-medium">{testResult.message}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 历史记录视图 */}
      {activeView === 'history' && (
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between p-6 border-b border-gray-100 dark:border-gray-700">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{t('sync.history')}</h3>
            {syncHistory.length > 0 && (
              <button onClick={clearHistory} className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 px-3 py-1.5 rounded-lg">
                {t('sync.clearHistory')}
              </button>
            )}
          </div>
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {syncHistory.length === 0 ? (
              <div className="p-12 text-center text-gray-500 dark:text-gray-400">
                <History size={48} className="mx-auto mb-4 text-gray-300 dark:text-gray-600" />
                <p>{t('sync.noHistory')}</p>
              </div>
            ) : (
              syncHistory.map((record) => (
                <div key={record.id} className="flex items-center gap-4 p-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                  <div className={`p-2 rounded-xl ${record.result === 'success' ? 'bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-400' : 'bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400'}`}>
                    {record.type === 'upload' ? <UploadCloud size={20} /> : record.type === 'download' ? <DownloadCloud size={20} /> : <Trash2 size={20} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-gray-900 dark:text-white">{record.serverName}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${record.result === 'success' ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400' : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400'}`}>
                        {record.result === 'success' ? t('sync.success') : t('sync.failed')}
                      </span>
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{formatTime(record.timestamp)} · {record.type === 'delete' ? t('sync.deleteCloudFile') : t('sync.bookmarkCountUnit', { count: record.bookmarkCount })}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 添加/编辑模态框（Portal 渲染至 body，避免被父容器裁剪或覆盖） */}
      {showAddServer &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-label={editingServer ? t('sync.editServer') : t('sync.addServer')}
          >
            <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-lg sm:max-w-xl max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] overflow-hidden flex flex-col shadow-2xl animate-slide-in-up">
            {/* 头部 */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700 bg-gradient-to-r from-blue-50 to-white dark:from-gray-800 dark:to-gray-800 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-blue-500 text-white rounded-lg shadow-sm">
                  <Settings size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">{editingServer ? t('sync.editServer') : t('sync.addServer')}</h3>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{editingServer ? t('sync.editServerDesc') : t('sync.addServerDesc')}</p>
                </div>
              </div>
              <button
                onClick={() => { setShowAddServer(false); setEditingServer(null); }}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors"
              >
                <XCircle size={20} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" />
              </button>
            </div>

            {/* 内容区：超出高度时内部滚动，滚动不穿透到背景 */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-5 overscroll-contain">

              {/* 预设选择 */}
              {!editingServer && (
                <div className="bg-gradient-to-r from-blue-50/70 to-indigo-50/70 dark:from-blue-900/20 dark:to-indigo-900/20 rounded-lg p-3 border border-blue-100/50 dark:border-blue-800/40">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2 block flex items-center gap-1.5">
                    <Cloud size={14} className="text-blue-500" />
                    {t('sync.quickPresets')}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SERVER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => applyPreset(preset)}
                        className="flex flex-col items-center gap-1 p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-blue-400 hover:bg-white hover:shadow-sm transition-all group bg-white/60 dark:bg-gray-800"
                      >
                        <preset.icon size={20} className="text-gray-400 group-hover:text-blue-500 transition-colors" />
                        <span className="text-[11px] font-medium text-gray-600 group-hover:text-gray-900">{t(preset.nameKey)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 服务器配置卡片 */}
              <div className="bg-gray-50/70 dark:bg-gray-900/40 rounded-lg p-3 space-y-3">
                <div className="flex items-center gap-1.5 text-gray-900 dark:text-white font-semibold text-xs">
                  <div className="w-6 h-6 bg-blue-100 rounded-md flex items-center justify-center">
                    <Server size={14} className="text-blue-600" />
                  </div>
                  {t('sync.serverConfig')}
                </div>

                {/* 第一行：名称 + 认证方式 */}
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_112px] gap-2">
                  <div>
                    <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block flex items-center gap-1">
                      {t('sync.serverName')}
                      <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder={t('sync.serverNamePlaceholder')}
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({ ...formData, name: e.target.value });
                        if (formErrors.name) setFormErrors({ ...formErrors, name: undefined });
                      }}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100 transition-colors ${
                        formErrors.name ? 'border-red-300 focus:ring-red-200' : 'border-gray-200'
                      }`}
                    />
                    {formErrors.name && (
                      <p className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                        <AlertCircle size={10} />
                        {formErrors.name}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">{t('sync.authType')}</label>
                    <select
                      value={formData.authType}
                      onChange={(e) => setFormData({ ...formData, authType: e.target.value as 'auto' | 'Basic' | 'Digest' })}
                      className="w-full px-2 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200"
                    >
                      <option value="auto">{t('sync.authAutoShort')}</option>
                      <option value="Basic">Basic</option>
                      <option value="Digest">Digest</option>
                    </select>
                  </div>
                </div>

                {/* 第二行：服务器地址 */}
                <div>
                  <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block flex items-center gap-1">
                    {t('sync.webdavUrl')}
                    <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Globe size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="url"
                      placeholder="https://dav.example.com/"
                      value={formData.serverUrl}
                      onChange={(e) => {
                        setFormData({ ...formData, serverUrl: e.target.value });
                        if (formErrors.serverUrl) setFormErrors({ ...formErrors, serverUrl: undefined });
                      }}
                      className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100 transition-colors ${
                        formErrors.serverUrl ? 'border-red-300 focus:ring-red-200' : 'border-gray-200'
                      }`}
                    />
                  </div>
                  {formErrors.serverUrl && (
                    <p className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                      <AlertCircle size={10} />
                      {formErrors.serverUrl}
                    </p>
                  )}
                </div>

                {/* 第三行：用户名 + 密码 */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block flex items-center gap-1">
                      {t('sync.username')}
                      <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        placeholder={t('sync.username')}
                        value={formData.username}
                        onChange={(e) => {
                          setFormData({ ...formData, username: e.target.value });
                          if (formErrors.username) setFormErrors({ ...formErrors, username: undefined });
                        }}
                        className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100 transition-colors ${
                          formErrors.username ? 'border-red-300 focus:ring-red-200' : 'border-gray-200'
                        }`}
                      />
                    </div>
                    {formErrors.username && (
                      <p className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                        <AlertCircle size={10} />
                        {formErrors.username}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block flex items-center gap-1">
                      {t('sync.password')}
                      <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <Key size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder={t('sync.password')}
                        value={formData.password}
                        onChange={(e) => {
                          setFormData({ ...formData, password: e.target.value });
                          if (formErrors.password) setFormErrors({ ...formErrors, password: undefined });
                        }}
                        className={`w-full pl-9 pr-8 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100 transition-colors ${
                          formErrors.password ? 'border-red-300 focus:ring-red-200' : 'border-gray-200'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none p-0.5"
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    {formErrors.password && (
                      <p className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                        <AlertCircle size={10} />
                        {formErrors.password}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* 存储设置卡片 */}
              <div className="bg-gray-50/70 dark:bg-gray-900/40 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-gray-900 dark:text-white font-semibold text-xs">
                  <div className="w-6 h-6 bg-purple-100 rounded-md flex items-center justify-center">
                    <FolderOpen size={14} className="text-purple-600" />
                  </div>
                  {t('sync.storageSettings')}
                </div>

                <div>
                  <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">{t('sync.syncPath')}</label>
                  <div className="relative">
                    <Link size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      placeholder="/bookmarks/backup.json"
                      value={formData.syncPath}
                      onChange={(e) => setFormData({ ...formData, syncPath: e.target.value })}
                      className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">{t('sync.fileFormat')}</label>
                  <div className="flex bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-0.5">
                    {[
                      { value: 'json', label: 'JSON', desc: t('sync.formatFull') },
                      { value: 'html', label: 'HTML', desc: t('sync.formatBrowserImport') },
                      { value: 'csv', label: 'CSV', desc: t('sync.formatSpreadsheet') },
                    ].map((format) => (
                      <button
                        key={format.value}
                        onClick={() => {
                          const newEncryptionScope = format.value !== 'json' ? [] : formData.encryptionScope;
                          setFormData({ ...formData, fileFormat: format.value as FileFormat, encryptionScope: newEncryptionScope });
                        }}
                        className={`flex-1 py-1.5 text-[11px] font-medium rounded-md transition-all ${
                          formData.fileFormat === format.value
                            ? 'bg-blue-500 text-white shadow-sm'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        <div className="font-semibold">{format.label}</div>
                        <div className="text-[9px] opacity-80 font-normal">{format.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 加密设置卡片 */}
              <div className="bg-gray-50/70 dark:bg-gray-900/40 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-gray-900 dark:text-white font-semibold text-xs">
                  <div className="w-6 h-6 bg-amber-100 rounded-md flex items-center justify-center">
                    <Lock size={14} className="text-amber-600" />
                  </div>
                  {t('sync.encryptionSettings')}
                </div>

                <div>
                  <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">{t('sync.encryption')}</label>
                  <div className="flex bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 p-0.5">
                    {[
                      { value: 'none', label: t('sync.encryptionNone'), color: 'gray' },
                      { value: 'password', label: t('sync.encryptionSimple'), color: 'orange' },
                      { value: 'aes', label: 'AES-256', color: 'green' },
                    ].map((enc) => (
                      <button
                        key={enc.value}
                        onClick={() => setFormData({ ...formData, encryptionType: enc.value as EncryptionType, encryptionPassword: enc.value === 'none' ? '' : formData.encryptionPassword })}
                        className={`flex-1 py-1.5 text-[11px] font-medium rounded-md transition-all ${
                          formData.encryptionType === enc.value
                            ? enc.value === 'none'
                              ? 'bg-gray-500 text-white'
                              : enc.value === 'aes'
                                ? 'bg-green-500 text-white'
                                : 'bg-orange-500 text-white'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                        }`}
                      >
                        {enc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {formData.encryptionType !== 'none' && (
                  <div className="space-y-2">
                    {/* 加密范围 */}
                    <div>
                      <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1.5 block flex items-center gap-1">
                        {t('sync.encryptionScope')}
                        {formData.fileFormat === 'json' && <span className="text-red-500">*</span>}
                        {formData.fileFormat !== 'json' && (
                          <span className="text-amber-600 text-[9px] bg-amber-100 px-1 py-0.5 rounded">{t('sync.encryptionJsonOnly')}</span>
                        )}
                      </label>
                      <div className="flex gap-2">
                        <label className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border cursor-pointer transition-all text-sm ${
                          formData.encryptionScope.includes('title')
                            ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                            : formErrors.encryptionScope && formData.fileFormat === 'json'
                              ? 'bg-white dark:bg-gray-800 border-red-300 dark:border-red-800 text-gray-600 dark:text-gray-300'
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-gray-300'
                        } ${formData.fileFormat !== 'json' ? 'opacity-50 cursor-not-allowed' : ''}`}>
                          <input
                            type="checkbox"
                            disabled={formData.fileFormat !== 'json'}
                            checked={formData.encryptionScope.includes('title')}
                            onChange={(e) => {
                              const newFormat = formData.fileFormat !== 'json' ? 'json' : formData.fileFormat;
                              const newScope = e.target.checked
                                ? [...formData.encryptionScope, 'title' as const]
                                : formData.encryptionScope.filter(s => s !== 'title');
                              setFormData({ ...formData, fileFormat: newFormat, encryptionScope: newScope });
                              if (formErrors.encryptionScope) setFormErrors({ ...formErrors, encryptionScope: undefined });
                            }}
                            className="sr-only"
                          />
                          <FileText size={14} />
                          <span className="font-medium">{t('sync.fieldTitle')}</span>
                          {formData.encryptionScope.includes('title') && <CheckCircle size={12} className="text-blue-500" />}
                        </label>
                        <label className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border cursor-pointer transition-all text-sm ${
                          formData.encryptionScope.includes('url')
                            ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                            : formErrors.encryptionScope && formData.fileFormat === 'json'
                              ? 'bg-white dark:bg-gray-800 border-red-300 dark:border-red-800 text-gray-600 dark:text-gray-300'
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-gray-300'
                        } ${formData.fileFormat !== 'json' ? 'opacity-50 cursor-not-allowed' : ''}`}>
                          <input
                            type="checkbox"
                            disabled={formData.fileFormat !== 'json'}
                            checked={formData.encryptionScope.includes('url')}
                            onChange={(e) => {
                              const newFormat = formData.fileFormat !== 'json' ? 'json' : formData.fileFormat;
                              const newScope = e.target.checked
                                ? [...formData.encryptionScope, 'url' as const]
                                : formData.encryptionScope.filter(s => s !== 'url');
                              setFormData({ ...formData, fileFormat: newFormat, encryptionScope: newScope });
                              if (formErrors.encryptionScope) setFormErrors({ ...formErrors, encryptionScope: undefined });
                            }}
                            className="sr-only"
                          />
                          <Link size={14} />
                          <span className="font-medium">{t('sync.fieldUrl')}</span>
                          {formData.encryptionScope.includes('url') && <CheckCircle size={12} className="text-blue-500" />}
                        </label>
                      </div>
                      {formErrors.encryptionScope && formData.fileFormat === 'json' && (
                        <p className="text-[10px] text-red-500 mt-1.5 flex items-center gap-1">
                          <AlertCircle size={10} />
                          {formErrors.encryptionScope}
                        </p>
                      )}
                      {formData.encryptionScope.length === 0 && formData.fileFormat === 'json' && !formErrors.encryptionScope && (
                        <p className="text-[11px] text-amber-600 mt-1.5 flex items-center gap-1">
                          <AlertCircle size={12} />
                          {t('sync.encryptionScopeHint')}
                        </p>
                      )}
                    </div>

                    {/* 加密密码 */}
                    <div>
                      <label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block flex items-center gap-1">
                        {t('sync.encryptionPasswordLabel')}
                        <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="password"
                          placeholder={formData.encryptionType === 'aes' ? t('sync.aesPasswordPlaceholder') : t('sync.encryptionKeyPlaceholder')}
                          value={formData.encryptionPassword}
                          onChange={(e) => {
                            setFormData({ ...formData, encryptionPassword: e.target.value });
                            if (formErrors.encryptionPassword) setFormErrors({ ...formErrors, encryptionPassword: undefined });
                          }}
                          className={`w-full pl-9 pr-3 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-900 dark:text-gray-100 transition-colors ${
                            formErrors.encryptionPassword ? 'border-red-300 focus:ring-red-200' : 'border-gray-200'
                          }`}
                        />
                      </div>
                      {formErrors.encryptionPassword && (
                        <p className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                          <AlertCircle size={10} />
                          {formErrors.encryptionPassword}
                        </p>
                      )}
                      <p className="text-[11px] text-amber-600 mt-1.5 flex items-center gap-1">
                        <AlertCircle size={12} />
                        {t('sync.encryptionWarning')}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* 默认服务器 */}
              <label className="flex items-center gap-2 p-3 bg-gradient-to-r from-gray-50 to-white dark:from-gray-900/40 dark:to-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 cursor-pointer hover:border-blue-300 transition-colors">
                <input
                  type="checkbox"
                  checked={formData.isDefault}
                  onChange={(e) => setFormData({ ...formData, isDefault: e.target.checked })}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <Star size={14} className="text-amber-500" />
                    <span className="font-semibold text-gray-900 dark:text-white text-sm">{t('sync.setAsDefault')}</span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">{t('sync.defaultServerHint')}</p>
                </div>
              </label>

              {/* 测试结果 */}
              {testResult && testResult.serverId === 'test' && (
                <div className={`p-3 rounded-lg flex items-center gap-2 text-sm ${testResult.success ? 'bg-green-50 dark:bg-green-900/40 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800' : 'bg-red-50 dark:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800'}`}>
                  {testResult.success ? <CheckCircle size={18} className="shrink-0" /> : <AlertCircle size={18} className="shrink-0" />}
                  <span className="font-medium">{testResult.message}</span>
                </div>
              )}
            </div>

            {/* 底部操作栏：移动端纵向堆叠，保证按钮完整可见 */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 px-5 py-4 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 shrink-0">
              <button
                onClick={handleTestServer}
                disabled={syncState.isSyncing}
                className="flex items-center justify-center sm:justify-start gap-1.5 px-4 py-2.5 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors disabled:opacity-50"
              >
                {syncState.isSyncing ? <RefreshCw size={16} className="animate-spin" /> : <Wifi size={16} />}
                {t('sync.testConnection')}
              </button>
              <div className="flex items-stretch sm:items-center gap-2">
                <button
                  onClick={() => { setShowAddServer(false); setEditingServer(null); }}
                  className="w-full sm:w-auto justify-center px-4 py-2.5 text-sm font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  onClick={handleSaveServer}
                  className="flex w-full sm:w-auto justify-center items-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 shadow-md shadow-blue-200 transition-all"
                >
                  <Save size={16} />
                  {editingServer ? t('common.save') : t('common.add')}
                </button>
              </div>
            </div>
          </div>
          </div>,
          document.body
        )}
      {/* 下载预览模态框 */}
      {showDownloadPreview && cloudBookmarks && (
        <SyncDownloadPreview
          bookmarks={rawBookmarks}
          cloudBookmarks={cloudBookmarks}
          onClose={() => {
            setShowDownloadPreview(false);
            setCloudBookmarks(null);
          }}
          onMerge={handleDownloadMerge}
        />
      )}

      {/* 删除云端文件确认对话框（全项目统一组件） */}
      <ConfirmDeleteDialog
        open={showDeleteCloudConfirm && Boolean(deletingCloudServer)}
        title={t('sync.confirmDeleteCloudTitle')}
        description={t('sync.confirmDeleteCloudMsg', { name: deletingCloudServer?.name || '' })}
        warning={t('sync.irreversible')}
        isDeleting={syncState.isSyncing}
        onCancel={() => {
          setShowDeleteCloudConfirm(false);
          setDeletingCloudServer(null);
        }}
        onConfirm={confirmDeleteCloudFile}
      />
    </div>
  );
}

function countBookmarks(nodes: BookmarkNode[]): number {
  let count = 0;
  const traverse = (nodes: BookmarkNode[]) => {
    for (const node of nodes) {
      if (node.url) count++;
      if (node.children) traverse(node.children);
    }
  };
  traverse(nodes);
  return count;
}
