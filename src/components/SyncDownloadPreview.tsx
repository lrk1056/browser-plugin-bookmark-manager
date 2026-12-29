import { useState, useMemo, useCallback } from 'react';
import {
  X,
  Cloud,
  CheckCircle,
  AlertTriangle,
  Link,
  ExternalLink,
  Search,
  ChevronDown,
  ChevronRight,
  Shield,
  FolderOpen,
  Loader2,
  ArrowRight,
  Folder,
  Globe,
  Trash2,
  Copy,
  Replace,
} from 'lucide-react';
import type { BookmarkNode } from '../types';
import { useI18n } from '../hooks/useI18n';
import { getTranslator } from '../i18n';

interface SyncDownloadPreviewProps {
  bookmarks: BookmarkNode[];       // 本地书签
  cloudBookmarks: BookmarkNode[];  // 云端书签
  onClose: () => void;
  onMerge: (selectedBookmarks: BookmarkNode[], targetFolderId: string, createNewFolder: boolean, newFolderName: string) => Promise<void>;
}

interface FlatBookmark {
  id: string;
  title: string;
  url: string;
  path: string;
  node: BookmarkNode;
}

interface ConflictItem {
  cloud: FlatBookmark;
  local: FlatBookmark;
  diffFields: { field: string; cloud: string; local: string }[];
}

// 将书签树扁平化为数组
function flattenBookmarks(nodes: BookmarkNode[], parentPath = '', rootLabel = getTranslator()('common.rootFolder')): FlatBookmark[] {
  const results: FlatBookmark[] = [];

  const traverse = (nodeList: BookmarkNode[], currentPath: string) => {
    for (const node of nodeList) {
      const path = currentPath ? `${currentPath} / ${node.title}` : node.title;
      if (node.url) {
        results.push({
          id: node.id || `cloud_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          title: node.title || '',
          url: node.url,
          path: currentPath || rootLabel,
          node,
        });
      }
      if (node.children) {
        traverse(node.children, path);
      }
    }
  };

  traverse(nodes, parentPath);
  return results;
}

// 收集所有文件夹
function collectFolders(nodes: BookmarkNode[], depth = 0): Array<{ id: string; title: string; depth: number }> {
  const folders: Array<{ id: string; title: string; depth: number }> = [];

  const traverse = (nodeList: BookmarkNode[], currentDepth: number) => {
    for (const node of nodeList) {
      if (!node.url) {
        folders.push({ id: node.id, title: node.title, depth: currentDepth });
        if (node.children) {
          traverse(node.children, currentDepth + 1);
        }
      }
    }
  };

  traverse(nodes, depth);
  return folders;
}

// 获取 URL 集合
function collectUrls(nodes: BookmarkNode[]): Set<string> {
  const urls = new Set<string>();

  const traverse = (nodeList: BookmarkNode[]) => {
    for (const node of nodeList) {
      if (node.url) {
        urls.add(node.url);
      }
      if (node.children) {
        traverse(node.children);
      }
    }
  };

  traverse(nodes);
  return urls;
}

// 获取 URL 到书签的映射
function buildUrlMap(nodes: BookmarkNode[], rootLabel = getTranslator()('common.rootFolder')): Map<string, FlatBookmark> {
  const map = new Map<string, FlatBookmark>();

  const traverse = (nodeList: BookmarkNode[], currentPath = '') => {
    for (const node of nodeList) {
      const path = currentPath ? `${currentPath} / ${node.title}` : node.title;
      if (node.url) {
        map.set(node.url, {
          id: node.id,
          title: node.title || '',
          url: node.url,
          path: currentPath || rootLabel,
          node,
        });
      }
      if (node.children) {
        traverse(node.children, path);
      }
    }
  };

  traverse(nodes);
  return map;
}

type ViewTab = 'new' | 'conflict' | 'duplicate' | 'tree';

// 颜色映射
const colorMap: Record<string, { border: string; text: string; bg: string; bgLight: string }> = {
  green: { border: 'border-green-500', text: 'text-green-600', bg: 'bg-green-500', bgLight: 'bg-green-100' },
  orange: { border: 'border-orange-500', text: 'text-orange-600', bg: 'bg-orange-500', bgLight: 'bg-orange-100' },
  gray: { border: 'border-gray-500', text: 'text-gray-600', bg: 'bg-gray-500', bgLight: 'bg-gray-100' },
  blue: { border: 'border-blue-500', text: 'text-blue-600', bg: 'bg-blue-500', bgLight: 'bg-blue-100' },
};

// 收集文件夹统计
function collectFolderStats(nodes: BookmarkNode[]): Array<{ path: string; count: number }> {
  const folderCounts: Record<string, number> = {};

  const traverse = (nodeList: BookmarkNode[], path: string) => {
    for (const node of nodeList) {
      if (!node.url) {
        const currentPath = path ? `${path} / ${node.title}` : node.title;
        const bookmarkCount = countBookmarks(node);
        folderCounts[currentPath] = (folderCounts[currentPath] || 0) + bookmarkCount;
        if (node.children) {
          traverse(node.children, currentPath);
        }
      }
    }
  };

  traverse(nodes, '');
  return Object.entries(folderCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([path, count]) => ({ path, count }));
}

function countBookmarks(node: BookmarkNode): number {
  if (node.url) return 1;
  if (!node.children) return 0;
  return node.children.reduce((sum, child) => sum + countBookmarks(child), 0);
}

// 云端树视图组件
interface CloudTreeNodeProps {
  node: BookmarkNode;
  depth: number;
  selectedUrls: Set<string>;
  onToggle: (url: string) => void;
}

function CloudTreeNode({ node, depth, selectedUrls, onToggle }: CloudTreeNodeProps) {
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children && node.children.length > 0;
  const bookmarkCount = countBookmarks(node);

  const handleClick = () => {
    if (hasChildren) {
      setExpanded(!expanded);
    }
  };

  // 文件夹节点
  if (!node.url) {
    return (
      <div>
        <div
          className="flex items-center gap-2 py-2 px-3 rounded-lg cursor-pointer hover:bg-gray-100 transition-colors"
          style={{ paddingLeft: `${depth * 16 + 12}px` }}
          onClick={handleClick}
        >
          {hasChildren ? (
            expanded ? (
              <ChevronDown size={16} className="text-gray-400" />
            ) : (
              <ChevronRight size={16} className="text-gray-400" />
            )
          ) : (
            <span className="w-4" />
          )}
          <Folder size={16} className="text-yellow-500 flex-shrink-0" />
          <span className="truncate text-sm flex-1">{node.title}</span>
          <span className="text-xs text-gray-400">{bookmarkCount}</span>
        </div>
        {hasChildren && expanded && (
          <div>
            {node.children!.map((child) => (
              <CloudTreeNode
                key={child.id}
                node={child}
                depth={depth + 1}
                selectedUrls={selectedUrls}
                onToggle={onToggle}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 书签节点
  const isSelected = selectedUrls.has(node.url);
  return (
    <div
      className={`flex items-center gap-2 py-1.5 px-3 rounded-lg cursor-pointer transition-colors ${
        isSelected ? 'bg-green-50' : 'hover:bg-gray-50'
      }`}
      style={{ paddingLeft: `${depth * 16 + 28}px` }}
      onClick={() => onToggle(node.url!)}
    >
      <input
        type="checkbox"
        checked={isSelected}
        onChange={() => onToggle(node.url!)}
        className="w-4 h-4 rounded text-green-600 focus:ring-green-500"
      />
      <Link size={14} className="text-blue-500 flex-shrink-0" />
      <span className="truncate text-sm flex-1">{node.title}</span>
      <a
        href={node.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-gray-400 hover:text-blue-500"
        onClick={(e) => e.stopPropagation()}
      >
        <ExternalLink size={14} />
      </a>
    </div>
  );
}

export function SyncDownloadPreview({
  bookmarks,
  cloudBookmarks,
  onClose,
  onMerge,
}: SyncDownloadPreviewProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ViewTab>('new');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedNew, setSelectedNew] = useState<Set<string>>(new Set());
  const [selectedConflict, setSelectedConflict] = useState<Set<string>>(new Set());
  const [createNewFolder, setCreateNewFolder] = useState(true);
  const [newFolderName, setNewFolderName] = useState(t('sync.downloadPreview.defaultFolderName'));
  const [selectedFolderId, setSelectedFolderId] = useState<string>('root');
  const [isMerging, setIsMerging] = useState(false);
  const [mergeProgress, setMergeProgress] = useState<{ current: number; total: number } | null>(null);
  const [expandedConflicts, setExpandedConflicts] = useState<Set<string>>(new Set());
  const [conflictStrategy, setConflictStrategy] = useState<'cloud' | 'local' | 'both'>('cloud');
  const [treeSelectedUrls, setTreeSelectedUrls] = useState<Set<string>>(new Set());

  // 云端树视图中切换书签选中状态
  const toggleTreeBookmark = useCallback((url: string) => {
    setTreeSelectedUrls(prev => {
      const newSet = new Set(prev);
      if (newSet.has(url)) {
        newSet.delete(url);
      } else {
        newSet.add(url);
      }
      return newSet;
    });
  }, []);

  // 本地和云端书签数据
  const localUrlMap = useMemo(() => buildUrlMap(bookmarks, t('sync.downloadPreview.rootFolder')), [bookmarks, t]);
  const localUrls = useMemo(() => collectUrls(bookmarks), [bookmarks]);
  const cloudFlat = useMemo(() => flattenBookmarks(cloudBookmarks, '', t('sync.downloadPreview.rootFolder')), [cloudBookmarks, t]);
  const folders = useMemo(() => collectFolders(bookmarks), [bookmarks]);

  // 分析差异
  const analysis = useMemo(() => {
    const newBookmarks: FlatBookmark[] = [];
    const duplicateBookmarks: FlatBookmark[] = [];
    const conflictBookmarks: ConflictItem[] = [];

    for (const cloudBm of cloudFlat) {
      if (localUrls.has(cloudBm.url)) {
        const localBm = localUrlMap.get(cloudBm.url)!;
        // 检查是否有冲突（标题或路径不同）
        const diffFields: { field: string; cloud: string; local: string }[] = [];
        if (cloudBm.title !== localBm.title) {
          diffFields.push({ field: t('sync.downloadPreview.colTitle'), cloud: cloudBm.title, local: localBm.title });
        }
        if (cloudBm.path !== localBm.path) {
          diffFields.push({ field: t('sync.downloadPreview.colFolder'), cloud: cloudBm.path, local: localBm.path });
        }

        if (diffFields.length > 0) {
          conflictBookmarks.push({ cloud: cloudBm, local: localBm, diffFields });
        } else {
          duplicateBookmarks.push(cloudBm);
        }
      } else {
        newBookmarks.push(cloudBm);
      }
    }

    // 域名统计
    const domainCount: Record<string, number> = {};
    for (const bm of cloudFlat) {
      try {
        const url = new URL(bm.url);
        const domain = url.hostname.replace(/^www\./, '');
        domainCount[domain] = (domainCount[domain] || 0) + 1;
      } catch {
        // 无效 URL
      }
    }

    return {
      total: cloudFlat.length,
      newCount: newBookmarks.length,
      duplicateCount: duplicateBookmarks.length,
      conflictCount: conflictBookmarks.length,
      newBookmarks,
      duplicateBookmarks,
      conflictBookmarks,
      topDomains: Object.entries(domainCount)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5),
      folderStats: collectFolderStats(cloudBookmarks),
    };
  }, [cloudFlat, localUrls, localUrlMap, cloudBookmarks, t]);

  // 过滤新书签
  const filteredNewBookmarks = useMemo(() => {
    if (!searchTerm.trim()) return analysis.newBookmarks;
    const term = searchTerm.toLowerCase();
    return analysis.newBookmarks.filter(
      bm =>
        bm.title.toLowerCase().includes(term) ||
        bm.url.toLowerCase().includes(term) ||
        bm.path.toLowerCase().includes(term)
    );
  }, [analysis.newBookmarks, searchTerm]);

  // 过滤冲突书签
  const filteredConflicts = useMemo(() => {
    if (!searchTerm.trim()) return analysis.conflictBookmarks;
    const term = searchTerm.toLowerCase();
    return analysis.conflictBookmarks.filter(
      item =>
        item.cloud.title.toLowerCase().includes(term) ||
        item.cloud.url.toLowerCase().includes(term) ||
        item.local.title.toLowerCase().includes(term)
    );
  }, [analysis.conflictBookmarks, searchTerm]);

  // 过滤重复书签
  const filteredDuplicates = useMemo(() => {
    if (!searchTerm.trim()) return analysis.duplicateBookmarks;
    const term = searchTerm.toLowerCase();
    return analysis.duplicateBookmarks.filter(
      bm =>
        bm.title.toLowerCase().includes(term) ||
        bm.url.toLowerCase().includes(term)
    );
  }, [analysis.duplicateBookmarks, searchTerm]);

  // {t('sync.downloadPreview.selectAll')}/{t('common.cancel')}{t('sync.downloadPreview.selectAll')}（新书签）
  const toggleSelectAllNew = useCallback(() => {
    if (selectedNew.size === filteredNewBookmarks.length) {
      setSelectedNew(new Set());
    } else {
      setSelectedNew(new Set(filteredNewBookmarks.map(bm => bm.id)));
    }
  }, [selectedNew, filteredNewBookmarks]);

  // {t('sync.downloadPreview.selectAll')}/{t('common.cancel')}{t('sync.downloadPreview.selectAll')}（冲突书签）
  const toggleSelectAllConflict = useCallback(() => {
    if (selectedConflict.size === filteredConflicts.length) {
      setSelectedConflict(new Set());
    } else {
      setSelectedConflict(new Set(filteredConflicts.map(item => item.cloud.id)));
    }
  }, [selectedConflict, filteredConflicts]);

  // 切换单个新书签选择
  const toggleNewBookmark = (id: string) => {
    const newSet = new Set(selectedNew);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedNew(newSet);
  };

  // 切换单个冲突书签选择
  const toggleConflictBookmark = (id: string) => {
    const newSet = new Set(selectedConflict);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedConflict(newSet);
  };

  // 切换冲突展开状态
  const toggleConflictExpand = (id: string) => {
    const newSet = new Set(expandedConflicts);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setExpandedConflicts(newSet);
  };

  // 执行合并
  const handleMerge = async () => {
    // 收集选中的书签
    const selectedBookmarks: BookmarkNode[] = [];

    // 添加选中的新书签
    for (const bm of analysis.newBookmarks) {
      if (selectedNew.has(bm.id)) {
        selectedBookmarks.push(bm.node);
      }
    }

    // 添加选中的冲突书签（根据策略处理）
    for (const item of analysis.conflictBookmarks) {
      if (selectedConflict.has(item.cloud.id)) {
        if (conflictStrategy === 'cloud') {
          // 覆盖：用云端版本
          selectedBookmarks.push(item.cloud.node);
        } else if (conflictStrategy === 'both') {
          // 两者都保留：添加云端版本
          selectedBookmarks.push(item.cloud.node);
        }
        // 'local' 策略：不添加，保留本地
      }
    }

    // 添加树视图选中的书签
    if (activeTab === 'tree') {
      for (const bm of cloudFlat) {
        if (treeSelectedUrls.has(bm.url)) {
          // 排除已存在于本地的
          if (!localUrls.has(bm.url)) {
            selectedBookmarks.push(bm.node);
          }
        }
      }
    }

    if (selectedBookmarks.length === 0) {
      return;
    }

    setIsMerging(true);
    setMergeProgress({ current: 0, total: selectedBookmarks.length });

    try {
      await onMerge(
        selectedBookmarks,
        selectedFolderId,
        createNewFolder,
        newFolderName.trim() || t('sync.downloadPreview.defaultFolderName')
      );
      onClose();
    } catch (error) {
      console.error(t('sync.downloadPreview.mergeFailedPrefix'), error);
    } finally {
      setIsMerging(false);
      setMergeProgress(null);
    }
  };

  // 批量操作：{t('sync.downloadPreview.selectAll')}新增书签
  const selectAllNew = useCallback(() => {
    setSelectedNew(new Set(filteredNewBookmarks.map(bm => bm.id)));
  }, [filteredNewBookmarks]);

  // 批量操作：{t('common.cancel')}{t('sync.downloadPreview.selectAll')}新增书签
  const selectNoneNew = useCallback(() => {
    setSelectedNew(new Set());
  }, []);

  // 批量操作：{t('sync.downloadPreview.selectAll')}冲突书签
  const selectAllConflict = useCallback(() => {
    setSelectedConflict(new Set(filteredConflicts.map(item => item.cloud.id)));
  }, [filteredConflicts]);

  // 批量操作：{t('common.cancel')}{t('sync.downloadPreview.selectAll')}冲突书签
  const selectNoneConflict = useCallback(() => {
    setSelectedConflict(new Set());
  }, []);

  // 批量操作：{t('sync.downloadPreview.selectAll')}树视图书签
  const selectAllTree = useCallback(() => {
    const urls = new Set<string>();
    const term = searchTerm.toLowerCase();
    for (const bm of cloudFlat) {
      if (!term || bm.title.toLowerCase().includes(term) || bm.url.toLowerCase().includes(term)) {
        urls.add(bm.url);
      }
    }
    setTreeSelectedUrls(urls);
  }, [cloudFlat, searchTerm]);

  // 批量操作：{t('common.cancel')}{t('sync.downloadPreview.selectAll')}树视图书签
  const selectNoneTree = useCallback(() => {
    setTreeSelectedUrls(new Set());
  }, []);

  // 计算选中的总数
  const selectedTotal = activeTab === 'tree'
    ? treeSelectedUrls.size
    : selectedNew.size + selectedConflict.size;
  const canMerge = selectedTotal > 0;

  // 获取当前列表
  const getCurrentList = () => {
    switch (activeTab) {
      case 'new':
        return filteredNewBookmarks;
      case 'conflict':
        return filteredConflicts;
      case 'duplicate':
        return filteredDuplicates;
      case 'tree':
        return cloudFlat;
      default:
        return [];
    }
  };

  const currentList = getCurrentList();
  const hasItems = currentList.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-white rounded-2xl w-full max-w-5xl md:max-w-4xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between p-4 md:p-6 border-b bg-gradient-to-r from-blue-50 to-purple-50">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 text-blue-600 rounded-xl">
              <Cloud size={20} className="md:size-24" />
            </div>
            <div>
              <h3 className="text-lg md:text-xl font-bold text-gray-900">{t('sync.downloadPreview.title')}</h3>
              <p className="text-sm text-gray-500">
                {t('sync.downloadPreview.description', { count: analysis.total })}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-200 rounded-lg transition-colors"
          >
            <X size={20} className="text-gray-500 md:size-24" />
          </button>
        </div>

        {/* 统计卡片 */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 p-4 md:p-6 bg-gray-50 border-b">
          <div className="bg-white rounded-xl p-3 md:p-4 border border-gray-200">
            <div className="text-xl md:text-2xl font-bold text-blue-600">{analysis.total}</div>
            <div className="text-xs md:text-sm text-gray-500">{t('sync.downloadPreview.total')}</div>
          </div>
          <div
            className={`rounded-xl p-3 md:p-4 border cursor-pointer transition-colors ${
              activeTab === 'new'
                ? 'bg-green-50 border-green-300'
                : 'bg-white border-gray-200 hover:border-green-300'
            }`}
            onClick={() => setActiveTab('new')}
          >
            <div className="text-xl md:text-2xl font-bold text-green-600">{analysis.newCount}</div>
            <div className="text-xs md:text-sm text-gray-500">{t('sync.downloadPreview.new')}</div>
          </div>
          <div
            className={`rounded-xl p-3 md:p-4 border cursor-pointer transition-colors ${
              activeTab === 'conflict'
                ? 'bg-orange-50 border-orange-300'
                : 'bg-white border-gray-200 hover:border-orange-300'
            }`}
            onClick={() => setActiveTab('conflict')}
          >
            <div className="text-xl md:text-2xl font-bold text-orange-600">{analysis.conflictCount}</div>
            <div className="text-xs md:text-sm text-gray-500">{t('sync.downloadPreview.conflict')}</div>
          </div>
          <div
            className={`rounded-xl p-3 md:p-4 border cursor-pointer transition-colors ${
              activeTab === 'duplicate'
                ? 'bg-gray-100 border-gray-300'
                : 'bg-white border-gray-200 hover:border-gray-300'
            }`}
            onClick={() => setActiveTab('duplicate')}
          >
            <div className="text-xl md:text-2xl font-bold text-gray-600">{analysis.duplicateCount}</div>
            <div className="text-xs md:text-sm text-gray-500">{t('sync.downloadPreview.duplicate')}</div>
          </div>
        </div>

        {/* 域名和文件夹统计 */}
        {(analysis.topDomains.length > 0 || analysis.folderStats.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-white border-b">
            {/* 域名分布 */}
            {analysis.topDomains.length > 0 && (
              <div className="flex items-start gap-3">
                <Globe className="w-5 h-5 text-blue-500 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-700 mb-2">{t('sync.downloadPreview.domainDist')}</div>
                  <div className="flex flex-wrap gap-1">
                    {analysis.topDomains.map(([domain, count]) => (
                      <span
                        key={domain}
                        className="text-xs px-2 py-1 bg-blue-50 text-blue-700 rounded"
                      >
                        {domain} ({count})
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {/* 文件夹分布 */}
            {analysis.folderStats.length > 0 && (
              <div className="flex items-start gap-3">
                <Folder className="w-5 h-5 text-yellow-500 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-700 mb-2">{t('sync.downloadPreview.folderDist')}</div>
                  <div className="flex flex-wrap gap-1">
                    {analysis.folderStats.map(({ path, count }) => (
                      <span
                        key={path}
                        className="text-xs px-2 py-1 bg-yellow-50 text-yellow-700 rounded truncate"
                        title={path}
                      >
                        {path.split(' / ').pop()} ({count})
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 标签切换 */}
        <div className="flex border-b overflow-x-auto px-4 md:px-6">
          {[
            { id: 'new', label: t('sync.downloadPreview.new'), count: analysis.newCount, color: 'green' },
            { id: 'conflict', label: t('sync.downloadPreview.conflict'), count: analysis.conflictCount, color: 'orange' },
            { id: 'duplicate', label: t('sync.downloadPreview.duplicate'), count: analysis.duplicateCount, color: 'gray' },
            { id: 'tree', label: t('sync.downloadPreview.folderTree'), count: analysis.total, color: 'blue' },
          ].map((tab) => {
            const colors = colorMap[tab.color];
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ViewTab)}
                className={`px-3 md:px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  isActive
                    ? `${colors.border} ${colors.text}`
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab.label}
                <span
                  className={`ml-2 px-2 py-0.5 text-xs rounded-full ${
                    isActive ? `${colors.bgLight} ${colors.text.replace('600', '700')}` : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 搜索和批量操作 */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 border-b bg-gray-50">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('sync.downloadPreview.searchPlaceholder')}
                className="pl-9 pr-4 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none w-full md:w-64"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* 批量操作按钮 */}
          {activeTab !== 'duplicate' && hasItems && (
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-2 mr-2">
                <input
                  type="checkbox"
                  checked={
                    activeTab === 'new'
                      ? selectedNew.size === filteredNewBookmarks.length && filteredNewBookmarks.length > 0
                      : activeTab === 'conflict'
                      ? selectedConflict.size === filteredConflicts.length && filteredConflicts.length > 0
                      : activeTab === 'tree'
                      ? treeSelectedUrls.size === cloudFlat.length && cloudFlat.length > 0
                      : false
                  }
                  onChange={
                    activeTab === 'new'
                      ? toggleSelectAllNew
                      : activeTab === 'conflict'
                      ? toggleSelectAllConflict
                      : activeTab === 'tree'
                      ? selectAllTree
                      : () => {}
                  }
                  className="w-4 h-4 rounded"
                />
                <span className="text-sm text-gray-600">
                  {activeTab === 'tree' ? treeSelectedUrls.size : activeTab === 'new' ? selectedNew.size : selectedConflict.size}/{currentList.length}
                </span>
              </div>

              {/* 快捷操作按钮 */}
              {activeTab === 'new' && (
                <>
                  <button
                    onClick={selectAllNew}
                    className="text-xs px-2 py-1 bg-green-100 text-green-700 rounded hover:bg-green-200 transition-colors"
                  >
                    {t('sync.downloadPreview.selectAll')}
                  </button>
                  <button
                    onClick={selectNoneNew}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200 transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </>
              )}
              {activeTab === 'conflict' && (
                <>
                  <button
                    onClick={selectAllConflict}
                    className="text-xs px-2 py-1 bg-orange-100 text-orange-700 rounded hover:bg-orange-200 transition-colors"
                  >
                    {t('sync.downloadPreview.selectAll')}
                  </button>
                  <button
                    onClick={selectNoneConflict}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200 transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </>
              )}
              {activeTab === 'tree' && (
                <>
                  <button
                    onClick={selectAllTree}
                    className="text-xs px-2 py-1 bg-blue-100 text-blue-700 rounded hover:bg-blue-200 transition-colors"
                  >
                    {t('sync.downloadPreview.selectAll')}
                  </button>
                  <button
                    onClick={selectNoneTree}
                    className="text-xs px-2 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200 transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* 书签列表 */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'new' && (
            <div className="space-y-2">
              {filteredNewBookmarks.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  {searchTerm ? t('sync.downloadPreview.noMatch') : t('sync.downloadPreview.noNewBookmarks')}
                </div>
              ) : (
                filteredNewBookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border transition-colors ${
                      selectedNew.has(bm.id)
                        ? 'bg-green-50 border-green-300'
                        : 'bg-white border-gray-200 hover:border-green-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedNew.has(bm.id)}
                      onChange={() => toggleNewBookmark(bm.id)}
                      className="w-4 h-4 mt-1 rounded text-green-600 focus:ring-green-500"
                    />
                    <Link className="w-4 h-4 mt-1 text-green-500 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 truncate">{bm.title}</div>
                      <div className="text-xs text-green-600 truncate flex items-center gap-1">
                        {bm.url.startsWith('https://') ? (
                          <Shield className="w-3 h-3" />
                        ) : null}
                        {bm.url}
                      </div>
                      <div className="text-xs text-gray-400 mt-1">📁 {bm.path}</div>
                    </div>
                    <a
                      href={bm.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-gray-400 hover:text-blue-500"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'conflict' && (
            <div className="space-y-2">
              {filteredConflicts.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  {searchTerm ? t('sync.downloadPreview.noMatch') : t('sync.downloadPreview.noConflictBookmarks')}
                </div>
              ) : (
                filteredConflicts.map((item) => (
                  <div
                    key={item.cloud.id}
                    className={`border rounded-lg transition-colors ${
                      selectedConflict.has(item.cloud.id)
                        ? 'bg-orange-50 border-orange-300'
                        : 'bg-white border-gray-200'
                    }`}
                  >
                    <div className="flex items-start gap-3 p-3">
                      <input
                        type="checkbox"
                        checked={selectedConflict.has(item.cloud.id)}
                        onChange={() => toggleConflictBookmark(item.cloud.id)}
                        className="w-4 h-4 mt-1 rounded text-orange-600 focus:ring-orange-500"
                      />
                      <AlertTriangle className="w-4 h-4 mt-1 text-orange-500 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-gray-900 truncate">
                          {item.cloud.title}
                        </div>
                        <div className="text-xs text-orange-600 truncate">{item.cloud.url}</div>
                        <div className="flex gap-2 mt-1">
                          {item.diffFields.map((diff) => (
                            <span
                              key={diff.field}
                              className="text-xs px-2 py-0.5 bg-orange-100 text-orange-700 rounded"
                            >
                              {t('sync.downloadPreview.fieldDiff', { field: diff.field })}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={() => toggleConflictExpand(item.cloud.id)}
                        className="text-gray-400 hover:text-gray-600"
                      >
                        {expandedConflicts.has(item.cloud.id) ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {expandedConflicts.has(item.cloud.id) && (
                      <div className="px-3 pb-3">
                        <div className="bg-gray-50 rounded-lg p-3 space-y-2">
                          <div className="text-xs font-medium text-gray-500">{t('sync.downloadPreview.diffDetail')}</div>
                          {item.diffFields.map((diff) => (
                            <div key={diff.field} className="grid grid-cols-2 gap-2 text-xs">
                              <div className="bg-white p-2 rounded border">
                                <div className="text-gray-400 mb-1">{t('sync.downloadPreview.cloudVersion')}{diff.field}</div>
                                <div className="text-gray-800">{diff.cloud}</div>
                              </div>
                              <div className="bg-white p-2 rounded border">
                                <div className="text-gray-400 mb-1">{t('sync.downloadPreview.localVersion')}{diff.field}</div>
                                <div className="text-gray-800">{diff.local}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'duplicate' && (
            <div className="space-y-2">
              {filteredDuplicates.length === 0 ? (
                <div className="text-center py-12 text-gray-500">
                  {searchTerm ? t('sync.downloadPreview.noMatch') : t('sync.downloadPreview.noDuplicateBookmarks')}
                </div>
              ) : (
                filteredDuplicates.map((bm) => (
                  <div
                    key={bm.id}
                    className="flex items-start gap-3 p-3 bg-gray-50 border border-gray-200 rounded-lg opacity-60"
                  >
                    <CheckCircle className="w-4 h-4 mt-1 text-gray-400 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-700 truncate">{bm.title}</div>
                      <div className="text-xs text-gray-500 truncate">{bm.url}</div>
                      <div className="text-xs text-gray-400 mt-1">📁 {bm.path}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* 文件夹树视图 */}
          {activeTab === 'tree' && (
            <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
              <div className="max-h-[400px] overflow-auto">
                {cloudBookmarks.map((node) => (
                  <CloudTreeNode
                    key={node.id}
                    node={node}
                    depth={0}
                    selectedUrls={treeSelectedUrls}
                    onToggle={toggleTreeBookmark}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 底部操作区 */}
        <div className="p-6 border-t bg-gray-50 space-y-4">
          {/* 目标文件夹选择 */}
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <input
                type="radio"
                checked={createNewFolder}
                onChange={() => setCreateNewFolder(true)}
                className="w-4 h-4 text-blue-600"
              />
              <span className="text-sm text-gray-700">{t('sync.downloadPreview.createNewFolder')}</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="radio"
                checked={!createNewFolder}
                onChange={() => setCreateNewFolder(false)}
                className="w-4 h-4 text-blue-600"
              />
              <span className="text-sm text-gray-700">{t('sync.downloadPreview.importToExisting')}</span>
            </div>
          </div>

          {createNewFolder ? (
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t('sync.downloadPreview.folderNamePlaceholder')}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-gray-400" />
              <select
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white"
              >
                <option value="root">{t('sync.downloadPreview.rootFolder')}</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {'  '.repeat(folder.depth)}{folder.depth > 0 ? '└ ' : ''}{folder.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* 冲突处理策略 */}
          {analysis.conflictCount > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 bg-orange-50 rounded-lg border border-orange-200">
              <div className="flex items-center gap-2 text-orange-700">
                <AlertTriangle className="w-4 h-4" />
                <span className="text-sm font-medium">{t('sync.downloadPreview.conflictStrategy')}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="conflictStrategy"
                    value="cloud"
                    checked={conflictStrategy === 'cloud'}
                    onChange={() => setConflictStrategy('cloud')}
                    className="w-4 h-4 text-blue-600"
                  />
                  <span className="text-sm text-gray-700 flex items-center gap-1">
                    <Replace className="w-3 h-3" /> {t('sync.downloadPreview.strategyOverwrite')}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="conflictStrategy"
                    value="local"
                    checked={conflictStrategy === 'local'}
                    onChange={() => setConflictStrategy('local')}
                    className="w-4 h-4 text-blue-600"
                  />
                  <span className="text-sm text-gray-700 flex items-center gap-1">
                    <Trash2 className="w-3 h-3" /> {t('sync.downloadPreview.strategyKeepLocal')}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="conflictStrategy"
                    value="both"
                    checked={conflictStrategy === 'both'}
                    onChange={() => setConflictStrategy('both')}
                    className="w-4 h-4 text-blue-600"
                  />
                  <span className="text-sm text-gray-700 flex items-center gap-1">
                    <Copy className="w-3 h-3" /> {t('sync.downloadPreview.strategyKeepBoth')}
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* 操作按钮 */}
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-500">
              {selectedTotal > 0 ? (
                <span>
                  {t('sync.downloadPreview.selectedCount', { count: selectedTotal })}
                </span>
              ) : (
                <span className="text-gray-400">{t('sync.downloadPreview.pleaseSelect')}</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="px-6 py-2.5 text-gray-600 hover:bg-gray-200 rounded-xl transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={handleMerge}
                disabled={!canMerge || isMerging}
                className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isMerging ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('sync.downloadPreview.importing', { current: mergeProgress?.current ?? 0, total: mergeProgress?.total ?? 0 })}
                  </>
                ) : (
                  <>
                    <ArrowRight className="w-4 h-4" />
                    {t('sync.downloadPreview.startImportCount', { count: selectedTotal })}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
