import { useState, useMemo, useCallback } from 'react';
import {
  Search,
  ExternalLink,
  Trash2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Globe,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  X,
  Layers,
  ChevronsUpDown,
  Lock
} from 'lucide-react';
import { ConfirmDeleteDialog, ActionErrorToast } from './ConfirmDeleteDialog';
import type { BookmarkNode, BookmarkSortField, BookmarkSortOrder } from '../types';
import { useI18n } from '../hooks/useI18n';

interface PrivacyBookmarkListProps {
  bookmarks: BookmarkNode[];
  privateFolderIds: string[];
  onDelete: (id: string) => Promise<void>;
}

interface FlatBookmark {
  id: string;
  title: string;
  url: string;
  path: string;
  dateAdded?: number;
  parentId?: string;
  folderPath: string[];
}

interface FolderNode {
  id: string;
  title: string;
  bookmarkCount: number;
  recursiveCount: number;
  children: FolderNode[];
  isOpen: boolean;
}

export function PrivacyBookmarkList({ bookmarks, privateFolderIds, onDelete }: PrivacyBookmarkListProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<BookmarkSortField>('dateAdded');
  const [sortOrder, setSortOrder] = useState<BookmarkSortOrder>('desc');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [recursiveFilter, setRecursiveFilter] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // 过滤出隐私书签
  const privateBookmarks = useMemo(() => {
    const privateIds = new Set(privateFolderIds);
    const result: BookmarkNode[] = [];

    const filterNode = (node: BookmarkNode): BookmarkNode | null => {
      // 如果节点是隐私文件夹，保留整个子树
      if (privateIds.has(node.id)) {
        return node;
      }

      // 如果是文件夹，递归检查子项
      if (node.children) {
        const filteredChildren: BookmarkNode[] = [];
        for (const child of node.children) {
          const filtered = filterNode(child);
          if (filtered) {
            filteredChildren.push(filtered);
          }
        }

        if (filteredChildren.length > 0) {
          return {
            ...node,
            children: filteredChildren
          };
        }
      }

      return null;
    };

    for (const node of bookmarks) {
      const filtered = filterNode(node);
      if (filtered) {
        result.push(filtered);
      }
    }

    return result;
  }, [bookmarks, privateFolderIds]);

  // 构建目录树（仅隐私文件夹）
  const folderTree = useMemo((): FolderNode[] => {
    const buildTree = (nodes: BookmarkNode[]): FolderNode[] => {
      return nodes
        .filter(node => !node.url)
        .map(node => {
          let bookmarkCount = 0;
          let recursiveCount = 0;

          const countBookmarks = (children: BookmarkNode[]) => {
            children.forEach(child => {
              if (child.url) {
                bookmarkCount++;
                recursiveCount++;
              } else if (child.children) {
                const childCounts = countRecursive(child.children);
                recursiveCount += childCounts;
              }
            });
          };

          const countRecursive = (children: BookmarkNode[]): number => {
            let count = 0;
            children.forEach(child => {
              if (child.url) {
                count++;
              } else if (child.children) {
                count += countRecursive(child.children);
              }
            });
            return count;
          };

          if (node.children) {
            countBookmarks(node.children);
          }

          return {
            id: node.id,
            title: node.title,
            bookmarkCount,
            recursiveCount,
            children: node.children ? buildTree(node.children) : [],
            isOpen: expandedFolders.has(node.id)
          };
        })
        .filter(node => node.recursiveCount > 0 || node.children.length > 0);
    };

    return buildTree(privateBookmarks);
  }, [privateBookmarks, expandedFolders]);

  // 将书签扁平化
  const flatBookmarks = useMemo((): FlatBookmark[] => {
    const result: FlatBookmark[] = [];

    const traverse = (nodes: BookmarkNode[], path: string[], folderPath: string[]) => {
      nodes.forEach(node => {
        if (node.url) {
          result.push({
            id: node.id,
            title: node.title,
            url: node.url,
            path: path.join(' / ') || t('privacy.spaceName'),
            dateAdded: node.dateAdded,
            parentId: node.parentId,
            folderPath: [...folderPath]
          });
        }
        if (node.children) {
          traverse(node.children, [...path, node.title], [...folderPath, node.id]);
        }
      });
    };

    traverse(privateBookmarks, [], []);
    return result;
  }, [privateBookmarks, t]);

  // 获取选中文件夹下的所有书签ID
  const getFolderBookmarkIds = useCallback((folderId: string): string[] => {
    const ids: string[] = [];

    const findFolder = (nodes: BookmarkNode[], targetId: string): BookmarkNode | null => {
      for (const node of nodes) {
        if (node.id === targetId) return node;
        if (node.children) {
          const found = findFolder(node.children, targetId);
          if (found) return found;
        }
      }
      return null;
    };

    const collectIds = (node: BookmarkNode) => {
      if (node.url) {
        ids.push(node.id);
      }
      if (node.children) {
        node.children.forEach(collectIds);
      }
    };

    const folder = findFolder(privateBookmarks, folderId);
    if (folder && folder.children) {
      folder.children.forEach(collectIds);
    }

    return ids;
  }, [privateBookmarks]);

  // 搜索、目录过滤和排序
  const filteredAndSortedBookmarks = useMemo(() => {
    let result = [...flatBookmarks];

    // 目录过滤
    if (selectedFolderId) {
      if (recursiveFilter) {
        const allowedIds = new Set(getFolderBookmarkIds(selectedFolderId));
        result = result.filter(b => allowedIds.has(b.id));
      } else {
        result = result.filter(b => b.parentId === selectedFolderId);
      }
    }

    // 搜索过滤
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      result = result.filter(
        bookmark =>
          bookmark.title.toLowerCase().includes(query) ||
          bookmark.url.toLowerCase().includes(query) ||
          bookmark.path.toLowerCase().includes(query)
      );
    }

    // 排序
    result.sort((a, b) => {
      let comparison = 0;

      switch (sortField) {
        case 'title':
          comparison = a.title.localeCompare(b.title, 'zh-CN');
          break;
        case 'url':
          comparison = a.url.localeCompare(b.url);
          break;
        case 'dateAdded': {
          const dateA = a.dateAdded || 0;
          const dateB = b.dateAdded || 0;
          comparison = dateA - dateB;
          break;
        }
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [flatBookmarks, searchQuery, sortField, sortOrder, selectedFolderId, recursiveFilter, getFolderBookmarkIds]);

  // 处理排序切换
  const handleSort = (field: BookmarkSortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // 获取排序图标
  const getSortIcon = (field: BookmarkSortField) => {
    if (sortField !== field) {
      return <ArrowUpDown size={14} className="text-gray-400" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp size={14} className="text-purple-600" />
    ) : (
      <ArrowDown size={14} className="text-purple-600" />
    );
  };

  // 确认删除：仅移除对应元素，不刷新页面；失败时保留元素并提示
  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    setDeletingId(target.id);
    try {
      await onDelete(target.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('privacy.deleteFailedKept'));
    } finally {
      setDeletingId(null);
    }
  };

  // 格式化日期
  const formatDate = (timestamp?: number) => {
    if (!timestamp) return t('bookmarks.unknown');
    const date = new Date(timestamp);
    return date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  // 获取所有文件夹ID
  const getAllFolderIds = (nodes: FolderNode[]): string[] => {
    const ids: string[] = [];
    const traverse = (nodeList: FolderNode[]) => {
      for (const node of nodeList) {
        ids.push(node.id);
        if (node.children.length > 0) {
          traverse(node.children);
        }
      }
    };
    traverse(nodes);
    return ids;
  };

  // 判断是否所有文件夹都展开
  const allExpanded = useMemo(() => {
    const allIds = getAllFolderIds(folderTree);
    return allIds.length > 0 && allIds.every(id => expandedFolders.has(id));
  }, [folderTree, expandedFolders]);

  // 切换全部展开/收起
  const toggleAllFolders = () => {
    if (allExpanded) {
      setExpandedFolders(new Set());
    } else {
      const allIds = getAllFolderIds(folderTree);
      setExpandedFolders(new Set(allIds));
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
  };

  // 切换文件夹展开状态
  const toggleFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newSet = new Set(expandedFolders);
    if (newSet.has(folderId)) {
      newSet.delete(folderId);
    } else {
      newSet.add(folderId);
    }
    setExpandedFolders(newSet);
  };

  // 选择文件夹
  const selectFolder = (folderId: string) => {
    setSelectedFolderId(selectedFolderId === folderId ? null : folderId);
  };

  // 渲染目录树
  const renderFolderTree = (nodes: FolderNode[], level = 0) => {
    return nodes.map(node => (
      <div key={node.id}>
        <button
          onClick={() => selectFolder(node.id)}
          className={`w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg transition-colors ${
            selectedFolderId === node.id
              ? 'bg-purple-100 text-purple-700'
              : 'hover:bg-gray-100 text-gray-700'
          }`}
          style={{ paddingLeft: `${12 + level * 16}px` }}
        >
          {/* 展开/折叠按钮 */}
          {node.children.length > 0 ? (
            <span
              onClick={(e) => toggleFolder(node.id, e)}
              className="p-0.5 hover:bg-gray-200 rounded"
            >
              {expandedFolders.has(node.id) ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )}
            </span>
          ) : (
            <span className="w-[18px]" />
          )}

          {/* 文件夹图标 */}
          {selectedFolderId === node.id ? (
            <FolderOpen size={16} className="flex-shrink-0" />
          ) : (
            <Folder size={16} className="flex-shrink-0" />
          )}

          {/* 标题 */}
          <span className="flex-1 truncate text-sm">{node.title}</span>

          {/* 书签数量 */}
          <span className={`text-xs px-1.5 py-0.5 rounded-full ${
            selectedFolderId === node.id
              ? 'bg-purple-200 text-purple-800'
              : 'bg-gray-200 text-gray-600'
          }`}>
            {recursiveFilter ? node.recursiveCount : node.bookmarkCount}
          </span>
        </button>

        {/* 子文件夹 */}
        {expandedFolders.has(node.id) && node.children.length > 0 && (
          <div>{renderFolderTree(node.children, level + 1)}</div>
        )}
      </div>
    ));
  };

  // 获取选中文件夹的名称
  const selectedFolderName = useMemo(() => {
    if (!selectedFolderId) return null;

    const findName = (nodes: FolderNode[]): string | null => {
      for (const node of nodes) {
        if (node.id === selectedFolderId) return node.title;
        const found = findName(node.children);
        if (found) return found;
      }
      return null;
    };

    return findName(folderTree) || t('bookmarks.unknownFolder');
  }, [selectedFolderId, folderTree, t]);

  return (
    <div className="h-full flex flex-col">
      {/* 主内容区 - 左右布局 */}
      <div className="flex gap-4 flex-1 min-h-0">
        {/* 左侧目录树 */}
        <div className="w-72 flex-shrink-0 bg-white rounded-xl border border-gray-200 p-4 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-purple-600" />
              <h3 className="font-semibold text-gray-900">{t('privacy.privacyFolders')}</h3>
            </div>
            <button
              onClick={toggleAllFolders}
              title={allExpanded ? t('bookmarks.collapseAll') : t('bookmarks.expandAll')}
              className="p-1.5 text-gray-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
            >
              <ChevronsUpDown className="w-4 h-4" />
            </button>
          </div>

          {/* 全部隐私书签按钮 */}
          <button
            onClick={() => setSelectedFolderId(null)}
            className={`w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg transition-colors mb-2 ${
              selectedFolderId === null
                ? 'bg-purple-100 text-purple-700'
                : 'hover:bg-gray-100 text-gray-700'
            }`}
          >
            <Layers size={16} />
            <span className="flex-1 text-sm">{t('privacy.allPrivacyBookmarks')}</span>
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${
              selectedFolderId === null
                ? 'bg-purple-200 text-purple-800'
                : 'bg-gray-200 text-gray-600'
            }`}>
              {flatBookmarks.length}
            </span>
          </button>

          {/* 递归开关 */}
          <label className="flex items-center gap-2 px-3 py-2 cursor-pointer text-sm text-gray-600 hover:bg-gray-50 rounded-lg mb-2">
            <input
              type="checkbox"
              checked={recursiveFilter}
              onChange={(e) => setRecursiveFilter(e.target.checked)}
              className="w-4 h-4 text-purple-600 rounded border-gray-300 focus:ring-purple-500"
            />
            <span>{t('bookmarks.includeSubfolders')}</span>
          </label>

          <div className="border-t border-gray-200 my-2" />

          {/* 目录树 - 可滚动 */}
          <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
            {renderFolderTree(folderTree)}
          </div>
        </div>

        {/* 右侧内容区 */}
        <div className="flex-1 flex flex-col gap-4 min-w-0">
          {/* 搜索栏 */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 flex-shrink-0">
            <div className="relative">
              <Search
                size={20}
                className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                placeholder={t('privacy.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-10 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none transition-all"
              />
              {searchQuery && (
                <button
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {/* 统计信息 */}
            <div className="flex items-center gap-4 mt-4 text-sm text-gray-500">
              {selectedFolderId ? (
                <>
                  <span className="text-purple-600 font-medium">
                    {t('privacy.currentFolder', { name: selectedFolderName ?? '' })}
                  </span>
                  <span className="text-gray-300">|</span>
                </>
              ) : null}
              <span>{t('privacy.totalCount', { count: filteredAndSortedBookmarks.length })}</span>
              {searchQuery && (
                <>
                  <span className="text-gray-300">|</span>
                  <span className="text-purple-600">
                    {t('privacy.searchResultCount', { count: filteredAndSortedBookmarks.length })}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 排序工具栏 */}
          <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
            <span className="text-sm text-gray-500 mr-2">{t('bookmarks.sortLabel')}</span>
            <button
              onClick={() => handleSort('title')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors ${
                sortField === 'title'
                  ? 'bg-purple-100 text-purple-700'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t('bookmarks.sortName')}
              {getSortIcon('title')}
            </button>
            <button
              onClick={() => handleSort('dateAdded')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors ${
                sortField === 'dateAdded'
                  ? 'bg-purple-100 text-purple-700'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t('bookmarks.sortAdded')}
              {getSortIcon('dateAdded')}
            </button>
            <button
              onClick={() => handleSort('url')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors ${
                sortField === 'url'
                  ? 'bg-purple-100 text-purple-700'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              URL
              {getSortIcon('url')}
            </button>
          </div>

          {/* 书签列表 */}
          {filteredAndSortedBookmarks.length === 0 ? (
            <div className="flex-1 flex items-center justify-center bg-white rounded-xl border border-gray-200 min-h-[300px]">
              <div className="text-center py-16">
                <div className="w-20 h-20 bg-purple-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Lock size={40} className="text-purple-400" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2">
                  {searchQuery ? t('privacy.noMatch') : t('privacy.empty')}
                </h3>
                <p className="text-gray-500">
                  {searchQuery ? t('privacy.tryOtherKeywords') : t('privacy.emptyHint')}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex-1 bg-white rounded-xl border border-gray-200 overflow-hidden min-h-0">
              <div className="h-full overflow-y-auto">
                {filteredAndSortedBookmarks.map((bookmark) => (
                  <div
                    key={bookmark.id}
                    className="px-6 py-4 border-b border-gray-100 last:border-0 hover:bg-gray-50 transition-colors"
                  >
                    <div className="flex items-start gap-4">
                      {/* 图标 */}
                      <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Globe size={20} className="text-purple-600" />
                      </div>

                      {/* 内容 */}
                      <div className="flex-1 min-w-0">
                        {/* 标题 */}
                        <h4 className="font-medium text-gray-900 truncate">
                          {bookmark.title || t('bookmarks.untitled')}
                        </h4>

                        {/* URL */}
                        <a
                          href={bookmark.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-purple-600 hover:underline block truncate mt-1"
                          title={bookmark.url}
                        >
                          {bookmark.url}
                        </a>

                        {/* 路径和日期 */}
                        <div className="flex items-center gap-2 mt-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-600 text-xs rounded-full">
                            <Lock size={10} />
                            {bookmark.path}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-600 text-xs rounded-full">
                            {formatDate(bookmark.dateAdded)}
                          </span>
                        </div>
                      </div>

                      {/* 操作按钮 */}
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <a
                          href={bookmark.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 text-gray-400 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                          title={t('common.visitLink')}
                        >
                          <ExternalLink size={18} />
                        </a>
                        <button
                          onClick={() => setPendingDelete({ id: bookmark.id, title: bookmark.title || t('bookmarks.thisBookmark') })}
                          disabled={deletingId === bookmark.id}
                          className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                          title={t('bookmarks.deleteTitle')}
                        >
                          {deletingId === bookmark.id ? (
                            <div className="w-4 h-4 border-2 border-gray-300 border-t-red-600 rounded-full animate-spin" />
                          ) : (
                            <Trash2 size={18} />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDeleteDialog
        open={Boolean(pendingDelete)}
        title={t('privacy.deleteTitle')}
        description={t('privacy.deleteConfirm', { title: pendingDelete?.title || t('bookmarks.thisBookmark') })}
        isDeleting={deletingId !== null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ActionErrorToast message={actionError} onDismiss={() => setActionError(null)} />
    </div>
  );
}
