import { useState, useMemo } from 'react';
import {
  Search,
  Lock,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Save,
  Unlock,
  Check
} from 'lucide-react';
import type { BookmarkNode } from '../types';
import { useI18n } from '../hooks/useI18n';

interface PrivacySettingsPanelProps {
  bookmarks: BookmarkNode[];
  privateFolderIds: string[];
  onSave: (folderIds: string[]) => void;
}

interface FolderTreeNode {
  id: string;
  title: string;
  children: FolderTreeNode[];
  isPrivate: boolean;
  hasPrivateChild: boolean;
  depth: number;
}

export function PrivacySettingsPanel({
  bookmarks,
  privateFolderIds,
  onSave
}: PrivacySettingsPanelProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [selectedFolders, setSelectedFolders] = useState<Set<string>>(new Set(privateFolderIds));
  const [hasChanges, setHasChanges] = useState(false);

  // 构建文件夹树
  const folderTree = useMemo((): FolderTreeNode[] => {
    const buildTree = (nodes: BookmarkNode[], depth: number): FolderTreeNode[] => {
      return nodes
        .filter(node => !node.url) // 只保留文件夹
        .map(node => {
          const isPrivate = selectedFolders.has(node.id);
          const children = node.children ? buildTree(node.children, depth + 1) : [];
          const hasPrivateChild = children.some(child => child.isPrivate || child.hasPrivateChild);

          return {
            id: node.id,
            title: node.title,
            children,
            isPrivate,
            hasPrivateChild,
            depth
          };
        });
    };

    return buildTree(bookmarks, 0);
  }, [bookmarks, selectedFolders]);

  // 搜索过滤
  const filteredFolders = useMemo(() => {
    if (!searchQuery.trim()) return folderTree;

    const query = searchQuery.toLowerCase();
    const filterNode = (node: FolderTreeNode): FolderTreeNode | null => {
      const matches = node.title.toLowerCase().includes(query);
      const filteredChildren = node.children
        .map(filterNode)
        .filter((n): n is FolderTreeNode => n !== null);

      if (matches || filteredChildren.length > 0) {
        return {
          ...node,
          children: filteredChildren
        };
      }
      return null;
    };

    return folderTree.map(filterNode).filter((n): n is FolderTreeNode => n !== null);
  }, [folderTree, searchQuery]);

  // 收集文件夹及其所有子文件夹的ID
  const collectAllIds = (node: BookmarkNode): string[] => {
    const ids: string[] = [node.id];
    if (node.children) {
      for (const child of node.children) {
        if (!child.url) {
          ids.push(...collectAllIds(child));
        }
      }
    }
    return ids;
  };

  // 查找节点
  const findNode = (nodes: BookmarkNode[], id: string): BookmarkNode | null => {
    for (const node of nodes) {
      if (node.id === id) return node;
      if (node.children) {
        const found = findNode(node.children, id);
        if (found) return found;
      }
    }
    return null;
  };

  // 处理复选框变化
  const handleCheckboxChange = (nodeId: string, checked: boolean) => {
    const newSelected = new Set(selectedFolders);

    if (checked) {
      // 选中：添加该文件夹及其所有子文件夹
      const node = findNode(bookmarks, nodeId);
      if (node) {
        const allIds = collectAllIds(node);
        allIds.forEach(id => newSelected.add(id));
      }
    } else {
      // 取消选中：移除该文件夹
      newSelected.delete(nodeId);

      // 同时移除所有子文件夹
      const node = findNode(bookmarks, nodeId);
      if (node) {
        const allIds = collectAllIds(node);
        allIds.forEach(id => newSelected.delete(id));
      }
    }

    setSelectedFolders(newSelected);
    setHasChanges(true);
  };

  // 处理保存
  const handleSave = () => {
    onSave(Array.from(selectedFolders));
    setHasChanges(false);
  };

  // 切换文件夹展开状态
  const toggleFolder = (folderId: string) => {
    const newSet = new Set(expandedFolders);
    if (newSet.has(folderId)) {
      newSet.delete(folderId);
    } else {
      newSet.add(folderId);
    }
    setExpandedFolders(newSet);
  };

  // 全部展开
  const expandAll = () => {
    const allIds = new Set<string>();
    const collectIds = (nodes: FolderTreeNode[]) => {
      for (const node of nodes) {
        allIds.add(node.id);
        if (node.children.length > 0) {
          collectIds(node.children);
        }
      }
    };
    collectIds(folderTree);
    setExpandedFolders(allIds);
  };

  // 全部收起
  const collapseAll = () => {
    setExpandedFolders(new Set());
  };

  // 渲染文件夹树
  const renderFolderTree = (nodes: FolderTreeNode[]) => {
    return nodes.map(node => {
      const isExpanded = expandedFolders.has(node.id);
      const hasChildren = node.children.length > 0;

      return (
        <div key={node.id}>
          <div
            className={`flex items-center gap-2 py-2 px-3 rounded-lg transition-colors ${
              node.isPrivate
                ? 'bg-purple-50'
                : node.hasPrivateChild
                  ? 'bg-purple-50/50'
                  : 'hover:bg-gray-50'
            }`}
            style={{ paddingLeft: `${12 + node.depth * 20}px` }}
          >
            {/* 展开/折叠按钮 */}
            {hasChildren ? (
              <button
                onClick={() => toggleFolder(node.id)}
                className="p-0.5 hover:bg-gray-200 rounded"
              >
                {isExpanded ? (
                  <ChevronDown size={16} className="text-gray-400" />
                ) : (
                  <ChevronRight size={16} className="text-gray-400" />
                )}
              </button>
            ) : (
              <span className="w-[22px]" />
            )}

            {/* 复选框 */}
            <div className="relative">
              <input
                type="checkbox"
                checked={node.isPrivate}
                onChange={(e) => handleCheckboxChange(node.id, e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
              />
              {node.hasPrivateChild && !node.isPrivate && (
                <div className="absolute -top-1 -right-1 w-2 h-2 bg-purple-500 rounded-full" />
              )}
            </div>

            {/* 文件夹图标 */}
            {node.isPrivate ? (
              <Lock size={16} className="text-purple-600 flex-shrink-0" />
            ) : node.hasPrivateChild ? (
              <FolderOpen size={16} className="text-purple-400 flex-shrink-0" />
            ) : (
              <Folder size={16} className="text-gray-400 flex-shrink-0" />
            )}

            {/* 标题 */}
            <span
              className={`truncate text-sm flex-1 ${
                node.isPrivate
                  ? 'text-purple-700 font-medium'
                  : node.hasPrivateChild
                    ? 'text-purple-600'
                    : 'text-gray-700'
              }`}
            >
              {node.title}
            </span>

            {/* 隐私标识 */}
            {node.isPrivate && (
              <span className="text-xs px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full">
                {t('privacy.badge')}
              </span>
            )}
          </div>

          {/* 子文件夹 */}
          {hasChildren && isExpanded && (
            <div>{renderFolderTree(node.children)}</div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="space-y-6">
      {/* 搜索和操作栏 */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
          <input
            type="text"
            placeholder={t('privacy.searchFolders')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={expandAll}
            className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
          >
            {t('bookmarks.expandAll')}
          </button>
          <button
            onClick={collapseAll}
            className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
          >
            {t('bookmarks.collapseAll')}
          </button>
        </div>
      </div>

      {/* 统计信息 */}
      <div className="flex items-center gap-6 text-sm">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-purple-600" />
          <span className="text-gray-600">
            {t('privacy.selectedPrivacyCount', { count: selectedFolders.size })}
          </span>
        </div>
        {hasChanges && (
          <span className="text-orange-600 flex items-center gap-1">
            <Unlock className="w-4 h-4" />
            {t('privacy.unsavedChanges')}
          </span>
        )}
      </div>

      {/* 文件夹树 */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="max-h-[500px] overflow-auto p-2">
          {filteredFolders.length > 0 ? (
            renderFolderTree(filteredFolders)
          ) : (
            <div className="text-center py-8 text-gray-500">
              {searchQuery ? t('privacy.noMatchFolders') : t('privacy.noFolders')}
            </div>
          )}
        </div>
      </div>

      {/* 图例说明 */}
      <div className="flex items-center gap-6 text-sm text-gray-600 bg-gray-50 p-4 rounded-xl">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-purple-600" />
          <span>{t('privacy.foldersTitle')}</span>
        </div>
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-purple-400" />
          <span>{t('privacy.privacySubfolders')}</span>
        </div>
        <div className="flex items-center gap-2">
          <Folder className="w-4 h-4 text-gray-400" />
          <span>{t('privacy.normalFolders')}</span>
        </div>
      </div>

      {/* 保存按钮 */}
      <button
        onClick={handleSave}
        disabled={!hasChanges}
        className="w-full py-3 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-xl hover:opacity-90 transition-opacity font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {hasChanges ? (
          <>
            <Save className="w-5 h-5" />
            {t('privacy.saveSettings')}
          </>
        ) : (
          <>
            <Check className="w-5 h-5" />
            {t('privacy.saved')}
          </>
        )}
      </button>

      {/* 提示 */}
      <div className="p-4 bg-purple-50 rounded-xl border border-purple-100">
        <p className="text-sm text-purple-800">
          <strong>{t('privacy.hintPrefix')}</strong>
          {t('privacy.hintBody1')}
          {t('privacy.hintBody2')}
        </p>
      </div>
    </div>
  );
}
