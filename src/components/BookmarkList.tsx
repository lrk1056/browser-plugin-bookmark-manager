import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useI18n } from '../hooks/useI18n';
import { getTranslator } from '../i18n';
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
  GripVertical,
  ListOrdered
} from 'lucide-react';
import { ConfirmDeleteDialog, ActionErrorToast } from './ConfirmDeleteDialog';
import type { BookmarkNode, BookmarkSortField, BookmarkSortOrder } from '../types';

interface BookmarkListProps {
  bookmarks: BookmarkNode[];
  onDelete: (id: string) => Promise<void>;
  onDeleteMany: (ids: string[]) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onMove: (id: string, parentId: string, index?: number) => Promise<void>;
}

interface FlatBookmark {
  id: string;
  title: string;
  url: string;
  path: string;
  dateAdded?: number;
  parentId?: string;
  folderPath: string[]; // 用于目录过滤的完整路径
}

interface FolderNode {
  id: string;
  title: string;
  bookmarkCount: number; // 直接包含的书签数
  recursiveCount: number; // 递归包含的书签总数
  children: FolderNode[];
  isOpen: boolean;
}

export function BookmarkList({ bookmarks, onDelete, onDeleteMany, onRename, onMove }: BookmarkListProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<BookmarkSortField>('default');
  const [sortOrder, setSortOrder] = useState<BookmarkSortOrder>('desc'); // 字段排序的默认方向
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [recursiveFilter, setRecursiveFilter] = useState(true); // 是否递归包含子目录
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());

  // 标题双击编辑
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const editCommittedRef = useRef(false);
  // 记录双击前的文件夹选中状态，用于撤销双击中首次单击带来的变化
  const selectionBeforeDblClickRef = useRef<string | null>(null);

  // 拖动排序 / 拖入文件夹
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // 批量选择
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

  // 删除确认弹窗（单条与批量共用）与操作提示
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);
  const [isDeletingMany, setIsDeletingMany] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // 构建目录树
  const folderTree = useMemo((): FolderNode[] => {
    const buildTree = (nodes: BookmarkNode[]): FolderNode[] => {
      return nodes
        .filter(node => !node.url) // 只保留文件夹
        .map(node => {
          // 计算书签数量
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
        .filter(node => node.recursiveCount > 0 || node.children.length > 0); // 只显示非空文件夹
    };

    return buildTree(bookmarks);
  }, [bookmarks, expandedFolders]);

  // 将所有书签扁平化
  const flatBookmarks = useMemo((): FlatBookmark[] => {
    const result: FlatBookmark[] = [];

    const traverse = (nodes: BookmarkNode[], path: string[], folderPath: string[]) => {
      nodes.forEach(node => {
        if (node.url) {
          result.push({
            id: node.id,
            title: node.title,
            url: node.url,
            path: path.join(' / ') || getTranslator()('common.rootFolder'),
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

    traverse(bookmarks, [], []);
    return result;
  }, [bookmarks]);

  // 获取选中文件夹下的所有书签ID（包括子文件夹）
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

    const folder = findFolder(bookmarks, folderId);
    if (folder && folder.children) {
      folder.children.forEach(collectIds);
    }

    return ids;
  }, [bookmarks]);

  // 搜索、目录过滤和排序
  const filteredAndSortedBookmarks = useMemo(() => {
    let result = [...flatBookmarks];

    // 目录过滤
    if (selectedFolderId) {
      if (recursiveFilter) {
        // 递归包含子目录
        const allowedIds = new Set(getFolderBookmarkIds(selectedFolderId));
        result = result.filter(b => allowedIds.has(b.id));
      } else {
        // 仅当前目录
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

    // 排序：{t('bookmarks.sortDefault')}排序保持书签树原有顺序，其余按字段排序
    const compareByField = (a: FlatBookmark, b: FlatBookmark) => {
      if (sortField === 'default') return 0;

      let comparison = 0;
      switch (sortField) {
        case 'title':
          comparison = a.title.localeCompare(b.title, 'zh-CN');
          break;
        case 'url':
          comparison = a.url.localeCompare(b.url);
          break;
        case 'dateAdded':
          comparison = (a.dateAdded || 0) - (b.dateAdded || 0);
          break;
      }

      return sortOrder === 'asc' ? comparison : -comparison;
    };

    result.sort(compareByField);

    return result;
  }, [flatBookmarks, searchQuery, sortField, sortOrder, selectedFolderId, recursiveFilter, getFolderBookmarkIds]);

  // 批量选择：只针对当前筛选/排序后的可见结果
  const visibleIds = useMemo(
    () => filteredAndSortedBookmarks.map(item => item.id),
    [filteredAndSortedBookmarks]
  );
  const selectedVisibleCount = useMemo(
    () => visibleIds.filter(id => selectedIds.has(id)).length,
    [visibleIds, selectedIds]
  );
  const allVisibleSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;

  // 过滤条件变化或书签被删除后，移除已不可见的选中项，避免误删看不见的书签
  useEffect(() => {
    const visible = new Set(visibleIds);
    setSelectedIds(prev => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter(id => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visibleIds]);

  // 部分选中时全选框显示半选态
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedVisibleCount > 0 && !allVisibleSelected;
    }
  }, [selectedVisibleCount, allVisibleSelected]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach(id => next.delete(id));
      } else {
        visibleIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  // 处理排序切换
  const handleSort = (field: BookmarkSortField) => {
    if (field === 'default') {
      setSortField('default');
      return;
    }
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // 获取排序图标
  const getSortIcon = (field: BookmarkSortField) => {
    if (field === 'default') {
      return (
        <ListOrdered
          size={14}
          className={sortField === 'default' ? 'text-blue-600' : 'text-gray-400'}
        />
      );
    }
    if (sortField !== field) {
      return <ArrowUpDown size={14} className="text-gray-400" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp size={14} className="text-blue-600" />
    ) : (
      <ArrowDown size={14} className="text-blue-600" />
    );
  };

  // 查找某文件夹的直接子节点顺序，用于计算拖动后的 index
  const findChildrenIds = (nodes: BookmarkNode[], folderId: string): string[] | null => {
    for (const node of nodes) {
      if (node.id === folderId) return (node.children ?? []).map(child => child.id);
      if (node.children) {
        const found = findChildrenIds(node.children, folderId);
        if (found) return found;
      }
    }
    return null;
  };

  const showActionError = (error: unknown, fallback: string) => {
    setActionError(error instanceof Error ? error.message : fallback);
  };

  // 标题编辑：双击进入，失焦或回车保存，Esc 取消
  const startEdit = (bookmark: FlatBookmark) => {
    editCommittedRef.current = false;
    setEditingId(bookmark.id);
    setEditTitle(bookmark.title);
  };

  const cancelEdit = () => {
    editCommittedRef.current = true;
    setEditingId(null);
  };

  const commitEdit = async () => {
    if (!editingId || editCommittedRef.current) return;
    editCommittedRef.current = true;
    const id = editingId;
    const title = editTitle.trim();
    const original = flatBookmarks.find(item => item.id === id)?.title ?? '';
    setEditingId(null);
    if (!title || title === original) return;
    try {
      await onRename(id, title);
    } catch (error) {
      showActionError(error, t('bookmarks.saveTitleFailed'));
    }
  };

  const clearDragState = () => {
    setDraggingId(null);
    setDragOverId(null);
    setDragOverFolderId(null);
  };

  // 列表内拖动：松开即把新顺序写入浏览器书签，由书签树反映结果
  const handleDropOnBookmark = async (targetId: string) => {
    const sourceId = draggingId;
    clearDragState();
    if (!sourceId || sourceId === targetId) return;

    const source = flatBookmarks.find(item => item.id === sourceId);
    const target = flatBookmarks.find(item => item.id === targetId);
    if (!source || !target) return;
    const targetParentId = target.parentId || target.folderPath[target.folderPath.length - 1];
    if (!targetParentId) return;

    const siblings = findChildrenIds(bookmarks, targetParentId);
    if (!siblings) return;
    const withoutSource = siblings.filter(id => id !== sourceId);
    const targetIndex = withoutSource.indexOf(targetId);
    const index = targetIndex < 0 ? withoutSource.length : targetIndex;

    // 只有{t('bookmarks.sortDefault')}排序能反映浏览器书签顺序，拖拽后自动切回
    setSortField('default');
    try {
      await onMove(sourceId, targetParentId, index);
    } catch (error) {
      showActionError(error, t('bookmarks.reorderFailed'));
    }
  };

  // 拖入左侧文件夹：改变书签所属位置
  const handleDropOnFolder = async (folderId: string) => {
    const sourceId = draggingId;
    clearDragState();
    if (!sourceId) return;
    try {
      await onMove(sourceId, folderId);
    } catch (error) {
      showActionError(error, t('bookmarks.moveFailed'));
    }
  };

  // 确认删除：单条与批量共用，仅移除对应元素，不刷新页面
  const confirmDelete = async () => {
    const ids = pendingDeleteIds;
    if (!ids || ids.length === 0) return;
    setPendingDeleteIds(null);
    const isBatch = ids.length > 1;
    if (isBatch) setIsDeletingMany(true);
    else setDeletingId(ids[0]);
    try {
      if (isBatch) {
        await onDeleteMany(ids);
        setSelectedIds(new Set());
      } else {
        await onDelete(ids[0]);
        setSelectedIds(prev => {
          if (!prev.has(ids[0])) return prev;
          const next = new Set(prev);
          next.delete(ids[0]);
          return next;
        });
      }
    } catch (error) {
      showActionError(error, t('bookmarks.deleteFailed'));
    } finally {
      setDeletingId(null);
      setIsDeletingMany(false);
    }
  };

  const pendingDeleteCount = pendingDeleteIds?.length ?? 0;
  const pendingDeleteTitle = useMemo(
    () => flatBookmarks.find(item => item.id === pendingDeleteIds?.[0])?.title || t('bookmarks.thisBookmark'),
    [flatBookmarks, pendingDeleteIds, t]
  );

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

  // 切换文件夹展开状态（函数式更新，连点也不会丢失状态）
  const toggleFolderExpanded = (folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const toggleFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    toggleFolderExpanded(folderId);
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
          title={t('bookmarks.folderHint')}
          onClick={(e) => {
            if (e.detail > 1) {
              // 双击的第二次点击：撤销首次单击造成的选中变化
              setSelectedFolderId(selectionBeforeDblClickRef.current);
              return;
            }
            selectionBeforeDblClickRef.current = selectedFolderId;
            selectFolder(node.id);
          }}
          onDoubleClick={() => {
            if (node.children.length > 0) toggleFolderExpanded(node.id);
          }}
          onDragOver={(e) => {
            if (!draggingId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDragOverFolderId(node.id);
            // 拖到折叠的文件夹时自动展开，露出内部已有内容
            if (node.children.length > 0 && !expandedFolders.has(node.id)) {
              setExpandedFolders(prev => new Set(prev).add(node.id));
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragOverFolderId(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void handleDropOnFolder(node.id);
          }}
          className={`w-full flex items-center gap-2 px-3 text-left rounded-lg transition-all ${
            draggingId !== null ? 'py-1' : 'py-2'
          } ${
            dragOverFolderId === node.id
              ? 'scale-[0.96] bg-blue-100/70 text-blue-800 ring-2 ring-blue-400'
              : selectedFolderId === node.id
                ? 'bg-blue-100 text-blue-700'
                : 'hover:bg-gray-100 text-gray-700'
          }`}
          style={{ paddingLeft: `${12 + level * 16}px` }}
        >
          {/* 展开/折叠按钮 */}
          {node.children.length > 0 ? (
            <span
              onClick={(e) => {
                e.stopPropagation();
                if (e.detail > 1) return;
                toggleFolder(node.id, e);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className="p-0.5 hover:bg-gray-200 rounded cursor-pointer"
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
              ? 'bg-blue-200 text-blue-800'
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

  // 获取选中文件夹的{t('bookmarks.sortName')}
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
            <h3 className="font-semibold text-gray-900">{t('bookmarks.treeTitle')}</h3>
            <button
              onClick={toggleAllFolders}
              title={allExpanded ? t('bookmarks.collapseAll') : t('bookmarks.expandAll')}
              className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
            >
              <ChevronsUpDown className="w-4 h-4" />
            </button>
          </div>

          {/* 全部书签按钮 */}
          <button
            onClick={() => setSelectedFolderId(null)}
            className={`w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg transition-colors mb-2 ${
              selectedFolderId === null
                ? 'bg-blue-100 text-blue-700'
                : 'hover:bg-gray-100 text-gray-700'
            }`}
          >
            <Layers size={16} />
            <span className="flex-1 text-sm">{t('bookmarks.allBookmarks')}</span>
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${
              selectedFolderId === null
                ? 'bg-blue-200 text-blue-800'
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
              className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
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
                placeholder={t('bookmarks.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-10 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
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
                  <span className="text-blue-600 font-medium">
                    {t('bookmarks.currentFolder', { name: selectedFolderName ?? t('bookmarks.unknownFolder') })}
                  </span>
                  <span className="text-gray-300">|</span>
                </>
              ) : null}
              <span>{t('bookmarks.totalCount', { count: filteredAndSortedBookmarks.length })}</span>
              {searchQuery && (
                <>
                  <span className="text-gray-300">|</span>
                  <span className="text-blue-600">
                    {t('bookmarks.searchResult', { count: filteredAndSortedBookmarks.length })}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 排序工具栏 */}
          <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
            <span className="text-sm text-gray-500 mr-2">{t('bookmarks.sortLabel')}</span>
            <button
              onClick={() => handleSort('default')}
              title={t('bookmarks.defaultSort')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors ${
                sortField === 'default'
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t('bookmarks.sortDefault')}
              {getSortIcon('default')}
            </button>
            <button
              onClick={() => handleSort('title')}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-colors ${
                sortField === 'title'
                  ? 'bg-blue-100 text-blue-700'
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
                  ? 'bg-blue-100 text-blue-700'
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
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              URL
              {getSortIcon('url')}
            </button>
          </div>

          {/* 批量选择操作栏 */}
          <div className="flex items-center justify-between gap-3 flex-wrap flex-shrink-0 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg">
            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  disabled={visibleIds.length === 0}
                  className="w-4 h-4 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                />
                {t('bookmarks.selectAllCurrent')}
              </label>
              <span className="text-sm text-gray-500">{t('bookmarks.selectedX', { count: selectedIds.size })}</span>
              {selectedIds.size > 0 && (
                <button
                  onClick={() => setSelectedIds(new Set())}
                  className="text-sm text-blue-600 hover:underline"
                >
                  {t('bookmarks.clearSelection')}
                </button>
              )}
            </div>
            <button
              onClick={() => setPendingDeleteIds([...selectedIds])}
              disabled={selectedIds.size === 0 || isDeletingMany}
              className="px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 size={14} />
              {isDeletingMany
                ? t('bookmarks.deleting')
                : selectedIds.size > 0 ? t('bookmarks.batchDeleteCount', { count: selectedIds.size }) : t('bookmarks.batchDelete')}
            </button>
          </div>

          {/* 书签列表 */}
          {filteredAndSortedBookmarks.length === 0 ? (
            <div className="flex-1 flex items-center justify-center bg-white rounded-xl border border-gray-200 min-h-[300px]">
              <div className="text-center py-16">
                <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Search size={40} className="text-gray-400" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2">
                  {searchQuery ? t('bookmarks.noMatch') : t('bookmarks.empty')}
                </h3>
                <p className="text-gray-500">
                  {searchQuery ? t('bookmarks.noMatchHint') : t('bookmarks.emptyHint')}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex-1 bg-white rounded-xl border border-gray-200 overflow-hidden min-h-0">
              <div className="h-full overflow-y-auto">
                {filteredAndSortedBookmarks.map((bookmark) => (
                  <div
                    key={bookmark.id}
                    draggable={editingId !== bookmark.id}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', bookmark.id);
                      e.dataTransfer.effectAllowed = 'move';
                      // 用紧凑的拖拽影像替代整行快照，避免遮挡左侧文件夹内容
                      const dragPreview = document.createElement('div');
                      dragPreview.textContent = bookmark.title || bookmark.url;
                      dragPreview.style.cssText = [
                        'position:fixed',
                        'top:-1000px',
                        'left:-1000px',
                        'max-width:180px',
                        'padding:4px 10px',
                        'font-size:12px',
                        'line-height:18px',
                        'white-space:nowrap',
                        'overflow:hidden',
                        'text-overflow:ellipsis',
                        'color:#1d4ed8',
                        'background:#eff6ff',
                        'border:1px solid #93c5fd',
                        'border-radius:8px',
                        'box-shadow:0 2px 8px rgba(0,0,0,0.12)',
                        'pointer-events:none'
                      ].join(';');
                      document.body.appendChild(dragPreview);
                      e.dataTransfer.setDragImage(dragPreview, 12, 10);
                      window.setTimeout(() => dragPreview.remove(), 0);
                      setDraggingId(bookmark.id);
                    }}
                    onDragOver={(e) => {
                      if (!draggingId || draggingId === bookmark.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDragOverId(bookmark.id);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOverId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleDropOnBookmark(bookmark.id);
                    }}
                    onDragEnd={clearDragState}
                    className={`px-6 py-4 border-b border-gray-100 last:border-0 transition-colors ${
                      draggingId === bookmark.id ? 'opacity-50' : ''
                    } ${
                      dragOverId === bookmark.id
                        ? 'bg-blue-50 border-t-2 border-t-blue-500'
                        : 'hover:bg-gray-50'
                    } ${
                      selectedIds.has(bookmark.id) ? 'ring-1 ring-inset ring-blue-200' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      {/* 批量选择 */}
                      <input
                        type="checkbox"
                        draggable={false}
                        checked={selectedIds.has(bookmark.id)}
                        onChange={() => toggleSelect(bookmark.id)}
                        onClick={(e) => e.stopPropagation()}
                        onDragStart={(e) => e.preventDefault()}
                        title={t('bookmarks.selectHint')}
                        className="mt-3 w-4 h-4 flex-shrink-0 accent-blue-600 cursor-pointer"
                      />
                      {/* 拖动把手 */}
                      <div
                        className="mt-2 flex-shrink-0 text-gray-300 hover:text-gray-500 cursor-grab active:cursor-grabbing"
                        title={t('bookmarks.dragHint')}
                      >
                        <GripVertical size={18} />
                      </div>

                      {/* 图标 */}
                      <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Globe size={20} className="text-blue-600" />
                      </div>

                      {/* 内容 */}
                      <div className="flex-1 min-w-0">
                        {/* 标题：双击进入编辑 */}
                        {editingId === bookmark.id ? (
                          <input
                            autoFocus
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onFocus={(e) => e.target.select()}
                            onBlur={() => void commitEdit()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void commitEdit();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelEdit();
                              }
                            }}
                            className="w-full px-2 py-1 font-medium text-gray-900 border border-blue-400 rounded-lg outline-none focus:ring-2 focus:ring-blue-200"
                          />
                        ) : (
                          <h4
                            onDoubleClick={() => startEdit(bookmark)}
                            title={t('bookmarks.dblClickEdit')}
                            className="font-medium text-gray-900 truncate cursor-text select-none"
                          >
                            {bookmark.title || t('bookmarks.untitled')}
                          </h4>
                        )}

                        {/* URL - 更小的字体 */}
                        <a
                          href={bookmark.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-600 hover:underline block truncate mt-1"
                          title={bookmark.url}
                        >
                          {bookmark.url}
                        </a>

                        {/* 路径和日期 - 标签样式 */}
                        <div className="flex items-center gap-2 mt-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-600 text-xs rounded-full">
                            <Folder size={10} />
                            {bookmark.path}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-600 text-xs rounded-full">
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
                          className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title={t('common.visitLink')}
                        >
                          <ExternalLink size={18} />
                        </a>
                        <button
                          onClick={() => setPendingDeleteIds([bookmark.id])}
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

      {/* 删除确认弹窗与失败提示：全项目统一组件 */}
      <ConfirmDeleteDialog
        open={Boolean(pendingDeleteIds && pendingDeleteIds.length > 0)}
        title={pendingDeleteCount > 1 ? t('bookmarks.batchDeleteTitle') : t('bookmarks.deleteTitle')}
        description={pendingDeleteCount > 1 ? t('bookmarks.deleteConfirmMulti', { count: pendingDeleteCount }) : t('bookmarks.deleteConfirmSingle', { title: pendingDeleteTitle })}
        isDeleting={isDeletingMany}
        onCancel={() => setPendingDeleteIds(null)}
        onConfirm={() => void confirmDelete()}
      />
      <ActionErrorToast message={actionError} onDismiss={() => setActionError(null)} />
    </div>
  );
}
