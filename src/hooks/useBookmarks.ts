import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getBookmarkTree,
  updateBookmarkTitle,
  moveBookmarkNode,
  removeBookmarkNode
} from '../utils/extensionApi';
import { getTranslator } from '../i18n';
import type {
  BookmarkNode, EmptyFolder, DuplicateGroup, DomainCategory, BookmarkStats,
  BookmarkProfile, DuplicateMatchMode
} from '../types';
import {
  findEmptyFolders,
  findDuplicates,
  categorizeByDomain,
  generateBookmarkProfile,
  buildBookmarkPathMap
} from '../utils/bookmarkHelpers';

// 由书签树直接计算统计，供首次加载与本地变更共用
function computeStats(rootNodes: BookmarkNode[]): BookmarkStats {
  let totalBookmarks = 0;
  let totalFolders = 0;
  let maxDepth = 0;

  const traverse = (nodes: BookmarkNode[], depth: number) => {
    if (depth > maxDepth) maxDepth = depth;
    nodes.forEach(node => {
      if (node.url) totalBookmarks++;
      else totalFolders++;
      if (node.children) traverse(node.children, depth + 1);
    });
  };

  traverse(rootNodes, 0);
  return {
    totalBookmarks,
    totalFolders,
    emptyFolders: findEmptyFolders(rootNodes).length,
    duplicateGroups: findDuplicates(rootNodes, 'exact').length,
    maxDepth
  };
}

// 不可变地替换树中的某个节点
function mapBookmarkNode(
  nodes: BookmarkNode[],
  id: string,
  transform: (node: BookmarkNode) => BookmarkNode
): BookmarkNode[] {
  return nodes.map(node => {
    if (node.id === id) return transform(node);
    if (node.children) return { ...node, children: mapBookmarkNode(node.children, id, transform) };
    return node;
  });
}

// 从树中摘除节点，返回新树与被摘除的节点
function detachBookmarkNode(
  nodes: BookmarkNode[],
  id: string
): { tree: BookmarkNode[]; node: BookmarkNode | null } {
  const state: { node: BookmarkNode | null } = { node: null };

  const walk = (list: BookmarkNode[]): BookmarkNode[] => {
    const result: BookmarkNode[] = [];
    for (const item of list) {
      if (item.id === id) {
        state.node = item;
        continue;
      }
      result.push(item.children ? { ...item, children: walk(item.children) } : item);
    }
    return result;
  };

  return { tree: walk(nodes), node: state.node };
}

// 将书签插入指定文件夹的指定位置
function insertBookmarkIntoFolder(
  nodes: BookmarkNode[],
  folderId: string,
  bookmark: BookmarkNode,
  index?: number
): BookmarkNode[] {
  return nodes.map(node => {
    if (node.id === folderId) {
      const children = [...(node.children ?? [])];
      const position = index === undefined
        ? children.length
        : Math.max(0, Math.min(index, children.length));
      children.splice(position, 0, bookmark);
      return { ...node, children };
    }
    if (node.children) {
      return { ...node, children: insertBookmarkIntoFolder(node.children, folderId, bookmark, index) };
    }
    return node;
  });
}

function removeBookmarkNodesFromTree(nodes: BookmarkNode[], ids: Set<string>): BookmarkNode[] {
  return nodes
    .filter(node => !ids.has(node.id))
    .map(node => node.children
      ? { ...node, children: removeBookmarkNodesFromTree(node.children, ids) }
      : node);
}

function removeBookmarkNodeFromTree(nodes: BookmarkNode[], id: string): BookmarkNode[] {
  return removeBookmarkNodesFromTree(nodes, new Set([id]));
}

function containsBookmark(nodes: BookmarkNode[], id: string): boolean {
  for (const node of nodes) {
    if (node.id === id) return true;
    if (node.children && containsBookmark(node.children, id)) return true;
  }
  return false;
}

export interface UseBookmarksReturn {
  bookmarks: BookmarkNode[];
  rawBookmarks: BookmarkNode[];  // 原始书签数据（未过滤）
  loading: boolean;
  error: string | null;
  stats: BookmarkStats;
  rawStats: BookmarkStats;  // 原始统计数据（包含隐私书签）
  refresh: () => Promise<void>;
  emptyFolders: (excludeIds?: string[]) => EmptyFolder[];
  duplicates: (mode?: DuplicateMatchMode, excludeIds?: string[]) => DuplicateGroup[];
  domainCategories: (excludeIds?: string[]) => DomainCategory[];
  profile: (excludeIds?: string[]) => BookmarkProfile;
  deleteBookmark: (id: string) => Promise<void>;
  deleteBookmarks: (ids: string[]) => Promise<void>;
  moveBookmark: (id: string, parentId: string) => Promise<void>;
  createFolder: (title: string, parentId?: string) => Promise<string>;
  getBookmarkPath: (bookmarkId: string) => string;
  renameBookmark: (id: string, title: string) => Promise<void>;
  moveBookmarkLocal: (id: string, parentId: string, index?: number) => Promise<void>;
  deleteBookmarkLocal: (id: string) => Promise<void>;
  deleteBookmarksLocal: (ids: string[]) => Promise<void>;
}

export function useBookmarks(): UseBookmarksReturn {
  const treeRef = useRef<BookmarkNode[]>([]);
  const [rawBookmarks, setRawBookmarks] = useState<BookmarkNode[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<BookmarkStats>({
    totalBookmarks: 0,
    totalFolders: 0,
    emptyFolders: 0,
    duplicateGroups: 0,
    maxDepth: 0
  });
  const [rawStats, setRawStats] = useState<BookmarkStats>({
    totalBookmarks: 0,
    totalFolders: 0,
    emptyFolders: 0,
    duplicateGroups: 0,
    maxDepth: 0
  });

  // 过滤隐私书签的工具函数
  const filterBookmarks = useCallback((nodes: BookmarkNode[], excludeIds: string[]): BookmarkNode[] => {
    const excludeSet = new Set(excludeIds);

    const filterNode = (node: BookmarkNode): BookmarkNode | null => {
      // 如果节点在排除列表中，完全排除
      if (excludeSet.has(node.id)) {
        return null;
      }

      // 如果是书签，保留
      if (node.url) {
        return node;
      }

      // 如果是文件夹，递归过滤子项
      if (node.children) {
        const filteredChildren: BookmarkNode[] = [];
        for (const child of node.children) {
          const filtered = filterNode(child);
          if (filtered) {
            filteredChildren.push(filtered);
          }
        }

        return {
          ...node,
          children: filteredChildren
        };
      }

      return node;
    };

    return nodes.map(filterNode).filter((node): node is BookmarkNode => node !== null);
  }, []);

  // 收集指定文件夹下的所有ID（包括子项）
  const collectIdsInFolders = useCallback((nodes: BookmarkNode[], folderIds: string[]): string[] => {
    const ids: string[] = [];
    const folderIdSet = new Set(folderIds);

    const traverse = (node: BookmarkNode) => {
      if (folderIdSet.has(node.id)) {
        // 如果当前节点是目标文件夹，收集其所有子项
        const collectAllIds = (n: BookmarkNode) => {
          ids.push(n.id);
          if (n.children) {
            n.children.forEach(collectAllIds);
          }
        };
        collectAllIds(node);
      } else if (node.children) {
        node.children.forEach(traverse);
      }
    };

    nodes.forEach(traverse);
    return ids;
  }, []);

  // 获取书签树
  const fetchBookmarks = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const rootNodes = await getBookmarkTree();
      treeRef.current = rootNodes;
      setRawBookmarks(rootNodes);
      setBookmarks(rootNodes);

      const newStats = computeStats(rootNodes);
      setRawStats(newStats);
      setStats(newStats);
    } catch (err) {
      setError(err instanceof Error ? err.message : getTranslator()('common.fetchBookmarksFailed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBookmarks();
  }, [fetchBookmarks]);

  // 获取空文件夹列表
  const getEmptyFolders = useCallback((excludeIds?: string[]): EmptyFolder[] => {
    let nodes = rawBookmarks;
    if (excludeIds && excludeIds.length > 0) {
      const idsToExclude = collectIdsInFolders(rawBookmarks, excludeIds);
      nodes = filterBookmarks(rawBookmarks, idsToExclude);
    }
    return findEmptyFolders(nodes);
  }, [rawBookmarks, filterBookmarks, collectIdsInFolders]);

  // 获取重复书签
  const getDuplicates = useCallback((mode: DuplicateMatchMode = 'exact', excludeIds?: string[]): DuplicateGroup[] => {
    let nodes = rawBookmarks;
    if (excludeIds && excludeIds.length > 0) {
      const idsToExclude = collectIdsInFolders(rawBookmarks, excludeIds);
      nodes = filterBookmarks(rawBookmarks, idsToExclude);
    }

    const groups = findDuplicates(nodes, mode);
    const pathMap = buildBookmarkPathMap(nodes);
    return groups.map(group => ({
      ...group,
      items: group.items.map(item => ({
        ...item,
        path: pathMap.get(item.id) || ''
      }))
    }));
  }, [rawBookmarks, filterBookmarks, collectIdsInFolders]);

  // 获取域名分类
  const getDomainCategories = useCallback((excludeIds?: string[]): DomainCategory[] => {
    let nodes = rawBookmarks;
    if (excludeIds && excludeIds.length > 0) {
      const idsToExclude = collectIdsInFolders(rawBookmarks, excludeIds);
      nodes = filterBookmarks(rawBookmarks, idsToExclude);
    }
    return categorizeByDomain(nodes);
  }, [rawBookmarks, filterBookmarks, collectIdsInFolders]);

  // 获取书签画像
  const getProfile = useCallback((excludeIds?: string[]): BookmarkProfile => {
    let nodes = rawBookmarks;
    if (excludeIds && excludeIds.length > 0) {
      const idsToExclude = collectIdsInFolders(rawBookmarks, excludeIds);
      nodes = filterBookmarks(rawBookmarks, idsToExclude);
    }
    return generateBookmarkProfile(nodes);
  }, [rawBookmarks, filterBookmarks, collectIdsInFolders]);

  // 删除单个书签
  const deleteBookmark = useCallback(async (id: string) => {
    try {
      await chrome.bookmarks.remove(id);
      await fetchBookmarks();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.deleteFailed'));
    }
  }, [fetchBookmarks]);

  // 批量删除书签
  const deleteBookmarks = useCallback(async (ids: string[]) => {
    try {
      await Promise.all(ids.map(id => chrome.bookmarks.remove(id)));
      await fetchBookmarks();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.batchDeleteFailed'));
    }
  }, [fetchBookmarks]);

  // 移动书签到指定文件夹
  const moveBookmark = useCallback(async (id: string, parentId: string) => {
    try {
      await chrome.bookmarks.move(id, { parentId });
      await fetchBookmarks();
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.moveFailed'));
    }
  }, [fetchBookmarks]);

  // 创建新文件夹
  const createFolder = useCallback(async (title: string, parentId?: string): Promise<string> => {
    try {
      const folder = await chrome.bookmarks.create({
        title,
        parentId: parentId || '1'
      });
      await fetchBookmarks();
      return folder.id;
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.createFolderFailed'));
    }
  }, [fetchBookmarks]);

  // 本地即时更新书签树：持久化后直接改内存中的树，不重新拉取、不触发页面刷新
  const applyLocalTree = useCallback((updater: (nodes: BookmarkNode[]) => BookmarkNode[]) => {
    const next = updater(treeRef.current);
    treeRef.current = next;
    setRawBookmarks(next);
    setBookmarks(next);
    const newStats = computeStats(next);
    setRawStats(newStats);
    setStats(newStats);
  }, []);

  // 修改标题（不刷新）
  const renameBookmark = useCallback(async (id: string, title: string) => {
    try {
      await updateBookmarkTitle(id, title);
      applyLocalTree(nodes => mapBookmarkNode(nodes, id, node => ({ ...node, title })));
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.renameFailed'));
    }
  }, [applyLocalTree]);

  // 移动书签，可指定目标文件夹内的位置（不刷新）
  const moveBookmarkLocal = useCallback(async (id: string, parentId: string, index?: number) => {
    try {
      await moveBookmarkNode(id, index === undefined ? { parentId } : { parentId, index });
      applyLocalTree(nodes => {
        const { tree, node } = detachBookmarkNode(nodes, id);
        if (!node) return nodes;
        const next = insertBookmarkIntoFolder(tree, parentId, { ...node, parentId }, index);
        return containsBookmark(next, id) ? next : nodes;
      });
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.moveFailed'));
    }
  }, [applyLocalTree]);

  // 删除单个书签（不刷新）
  const deleteBookmarkLocal = useCallback(async (id: string) => {
    try {
      await removeBookmarkNode(id);
      applyLocalTree(nodes => removeBookmarkNodeFromTree(nodes, id));
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.deleteFailed'));
    }
  }, [applyLocalTree]);

  // 批量删除书签（不刷新，仅从内存书签树移除）
  const deleteBookmarksLocal = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      await Promise.all(ids.map(id => removeBookmarkNode(id)));
      applyLocalTree(nodes => removeBookmarkNodesFromTree(nodes, new Set(ids)));
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : getTranslator()('common.batchDeleteFailed'));
    }
  }, [applyLocalTree]);

  // 获取书签路径
  const getBookmarkPath = useCallback((bookmarkId: string): string => {
    const findPath = (nodes: BookmarkNode[], targetId: string, currentPath: string[]): string[] | null => {
      for (const node of nodes) {
        if (node.id === targetId) {
          return [...currentPath, node.title];
        }
        if (node.children) {
          const result = findPath(node.children, targetId, [...currentPath, node.title]);
          if (result) return result;
        }
      }
      return null;
    };

    const path = findPath(rawBookmarks, bookmarkId, []);
    return path ? path.join(' / ') : '';
  }, [rawBookmarks]);

  return {
    bookmarks,
    rawBookmarks,
    loading,
    error,
    stats,
    rawStats,
    refresh: fetchBookmarks,
    emptyFolders: getEmptyFolders,
    duplicates: getDuplicates,
    domainCategories: getDomainCategories,
    profile: getProfile,
    deleteBookmark,
    deleteBookmarks,
    moveBookmark,
    createFolder,
    getBookmarkPath,
    renameBookmark,
    moveBookmarkLocal,
    deleteBookmarkLocal,
    deleteBookmarksLocal
  };
}
