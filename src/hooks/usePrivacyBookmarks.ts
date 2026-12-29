import { useState, useEffect, useCallback, useMemo } from 'react';
import { extensionStorage } from '../utils/extensionApi';
import type { PrivacySettings, PrivacyAuthState, BookmarkNode } from '../types';

const PRIVACY_SETTINGS_KEY = 'privacy_settings';
const PRIVACY_AUTH_KEY = 'privacy_auth';
const AUTH_TIMEOUT = 30 * 60 * 1000; // 30分钟无操作自动锁定

// 简单的哈希函数（用于密码验证，非加密安全级别）
function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

export interface UsePrivacyBookmarksReturn {
  // 设置相关
  settings: PrivacySettings;
  loading: boolean;
  saveSettings: (settings: PrivacySettings) => Promise<void>;

  // 验证相关
  authState: PrivacyAuthState;
  authenticate: (password: string) => boolean;
  lock: () => void;
  isAuthValid: boolean;

  // 密码设置
  setupPassword: (password: string) => Promise<void>;
  verifyPassword: (password: string) => boolean;
  hasPassword: boolean;

  // 隐私文件夹操作
  addPrivateFolder: (folderId: string) => Promise<void>;
  removePrivateFolder: (folderId: string) => Promise<void>;
  isFolderPrivate: (folderId: string) => boolean;
  isBookmarkPrivate: (bookmark: BookmarkNode) => boolean;
  getPrivateFolders: () => string[];

  // 数据过滤
  filterPublicBookmarks: (bookmarks: BookmarkNode[]) => BookmarkNode[];
  filterPrivateBookmarks: (bookmarks: BookmarkNode[]) => BookmarkNode[];
}

export function usePrivacyBookmarks(): UsePrivacyBookmarksReturn {
  const [settings, setSettings] = useState<PrivacySettings>({
    privateFolderIds: [],
    hasPassword: false
  });
  const [authState, setAuthState] = useState<PrivacyAuthState>({
    isAuthenticated: false,
    lastAuthTime: 0
  });
  const [loading, setLoading] = useState(true);

  // 从 storage 加载设置
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const [settingsResult, authResult] = await Promise.all([
          extensionStorage.get(PRIVACY_SETTINGS_KEY),
          extensionStorage.get(PRIVACY_AUTH_KEY)
        ]);

        if (settingsResult[PRIVACY_SETTINGS_KEY]) {
          setSettings(settingsResult[PRIVACY_SETTINGS_KEY] as PrivacySettings);
        }

        if (authResult[PRIVACY_AUTH_KEY]) {
          const savedAuth = authResult[PRIVACY_AUTH_KEY] as PrivacyAuthState;
          // 检查是否超时
          if (Date.now() - savedAuth.lastAuthTime < AUTH_TIMEOUT) {
            setAuthState(savedAuth);
          }
        }
      } catch (error) {
        console.error('加载隐私设置失败:', error);
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  // 保存设置
  const saveSettings = useCallback(async (newSettings: PrivacySettings) => {
    try {
      await extensionStorage.set({ [PRIVACY_SETTINGS_KEY]: newSettings });
      setSettings(newSettings);
    } catch (error) {
      console.error('保存隐私设置失败:', error);
      throw error;
    }
  }, []);

  // 保存验证状态
  const saveAuthState = useCallback(async (newAuthState: PrivacyAuthState) => {
    try {
      await extensionStorage.set({ [PRIVACY_AUTH_KEY]: newAuthState });
      setAuthState(newAuthState);
    } catch (error) {
      console.error('保存验证状态失败:', error);
    }
  }, []);

  // 验证密码
  const authenticate = useCallback((password: string): boolean => {
    if (!settings.hasPassword || !settings.passwordHash) {
      // 如果没有设置密码，直接通过（首次设置时）
      const newAuthState = { isAuthenticated: true, lastAuthTime: Date.now() };
      saveAuthState(newAuthState);
      return true;
    }

    const inputHash = simpleHash(password);
    if (inputHash === settings.passwordHash) {
      const newAuthState = { isAuthenticated: true, lastAuthTime: Date.now() };
      saveAuthState(newAuthState);
      return true;
    }
    return false;
  }, [settings.hasPassword, settings.passwordHash, saveAuthState]);

  // 锁定隐私空间
  const lock = useCallback(() => {
    saveAuthState({ isAuthenticated: false, lastAuthTime: 0 });
  }, [saveAuthState]);

  // 检查验证是否有效（未超时）
  const isAuthValid = useMemo(() => {
    if (!authState.isAuthenticated) return false;
    return Date.now() - authState.lastAuthTime < AUTH_TIMEOUT;
  }, [authState]);

  // 设置密码并自动验证
  const setupPassword = useCallback(async (password: string) => {
    const passwordHash = simpleHash(password);
    const newSettings: PrivacySettings = {
      ...settings,
      hasPassword: !!password, // 如果密码为空，则视为未设置密码
      passwordHash: password ? passwordHash : undefined
    };
    await saveSettings(newSettings);
    // 只有在设置非空密码时才自动通过验证
    if (password) {
      const newAuthState = { isAuthenticated: true, lastAuthTime: Date.now() };
      await saveAuthState(newAuthState);
    }
  }, [settings, saveSettings, saveAuthState]);

  // 验证密码（不修改状态）
  const verifyPassword = useCallback((password: string): boolean => {
    if (!settings.hasPassword || !settings.passwordHash) return true;
    return simpleHash(password) === settings.passwordHash;
  }, [settings.hasPassword, settings.passwordHash]);

  // 添加隐私文件夹
  const addPrivateFolder = useCallback(async (folderId: string) => {
    if (settings.privateFolderIds.includes(folderId)) return;
    const newSettings: PrivacySettings = {
      ...settings,
      privateFolderIds: [...settings.privateFolderIds, folderId]
    };
    await saveSettings(newSettings);
  }, [settings, saveSettings]);

  // 移除隐私文件夹
  const removePrivateFolder = useCallback(async (folderId: string) => {
    const newSettings: PrivacySettings = {
      ...settings,
      privateFolderIds: settings.privateFolderIds.filter(id => id !== folderId)
    };
    await saveSettings(newSettings);
  }, [settings, saveSettings]);

  // 检查文件夹是否为隐私文件夹
  const isFolderPrivate = useCallback((folderId: string): boolean => {
    return settings.privateFolderIds.includes(folderId);
  }, [settings.privateFolderIds]);

  // 检查书签是否在隐私文件夹下（递归检查）
  const isBookmarkPrivate = useCallback((bookmark: BookmarkNode): boolean => {
    // 检查书签本身是否在隐私文件夹中
    if (bookmark.parentId && settings.privateFolderIds.includes(bookmark.parentId)) {
      return true;
    }
    return false;
  }, [settings.privateFolderIds]);

  // 获取所有隐私文件夹ID（包括子文件夹）
  const getPrivateFolders = useCallback((): string[] => {
    return settings.privateFolderIds;
  }, [settings.privateFolderIds]);

  // 收集指定文件夹下的所有书签和子文件夹ID
  const collectIdsInFolder = useCallback((node: BookmarkNode): string[] => {
    const ids: string[] = [node.id];
    if (node.children) {
      for (const child of node.children) {
        ids.push(...collectIdsInFolder(child));
      }
    }
    return ids;
  }, []);

  // 过滤出公开书签（排除隐私文件夹及其子项）
  const filterPublicBookmarks = useCallback((bookmarks: BookmarkNode[]): BookmarkNode[] => {
    const privateIds = new Set<string>();

    // 首先收集所有隐私文件夹及其子项的ID
    const collectPrivateIds = (nodes: BookmarkNode[]) => {
      for (const node of nodes) {
        if (settings.privateFolderIds.includes(node.id)) {
          // 如果是隐私文件夹，收集其所有子项
          const ids = collectIdsInFolder(node);
          ids.forEach(id => privateIds.add(id));
        } else if (node.children) {
          // 递归检查子项
          collectPrivateIds(node.children);
        }
      }
    };

    collectPrivateIds(bookmarks);

    // 过滤函数：排除隐私ID，但保留非隐私的文件夹结构
    const filterNode = (node: BookmarkNode): BookmarkNode | null => {
      // 如果节点本身是隐私的，完全排除
      if (privateIds.has(node.id)) {
        return null;
      }

      // 如果是书签（有URL），保留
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

        // 如果过滤后没有子项且文件夹不是根文件夹，可以选择保留空文件夹或排除
        // 这里保留文件夹结构，即使为空
        return {
          ...node,
          children: filteredChildren
        };
      }

      return node;
    };

    return bookmarks.map(filterNode).filter((node): node is BookmarkNode => node !== null);
  }, [settings.privateFolderIds, collectIdsInFolder]);

  // 过滤出隐私书签（仅保留隐私文件夹及其子项）
  const filterPrivateBookmarks = useCallback((bookmarks: BookmarkNode[]): BookmarkNode[] => {
    const result: BookmarkNode[] = [];

    const filterNode = (node: BookmarkNode): BookmarkNode | null => {
      // 如果节点是隐私文件夹，保留整个子树
      if (settings.privateFolderIds.includes(node.id)) {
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
  }, [settings.privateFolderIds]);

  return {
    settings,
    loading,
    saveSettings,
    authState,
    authenticate,
    lock,
    isAuthValid,
    addPrivateFolder,
    removePrivateFolder,
    isFolderPrivate,
    isBookmarkPrivate,
    getPrivateFolders,
    filterPublicBookmarks,
    filterPrivateBookmarks,
    setupPassword,
    verifyPassword,
    hasPassword: settings.hasPassword
  };
}
