/**
 * 文件夹选择器组件
 * 用于选择指定目录进行递归扫描
 */

import { useState, useMemo, useCallback } from 'react';
import { ChevronRight, ChevronDown, Folder, FolderOpen, Search, X, Check } from 'lucide-react';
import type { BookmarkNode } from '../types';
import { useI18n } from '../hooks/useI18n';

interface FolderSelectorProps {
  bookmarks: BookmarkNode[];
  selectedFolderId: string | null;
  onSelect: (folderId: string | null, folderTitle: string) => void;
  disabled?: boolean;
}

// 树形结构中的文件夹节点
interface FolderTreeNode {
  id: string;
  title: string;
  bookmarkCount: number; // 直接子书签数量
  totalBookmarkCount: number; // 递归总书签数量（包含子文件夹）
  children: FolderTreeNode[];
}

// 扁平化显示的文件夹项
interface FlatFolderItem {
  id: string;
  title: string;
  depth: number;
  hasChildren: boolean;
  totalBookmarkCount: number;
}

/**
 * 将书签树转换为文件夹树
 */
function buildFolderTree(nodes: BookmarkNode[]): FolderTreeNode[] {
  const result: FolderTreeNode[] = [];

  for (const node of nodes) {
    if (!node.url) {
      // 这是一个文件夹
      const children = node.children ? buildFolderTree(node.children) : [];
      const directBookmarks = node.children?.filter(c => c.url).length || 0;
      const childrenBookmarks = children.reduce((sum, c) => sum + c.totalBookmarkCount, 0);

      result.push({
        id: node.id,
        title: node.title,
        bookmarkCount: directBookmarks,
        totalBookmarkCount: directBookmarks + childrenBookmarks,
        children
      });
    }
  }

  return result;
}

/**
 * 统计整个树的总书签数（顶层，不包含在文件夹中的）
 */
function countTotalBookmarksInTree(nodes: BookmarkNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.url) {
      count++;
    } else if (node.children) {
      count += countTotalBookmarksInTree(node.children);
    }
  }
  return count;
}

/**
 * 将文件夹树扁平化为列表（考虑展开状态）
 */
function flattenFolderTree(
  nodes: FolderTreeNode[],
  expandedIds: Set<string>,
  depth: number = 0,
  result: FlatFolderItem[] = []
): FlatFolderItem[] {
  for (const node of nodes) {
    result.push({
      id: node.id,
      title: node.title,
      depth,
      hasChildren: node.children.length > 0,
      totalBookmarkCount: node.totalBookmarkCount
    });

    // 如果当前节点展开，递归添加子节点
    if (expandedIds.has(node.id) && node.children.length > 0) {
      flattenFolderTree(node.children, expandedIds, depth + 1, result);
    }
  }
  return result;
}

/**
 * 根据ID查找文件夹
 */
function findFolderById(nodes: FolderTreeNode[], id: string): FolderTreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children.length > 0) {
      const found = findFolderById(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

/**
 * 获取所有父级文件夹ID（用于展开路径）
 */
function getParentFolderIds(nodes: BookmarkNode[], targetId: string): string[] | null {
  for (const node of nodes) {
    if (node.id === targetId) {
      return [];
    }
    if (node.children) {
      const childIds = node.children
        .filter(c => !c.url)
        .map(c => getParentFolderIds([c], targetId))
        .find(ids => ids !== null);
      if (childIds !== null && childIds !== undefined) {
        return [node.id, ...childIds];
      }
    }
  }
  return null;
}

export function FolderSelector({
  bookmarks,
  selectedFolderId,
  onSelect,
  disabled = false
}: FolderSelectorProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // 构建文件夹树
  const folderTree = useMemo(() => buildFolderTree(bookmarks), [bookmarks]);

  // 计算全部书签数量
  const totalBookmarkCount = useMemo(() => countTotalBookmarksInTree(bookmarks), [bookmarks]);

  // 当前选中的文件夹
  const selectedFolder = useMemo(() => {
    if (!selectedFolderId) return null;
    return findFolderById(folderTree, selectedFolderId);
  }, [folderTree, selectedFolderId]);

  // 根据搜索和展开状态生成显示的列表
  const displayFolders = useMemo(() => {
    if (searchQuery) {
      // 搜索模式：显示所有匹配的文件夹，不考虑展开状态
      const allFolders: FlatFolderItem[] = [];
      const collectAll = (nodes: FolderTreeNode[], depth: number) => {
        for (const node of nodes) {
          allFolders.push({
            id: node.id,
            title: node.title,
            depth,
            hasChildren: node.children.length > 0,
            totalBookmarkCount: node.totalBookmarkCount
          });
          if (node.children.length > 0) {
            collectAll(node.children, depth + 1);
          }
        }
      };
      collectAll(folderTree, 0);

      const query = searchQuery.toLowerCase();
      return allFolders.filter(f => f.title.toLowerCase().includes(query));
    }

    // 普通模式：根据展开状态显示
    return flattenFolderTree(folderTree, expandedIds);
  }, [folderTree, expandedIds, searchQuery]);

  // 切换展开/折叠
  const toggleExpand = useCallback((id: string) => {
    setExpandedIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  }, []);

  // 处理选择
  const handleSelect = useCallback((folderId: string | null, folderTitle: string) => {
    onSelect(folderId, folderTitle);
    setIsOpen(false);
    setSearchQuery('');
  }, [onSelect]);

  // 打开下拉时，如果有选中的文件夹，自动展开其路径
  const handleOpen = useCallback(() => {
    if (disabled) return;
    setIsOpen(true);

    // 如果有选中的文件夹，展开其路径
    if (selectedFolderId) {
      const parentIds = getParentFolderIds(bookmarks, selectedFolderId);
      if (parentIds) {
        setExpandedIds(prev => {
          const newSet = new Set(prev);
          parentIds.forEach(id => newSet.add(id));
          return newSet;
        });
      }
    }
  }, [disabled, selectedFolderId, bookmarks]);

  // 当前显示的书签数量
  const currentBookmarkCount = selectedFolder ? selectedFolder.totalBookmarkCount : totalBookmarkCount;

  return (
    <div className="relative">
      {/* 触发按钮 */}
      <button
        onClick={handleOpen}
        disabled={disabled}
        className={`flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 rounded-xl transition-all duration-200 min-w-[240px] max-w-[400px] ${
          disabled
            ? 'opacity-50 cursor-not-allowed bg-gray-50'
            : 'hover:border-blue-400 hover:shadow-sm cursor-pointer'
        }`}
      >
        <div className="flex-shrink-0 w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center">
          {selectedFolderId ? (
            <FolderOpen className="w-4 h-4 text-blue-600" />
          ) : (
            <Folder className="w-4 h-4 text-blue-600" />
          )}
        </div>
        <div className="flex-1 min-w-0 text-left">
          <div className="text-sm font-medium text-gray-900 truncate">
            {selectedFolder ? selectedFolder.title : t('bookmarks.allBookmarks')}
          </div>
          <div className="text-xs text-gray-500 truncate">
            {t('bookmarks.countBookmarks', { count: currentBookmarkCount })}
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
      </button>

      {/* 下拉面板 */}
      {isOpen && (
        <div className="absolute top-full left-0 mt-2 z-[100] w-[400px] bg-white rounded-xl border border-gray-200 shadow-xl">
          {/* 搜索栏 */}
          <div className="p-3 border-b border-gray-100">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('privacy.searchFoldersShort')}
                className="w-full pl-9 pr-8 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-200 rounded transition-colors"
                >
                  <X className="w-3 h-3 text-gray-400" />
                </button>
              )}
            </div>
          </div>

          {/* 文件夹列表 */}
          <div className="max-h-[320px] overflow-y-auto py-2">
            {/* 全部书签选项 */}
            <button
              onClick={() => handleSelect(null, t('bookmarks.allBookmarks'))}
              className={`w-full px-3 py-2.5 flex items-center gap-2 hover:bg-gray-50 transition-colors ${
                selectedFolderId === null ? 'bg-blue-50/50' : ''
              }`}
            >
              <div className="w-5 flex justify-center">
                {selectedFolderId === null && <Check className="w-4 h-4 text-blue-600" />}
              </div>
              <Folder className="w-4 h-4 text-blue-600 flex-shrink-0" />
              <span className="flex-1 text-sm text-left truncate">{t('bookmarks.allBookmarks')}</span>
              <span className="text-xs text-gray-400 flex-shrink-0">
                {t('bookmarks.countShort', { count: totalBookmarkCount })}
              </span>
            </button>

            <div className="h-px bg-gray-100 my-2" />

            {/* 文件夹树 */}
            {displayFolders.map((folder) => (
              <div
                key={folder.id}
                className={`w-full px-3 py-2 flex items-center gap-1 hover:bg-gray-50 transition-colors ${
                  selectedFolderId === folder.id ? 'bg-blue-50/50' : ''
                }`}
              >
                {/* 缩进 */}
                <div style={{ width: folder.depth * 16 }} className="flex-shrink-0" />

                {/* 选中状态 */}
                <div className="w-5 flex justify-center flex-shrink-0">
                  {selectedFolderId === folder.id && <Check className="w-4 h-4 text-blue-600" />}
                </div>

                {/* 展开/折叠按钮（仅当有子文件夹时显示） */}
                {folder.hasChildren && !searchQuery ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(folder.id);
                    }}
                    className="p-0.5 hover:bg-gray-200 rounded transition-colors flex-shrink-0"
                  >
                    {expandedIds.has(folder.id) ? (
                      <ChevronDown className="w-3 h-3 text-gray-500" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-gray-500" />
                    )}
                  </button>
                ) : (
                  <div className="w-4 flex-shrink-0" />
                )}

                {/* 文件夹图标和名称（可点击选择） */}
                <button
                  onClick={() => handleSelect(folder.id, folder.title)}
                  className="flex-1 flex items-center gap-2 min-w-0 text-left"
                >
                  <Folder className="w-4 h-4 text-amber-500 flex-shrink-0" />
                  <span className="text-sm truncate">{folder.title}</span>
                </button>

                {/* 书签数量 */}
                <span className="text-xs text-gray-400 flex-shrink-0 ml-2">
                  {t('bookmarks.countShort', { count: folder.totalBookmarkCount })}
                </span>
              </div>
            ))}

            {displayFolders.length === 0 && (
              <div className="px-4 py-8 text-center text-gray-400">
                <Folder className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">{t('privacy.noMatchFolders')}</p>
              </div>
            )}
          </div>

          {/* 底部信息 */}
          <div className="px-3 py-2 bg-gray-50 border-t border-gray-100 rounded-b-xl">
            <p className="text-xs text-gray-500 text-center">
              {t('privacy.topFoldersCount', { count: folderTree.length })}
              {expandedIds.size > 0 && !searchQuery && (
                <span className="ml-1">· {t('privacy.expandedCount', { count: expandedIds.size })}</span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* 点击外部关闭 */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[90]"
          onClick={() => setIsOpen(false)}
        />
      )}
    </div>
  );
}
