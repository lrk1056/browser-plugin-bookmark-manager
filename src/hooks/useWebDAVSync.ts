import { useState, useCallback, useEffect, useRef } from 'react';
import { extensionStorage } from '../utils/extensionApi';
import type { BookmarkNode } from '../types';
import { getTranslator } from '../i18n';

// 文件格式类型
export type FileFormat = 'json' | 'html' | 'csv';

// 加密类型
export type EncryptionType = 'none' | 'password' | 'aes';

// 加密范围
type EncryptionScope = 'title' | 'url';

// WebDAV 服务器配置
export interface WebDAVServerConfig {
  id: string;
  name: string;
  serverUrl: string;
  username: string;
  password: string;
  syncPath: string;
  authType: 'Basic' | 'Digest' | 'auto';
  isDefault: boolean;
  autoSync: boolean;
  syncInterval: number; // 分钟
  // 文件格式和加密选项
  fileFormat: FileFormat;
  encryptionType: EncryptionType;
  encryptionPassword?: string; // 加密密码（如果是密码或AES加密）
  encryptionScope?: EncryptionScope[]; // 加密范围：title（标题）、url（地址）
}

// 同步配置
export interface WebDAVSyncSettings {
  servers: WebDAVServerConfig[];
  defaultServerId: string | null;
  globalAutoSync: boolean;
}

// 坚果云预设配置
export const NUTSTORE_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'https://dav.jianguoyun.com/dav/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Basic',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// Nextcloud 预设配置
export const NEXTCLOUD_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'https://your-nextcloud.com/remote.php/dav/files/username/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Basic',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// KaraDAV 预设配置
export const KARADAV_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'http://localhost:8080/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Basic',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// Apache HTTP Server (mod_dav) 预设配置
export const APACHE_DAV_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'http://your-server.com/dav/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Digest',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// Synology NAS 预设配置
export const SYNOLOGY_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'http://your-nas:5005/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Basic',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// QNAP NAS 预设配置
export const QNAP_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'http://your-nas:8080/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'Basic',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// 通用 NAS 预设配置
export const GENERIC_NAS_CONFIG: Partial<WebDAVServerConfig> = {
  serverUrl: 'http://your-nas/webdav/',
  syncPath: '/bookmarks/bookmarks_backup.json',
  authType: 'auto',
  fileFormat: 'json',
  encryptionType: 'none',
  encryptionScope: [],
};

// 同步状态
export interface SyncState {
  isSyncing: boolean;
  lastSyncTime: number | null;
  lastSyncResult: 'success' | 'error' | null;
  errorMessage: string | null;
  currentServerId: string | null;
}

// 同步记录
export interface SyncHistory {
  id: string;
  timestamp: number;
  type: 'upload' | 'download' | 'delete';
  result: 'success' | 'error';
  bookmarkCount: number;
  serverId: string;
  serverName: string;
  errorMessage?: string;
}

const STORAGE_SETTINGS_KEY = 'webdav_sync_settings';
const STORAGE_STATE_KEY = 'webdav_sync_state';
const STORAGE_HISTORY_KEY = 'webdav_sync_history';

// 默认配置
const defaultSettings: WebDAVSyncSettings = {
  servers: [],
  defaultServerId: null,
  globalAutoSync: false,
};

const defaultState: SyncState = {
  isSyncing: false,
  lastSyncTime: null,
  lastSyncResult: null,
  errorMessage: null,
  currentServerId: null,
};

// 生成唯一 ID
function generateId(): string {
  return `server_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// 简单的哈希函数（非加密安全）
function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

// 将字符串转换为 Base64（支持 Unicode）
function utf8ToBase64(str: string): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// 将 Base64 转换为字符串（支持 Unicode）
function base64ToUtf8(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const decoder = new TextDecoder('utf-8');
  return decoder.decode(bytes);
}

// XOR 加密（简单密码保护）
function xorEncrypt(text: string, password: string): string {
  const key = simpleHash(password);
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return utf8ToBase64(result); // Base64 编码
}

function xorDecrypt(encrypted: string, password: string): string {
  try {
    const key = simpleHash(password);
    const text = base64ToUtf8(encrypted); // Base64 解码
    let result = '';
    for (let i = 0; i < text.length; i++) {
      result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return result;
  } catch {
    throw new Error(getTranslator()('sync.msg.decryptFailedPwd'));
  }
}

// AES-GCM 加密
async function aesEncrypt(text: string, password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);

  // 从密码派生密钥
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    data
  );

  // 组合 salt + iv + ciphertext
  const result = new Uint8Array(salt.length + iv.length + encrypted.byteLength);
  result.set(salt, 0);
  result.set(iv, salt.length);
  result.set(new Uint8Array(encrypted), salt.length + iv.length);

  // 使用数组转 base64 避免 Latin1 限制
  let binary = '';
  for (let i = 0; i < result.length; i++) {
    binary += String.fromCharCode(result[i]);
  }
  return btoa(binary);
}

async function aesDecrypt(encrypted: string, password: string): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const binary = atob(encrypted);
    const data = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      data[i] = binary.charCodeAt(i);
    }

    const salt = data.slice(0, 16);
    const iv = data.slice(16, 28);
    const ciphertext = data.slice(28);

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );

    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error(getTranslator()('sync.msg.decryptFailedPwd'));
  }
}

// 加密数据
async function encryptData(data: string, encryptionType: EncryptionType, password?: string): Promise<string> {
  if (encryptionType === 'none' || !password) {
    return data;
  }

  const header = encryptionType === 'aes' ? 'AES:' : 'XOR:';

  if (encryptionType === 'aes') {
    const encrypted = await aesEncrypt(data, password);
    return header + encrypted;
  } else {
    const encrypted = xorEncrypt(data, password);
    return header + encrypted;
  }
}

// 解密数据
async function decryptData(data: string, encryptionType: EncryptionType, password?: string): Promise<string> {
  if (encryptionType === 'none') {
    return data;
  }

  if (!password) {
    throw new Error(getTranslator()('sync.msg.passwordRequired'));
  }

  // 检测加密类型
  if (data.startsWith('AES:')) {
    if (encryptionType !== 'aes') {
      throw new Error(getTranslator()('sync.msg.mismatchAes'));
    }
    return await aesDecrypt(data.slice(4), password);
  } else if (data.startsWith('XOR:')) {
    if (encryptionType !== 'password') {
      throw new Error(getTranslator()('sync.msg.mismatchPwd'));
    }
    return xorDecrypt(data.slice(4), password);
  }

  // 如果没有头部，假设是明文
  return data;
}

// 加密单个字段
async function encryptField(text: string, encryptionType: EncryptionType, password: string): Promise<string> {
  if (encryptionType === 'aes') {
    return await aesEncrypt(text, password);
  } else {
    return xorEncrypt(text, password);
  }
}

// 解密单个字段
async function decryptField(encrypted: string, encryptionType: EncryptionType, password: string): Promise<string> {
  if (encryptionType === 'aes') {
    return await aesDecrypt(encrypted, password);
  } else {
    return xorDecrypt(encrypted, password);
  }
}

// 递归加密书签字段
async function encryptBookmarksRecursive(
  bookmarks: BookmarkNode[],
  encryptionType: EncryptionType,
  encryptionScope: EncryptionScope[],
  password?: string
): Promise<BookmarkNode[]> {
  if (encryptionType === 'none' || !password || encryptionScope.length === 0) {
    return bookmarks;
  }

  const encryptNode = async (node: BookmarkNode): Promise<BookmarkNode> => {
    // 文件夹只递归处理子节点，不加密文件夹标题
    if (!node.url) {
      const folder: BookmarkNode = { ...node };
      if (node.children) {
        folder.children = await Promise.all(node.children.map(encryptNode));
      }
      return folder;
    }

    // 书签节点：根据加密范围加密标题和/或 URL
    const encrypted: BookmarkNode = { ...node };

    // 加密标题
    if (encryptionScope.includes('title') && node.title) {
      const encryptedTitle = await encryptField(node.title, encryptionType, password);
      encrypted.title = `ENC:${encryptedTitle}`;
      (encrypted as unknown as Record<string, unknown>).titleEncrypted = true;
    }

    // 加密 URL
    if (encryptionScope.includes('url') && node.url) {
      const encryptedUrl = await encryptField(node.url, encryptionType, password);
      encrypted.url = `ENC:${encryptedUrl}`;
      (encrypted as unknown as Record<string, unknown>).urlEncrypted = true;
    }

    return encrypted;
  };

  return Promise.all(bookmarks.map(encryptNode));
}

// 递归解密书签字段
async function decryptBookmarksRecursive(
  bookmarks: BookmarkNode[],
  encryptionType: EncryptionType,
  password?: string
): Promise<BookmarkNode[]> {
  if (encryptionType === 'none' || !password) {
    return bookmarks;
  }

  const decryptNode = async (node: BookmarkNode): Promise<BookmarkNode> => {
    // 文件夹只递归处理子节点，不解密文件夹标题
    if (!node.url) {
      const folder: BookmarkNode = { ...node };
      if (node.children) {
        folder.children = await Promise.all(node.children.map(decryptNode));
      }
      return folder;
    }

    // 书签节点：解密标题和/或 URL
    const decrypted: BookmarkNode = { ...node };

    // 解密标题
    if (node.title?.startsWith('ENC:')) {
      try {
        decrypted.title = await decryptField(node.title.slice(4), encryptionType, password);
        delete (decrypted as unknown as Record<string, unknown>).titleEncrypted;
      } catch {
        // 解密失败，保持原样
      }
    }

    // 解密 URL
    if (node.url?.startsWith('ENC:')) {
      try {
        decrypted.url = await decryptField(node.url.slice(4), encryptionType, password);
        delete (decrypted as unknown as Record<string, unknown>).urlEncrypted;
      } catch {
        // 解密失败，保持原样
      }
    }

    return decrypted;
  };

  return Promise.all(bookmarks.map(decryptNode));
}

// 导出为 JSON
function exportToJSON(bookmarks: BookmarkNode[]): string {
  const data = {
    version: '1.0',
    exportTime: new Date().toISOString(),
    bookmarkCount: countBookmarks(bookmarks),
    bookmarks: bookmarks,
  };
  return JSON.stringify(data, null, 2);
}

// 导入 JSON
function importFromJSON(content: string): BookmarkNode[] {
  const data = JSON.parse(content);
  return data.bookmarks || data;
}

// 导出为 HTML (Netscape Bookmark Format)
function exportToHTML(bookmarks: BookmarkNode[]): string {
  const escapeHTML = (str: string) => str.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m] || m);

  let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
`;

  const processNode = (node: BookmarkNode, indent: number): string => {
    const prefix = '    '.repeat(indent);
    if (node.url) {
      // 书签
      const addDate = node.dateAdded ? Math.floor(node.dateAdded / 1000) : 0;
      return `${prefix}<DT><A HREF="${escapeHTML(node.url)}" ADD_DATE="${addDate}"${node.title ? ` TITLE="${escapeHTML(node.title)}"` : ''}>${escapeHTML(node.title || node.url)}</A>\n`;
    } else {
      // 文件夹
      let result = `${prefix}<DT><H3${node.dateAdded ? ` ADD_DATE="${Math.floor(node.dateAdded / 1000)}"` : ''}>${escapeHTML(node.title || getTranslator()('sync.msg.folderFallback'))}</H3>\n`;
      result += `${prefix}<DL><p>\n`;
      if (node.children) {
        for (const child of node.children) {
          result += processNode(child, indent + 1);
        }
      }
      result += `${prefix}</DL><p>\n`;
      return result;
    }
  };

  for (const node of bookmarks) {
    html += processNode(node, 1);
  }

  html += '</DL><p>\n';
  return html;
}

// 导入 HTML
function importFromHTML(content: string): BookmarkNode[] {
  const bookmarks: BookmarkNode[] = [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(content, 'text/html');

  const processDL = (dl: Element, parentId?: string): BookmarkNode[] => {
    const nodes: BookmarkNode[] = [];
    const children = dl.children;

    for (let i = 0; i < children.length; i++) {
      const dt = children[i];
      if (dt.tagName !== 'DT') continue;

      const h3 = dt.querySelector('h3');
      const a = dt.querySelector('a');
      const subDL = dt.querySelector('dl');

      if (a) {
        // 书签
        nodes.push({
          id: `import_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          title: a.textContent || a.href,
          url: a.href,
          parentId,
          dateAdded: parseInt(a.getAttribute('add_date') || '0') * 1000,
        });
      } else if (h3) {
        // 文件夹
        const folder: BookmarkNode = {
          id: `import_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          title: h3.textContent || getTranslator()('sync.msg.folderFallback'),
          parentId,
          dateAdded: parseInt(h3.getAttribute('add_date') || '0') * 1000,
          children: [],
        };

        if (subDL) {
          folder.children = processDL(subDL, folder.id);
        }

        nodes.push(folder);
      }
    }

    return nodes;
  };

  const rootDL = doc.querySelector('dl');
  if (rootDL) {
    return processDL(rootDL);
  }

  return bookmarks;
}

// 导出为 CSV
function exportToCSV(bookmarks: BookmarkNode[]): string {
  const rows: { title: string; url: string; folder: string; dateAdded: string }[] = [];

  const processNode = (node: BookmarkNode, folderPath: string) => {
    if (node.url) {
      rows.push({
        title: node.title || '',
        url: node.url,
        folder: folderPath,
        dateAdded: node.dateAdded ? new Date(node.dateAdded).toISOString() : '',
      });
    }
    if (node.children) {
      const newPath = folderPath ? `${folderPath}/${node.title || getTranslator()('sync.msg.folderFallback')}` : (node.title || getTranslator()('sync.msg.folderFallback'));
      for (const child of node.children) {
        processNode(child, newPath);
      }
    }
  };

  for (const node of bookmarks) {
    processNode(node, '');
  }

  const escapeCSV = (str: string) => {
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  let csv = 'Title,URL,Folder,Date Added\n';
  for (const row of rows) {
    csv += `${escapeCSV(row.title)},${escapeCSV(row.url)},${escapeCSV(row.folder)},${escapeCSV(row.dateAdded)}\n`;
  }

  return csv;
}

// 导入 CSV
function importFromCSV(content: string): BookmarkNode[] {
  const lines = content.split('\n').filter(l => l.trim());
  if (lines.length < 2) return [];

  // 跳过标题行
  const bookmarks: BookmarkNode[] = [];
  const folderMap = new Map<string, BookmarkNode>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    // 简单的 CSV 解析（处理引号）
    const parts: string[] = [];
    let current = '';
    let inQuotes = false;

    for (const char of line) {
      if (char === '"') {
        if (inQuotes && line[current.length + 1] === '"') {
          current += '"';
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        parts.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    parts.push(current);

    const [title, url, folderPath, dateAdded] = parts;

    if (!url) continue;

    const bookmark: BookmarkNode = {
      id: `import_${Date.now()}_${i}`,
      title: title || url,
      url: url,
      dateAdded: dateAdded ? new Date(dateAdded).getTime() : Date.now(),
    };

    if (folderPath) {
      // 创建文件夹结构
      const folders = folderPath.split('/').filter(f => f);
      let currentParent: BookmarkNode | null = null;
      let currentPath = '';

      for (const folderName of folders) {
        currentPath = currentPath ? `${currentPath}/${folderName}` : folderName;

        if (!folderMap.has(currentPath)) {
          const folder: BookmarkNode = {
            id: `folder_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            title: folderName,
            children: [],
          };
          folderMap.set(currentPath, folder);

          if (currentParent) {
            currentParent.children = currentParent.children || [];
            currentParent.children.push(folder);
          } else {
            bookmarks.push(folder);
          }
        }

        currentParent = folderMap.get(currentPath)!;
      }

      if (currentParent) {
        currentParent.children = currentParent.children || [];
        currentParent.children.push(bookmark);
      } else {
        bookmarks.push(bookmark);
      }
    } else {
      bookmarks.push(bookmark);
    }
  }

  return bookmarks;
}

// 序列化书签
function serializeBookmarks(bookmarks: BookmarkNode[], format: FileFormat): string {
  switch (format) {
    case 'json':
      return exportToJSON(bookmarks);
    case 'html':
      return exportToHTML(bookmarks);
    case 'csv':
      return exportToCSV(bookmarks);
    default:
      return exportToJSON(bookmarks);
  }
}

// 反序列化书签
function deserializeBookmarks(content: string, format: FileFormat): BookmarkNode[] {
  switch (format) {
    case 'json':
      return importFromJSON(content);
    case 'html':
      return importFromHTML(content);
    case 'csv':
      return importFromCSV(content);
    default:
      return importFromJSON(content);
  }
}

// 获取文件扩展名
function getFileExtension(format: FileFormat): string {
  switch (format) {
    case 'json':
      return '.json';
    case 'html':
      return '.html';
    case 'csv':
      return '.csv';
    default:
      return '.json';
  }
}

// 构建完整 URL
function buildFullUrl(serverUrl: string, syncPath: string): string {
  const baseUrl = serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`;
  const cleanPath = syncPath.startsWith('/') ? syncPath.slice(1) : syncPath;
  return `${baseUrl}${cleanPath}`;
}

// 通过 background script 发送 WebDAV 请求
async function sendWebDAVRequest(
  url: string,
  method: 'HEAD' | 'GET' | 'PUT' | 'MKCOL' | 'DELETE',
  username: string,
  password: string,
  authType: 'Basic' | 'Digest' | 'auto',
  body?: string,
  timeout = 30000
): Promise<{
  success: boolean;
  status?: number;
  statusText?: string;
  body?: string;
  error?: string;
  authType?: 'Basic' | 'Digest';
}> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      {
        type: 'WEBDAV_REQUEST',
        config: {
          url,
          method,
          username,
          password,
          authType,
          body,
          timeout,
        },
      },
      (response) => {
        if (chrome.runtime.lastError) {
          resolve({
            success: false,
            error: getTranslator()('sync.msg.bgCommFailed', { message: chrome.runtime.lastError?.message ?? '' }),
          });
        } else if (!response) {
          // 后台 Service Worker 未返回结果：休眠、崩溃或扩展更新后页面未刷新
          resolve({
            success: false,
            error: getTranslator()('sync.msg.bgNoResponse'),
          });
        } else {
          resolve(response);
        }
      }
    );
  });
}

export function useWebDAVSync() {
  const [settings, setSettings] = useState<WebDAVSyncSettings>(defaultSettings);
  const [syncState, setSyncState] = useState<SyncState>(defaultState);
  const [syncHistory, setSyncHistory] = useState<SyncHistory[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // 目录存在缓存（内存级别，避免重复 MKCOL）
  const confirmedDirsRef = useRef<Set<string>>(new Set());

  // 获取默认服务器
  const defaultServer = useCallback((): WebDAVServerConfig | null => {
    if (settings.defaultServerId) {
      return settings.servers.find(s => s.id === settings.defaultServerId) || null;
    }
    return settings.servers.length > 0 ? settings.servers[0] : null;
  }, [settings]);

  // 从 storage 加载配置和状态
  useEffect(() => {
    const loadData = async () => {
      try {
        const result = await extensionStorage.get([
          STORAGE_SETTINGS_KEY,
          STORAGE_STATE_KEY,
          STORAGE_HISTORY_KEY,
        ]);

        if (result[STORAGE_SETTINGS_KEY]) {
          setSettings({ ...defaultSettings, ...(result[STORAGE_SETTINGS_KEY] as WebDAVSyncSettings) });
        }

        if (result[STORAGE_STATE_KEY]) {
          setSyncState({ ...defaultState, ...(result[STORAGE_STATE_KEY] as SyncState) });
        }

        if (result[STORAGE_HISTORY_KEY]) {
          setSyncHistory(result[STORAGE_HISTORY_KEY] as SyncHistory[]);
        }
      } catch (error) {
        console.error('加载 WebDAV 配置失败:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
  }, []);

  // 保存设置
  const saveSettings = useCallback(async (newSettings: WebDAVSyncSettings) => {
    try {
      await extensionStorage.set({ [STORAGE_SETTINGS_KEY]: newSettings });
      setSettings(newSettings);
      return true;
    } catch (error) {
      console.error('保存 WebDAV 配置失败:', error);
      return false;
    }
  }, []);

  // 更新同步状态
  const updateSyncState = useCallback(async (newState: Partial<SyncState>) => {
    const updatedState = { ...syncState, ...newState };
    try {
      await extensionStorage.set({ [STORAGE_STATE_KEY]: updatedState });
      setSyncState(updatedState);
    } catch (error) {
      console.error('保存同步状态失败:', error);
    }
  }, [syncState]);

  // 添加同步历史记录
  const addSyncHistory = useCallback(async (record: SyncHistory) => {
    const updatedHistory = [record, ...syncHistory].slice(0, 50);
    try {
      await extensionStorage.set({ [STORAGE_HISTORY_KEY]: updatedHistory });
      setSyncHistory(updatedHistory);
    } catch (error) {
      console.error('保存同步历史失败:', error);
    }
  }, [syncHistory]);

  // 添加服务器
  const addServer = useCallback(async (server: Omit<WebDAVServerConfig, 'id'>): Promise<{ success: boolean; message: string }> => {
    const newServer: WebDAVServerConfig = {
      ...server,
      id: generateId(),
    };

    const newSettings: WebDAVSyncSettings = {
      ...settings,
      servers: [...settings.servers, newServer],
    };

    // 如果是第一个服务器或设置为默认，更新默认服务器
    if (newServer.isDefault || settings.servers.length === 0) {
      newSettings.defaultServerId = newServer.id;
      newSettings.servers = newSettings.servers.map(s => ({
        ...s,
        isDefault: s.id === newServer.id,
      }));
    }

    const success = await saveSettings(newSettings);
    return {
      success,
      message: success ? getTranslator()('sync.msg.serverAddSuccess') : getTranslator()('sync.msg.saveFailed'),
    };
  }, [settings, saveSettings]);

  // 更新服务器
  const updateServer = useCallback(async (serverId: string, updates: Partial<WebDAVServerConfig>): Promise<{ success: boolean; message: string }> => {
    const newSettings: WebDAVSyncSettings = {
      ...settings,
      servers: settings.servers.map(s =>
        s.id === serverId ? { ...s, ...updates } : s
      ),
    };

    // 如果设置为默认，更新默认服务器ID并取消其他
    if (updates.isDefault) {
      newSettings.defaultServerId = serverId;
      newSettings.servers = newSettings.servers.map(s => ({
        ...s,
        isDefault: s.id === serverId,
      }));
    }

    const success = await saveSettings(newSettings);
    return {
      success,
      message: success ? getTranslator()('sync.msg.serverUpdateSuccess') : getTranslator()('sync.msg.saveFailed'),
    };
  }, [settings, saveSettings]);

  // 删除服务器
  const deleteServer = useCallback(async (serverId: string): Promise<{ success: boolean; message: string }> => {
    const newServers = settings.servers.filter(s => s.id !== serverId);
    const newSettings: WebDAVSyncSettings = {
      ...settings,
      servers: newServers,
    };

    // 如果删除的是默认服务器，重置默认
    if (settings.defaultServerId === serverId) {
      newSettings.defaultServerId = newServers.length > 0 ? newServers[0].id : null;
      if (newServers.length > 0) {
        newSettings.servers[0].isDefault = true;
      }
    }

    const success = await saveSettings(newSettings);
    return {
      success,
      message: success ? getTranslator()('sync.msg.serverDeleteSuccess') : getTranslator()('common.deleteFailed'),
    };
  }, [settings, saveSettings]);

  // 设置默认服务器
  const setDefaultServer = useCallback(async (serverId: string): Promise<{ success: boolean; message: string }> => {
    const newSettings: WebDAVSyncSettings = {
      ...settings,
      defaultServerId: serverId,
      servers: settings.servers.map(s => ({
        ...s,
        isDefault: s.id === serverId,
      })),
    };

    const success = await saveSettings(newSettings);
    return {
      success,
      message: success ? getTranslator()('sync.msg.defaultServerSuccess') : getTranslator()('sync.msg.setFailed'),
    };
  }, [settings, saveSettings]);

  // 测试服务器连接
  const testServerConnection = useCallback(async (server: WebDAVServerConfig): Promise<{ success: boolean; message: string }> => {
    try {
      const url = buildFullUrl(server.serverUrl, server.syncPath);
      const authType = server.authType || 'auto';

      // 直接使用 HEAD 请求验证文件访问（不创建目录，只测试认证）
      const result = await sendWebDAVRequest(
        url,
        'HEAD',
        server.username,
        server.password,
        authType,
        undefined,
        10000
      );

      if (result.success) {
        if (result.status === 200) {
          const detectedAuth = result.authType || 'Basic';
          return {
            success: true,
            message: getTranslator()('sync.msg.testFileExists', { auth: authType === 'auto' ? getTranslator()('sync.msg.authDetectedSuffix', { type: detectedAuth }) : '' }),
          };
        } else if (result.status === 404) {
          const detectedAuth = result.authType || 'Basic';
          return {
            success: true,
            message: getTranslator()('sync.msg.testFileMissing', { auth: authType === 'auto' ? getTranslator()('sync.msg.authDetectedSuffix', { type: detectedAuth }) : '' }),
          };
        } else if (result.status === 401) {
          return { success: false, message: getTranslator()('sync.msg.auth401') };
        } else {
          const statusHint: Record<number, string> = {
            403: getTranslator()('sync.msg.http403'),
            405: getTranslator()('sync.msg.http405'),
            502: getTranslator()('sync.msg.http502'),
            503: getTranslator()('sync.msg.http503'),
            507: getTranslator()('sync.msg.http507'),
          };
          const hint = result.status && statusHint[result.status] ? `（${statusHint[result.status]}）` : '';
          return { success: false, message: getTranslator()('sync.msg.connectFailedHttp', { status: result.status ?? 0, statusText: result.statusText || '', hint }) };
        }
      } else {
        // 即使 HEAD 失败，如果返回 404，也算连接成功（认证通过，只是文件不存在）
        if (result.status === 404) {
          return { success: true, message: getTranslator()('sync.msg.connectCreatable') };
        }
        return { success: false, message: getTranslator()('sync.msg.connectErrorDetail', { detail: result.error || getTranslator()('sync.msg.noErrorDetailRetry') }) };
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      return { success: false, message: getTranslator()('sync.msg.connectErrorDetail', { detail: detail || getTranslator()('sync.msg.noErrorDetailConsole') }) };
    }
  }, []);

  // 上传到指定服务器
  const uploadToServer = useCallback(async (
    server: WebDAVServerConfig,
    bookmarks: BookmarkNode[]
  ): Promise<{ success: boolean; message: string }> => {
    await updateSyncState({ isSyncing: true, errorMessage: null, currentServerId: server.id });

    try {
      // 构建带扩展名的路径
      const basePath = server.syncPath.replace(/\.(json|html|csv)$/i, '');
      const filePath = `${basePath}${getFileExtension(server.fileFormat)}`;
      const url = buildFullUrl(server.serverUrl, filePath);
      const authType = server.authType || 'auto';

      // 先创建目录（使用缓存避免重复创建）
      const dirPath = url.substring(0, url.lastIndexOf('/'));
      if (dirPath && !confirmedDirsRef.current.has(dirPath)) {
        const mkcolResult = await sendWebDAVRequest(
          dirPath,
          'MKCOL',
          server.username,
          server.password,
          authType,
          undefined,
          10000
        );
        // 405 表示目录已存在，这是正常的
        // 401 表示认证失败，需要返回错误
        if (mkcolResult.status === 401) {
          await updateSyncState({
            isSyncing: false,
            lastSyncResult: 'error',
            errorMessage: getTranslator()('sync.msg.authFailedShort'),
            currentServerId: server.id,
          });
          return { success: false, message: getTranslator()('sync.msg.authFailedCheck') };
        }
        // 其他错误（非 405）也需要处理
        if (!mkcolResult.success && mkcolResult.status !== 405) {
          if (mkcolResult.error) {
            throw new Error(mkcolResult.error);
          }
        }
        // 缓存目录已存在状态（201 创建成功 或 405 已存在）
        if (mkcolResult.success || mkcolResult.status === 405) {
          confirmedDirsRef.current.add(dirPath);
          console.log('[WebDAV] 目录已确认存在，已缓存:', dirPath);
        }
      } else if (dirPath) {
        console.log('[WebDAV] 使用缓存的目录存在状态:', dirPath);
      }

      // 序列化书签
      let bookmarksToSerialize = bookmarks;
      let content: string;

      // 如果启用了字段级加密且格式为 JSON
      if (server.encryptionType !== 'none' && server.encryptionPassword && server.encryptionScope && server.encryptionScope.length > 0) {
        if (server.fileFormat !== 'json') {
          throw new Error(getTranslator()('sync.msg.fieldEncryptJsonOnly'));
        }
        // 先加密书签字段
        bookmarksToSerialize = await encryptBookmarksRecursive(
          bookmarks,
          server.encryptionType,
          server.encryptionScope,
          server.encryptionPassword
        );
        // 序列化，不进行整体加密（因为字段已经加密）
        content = serializeBookmarks(bookmarksToSerialize, server.fileFormat);
      } else {
        // 没有字段级加密，序列化后再整体加密
        const serialized = serializeBookmarks(bookmarks, server.fileFormat);
        try {
          content = await encryptData(serialized, server.encryptionType, server.encryptionPassword);
        } catch (error) {
          throw new Error(getTranslator()('sync.msg.encryptFailed', { message: error instanceof Error ? error.message : getTranslator()('sync.msg.unknownError') }));
        }
      }

      // 发送 PUT 请求
      const result = await sendWebDAVRequest(
        url,
        'PUT',
        server.username,
        server.password,
        authType,
        content,
        30000
      );

      if (result.success && result.status && result.status >= 200 && result.status < 300) {
        const now = Date.now();
        await updateSyncState({
          isSyncing: false,
          lastSyncTime: now,
          lastSyncResult: 'success',
          errorMessage: null,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${now}`,
          timestamp: now,
          type: 'upload',
          result: 'success',
          bookmarkCount: countBookmarks(bookmarks),
          serverId: server.id,
          serverName: server.name,
        });

        const formatName = server.fileFormat.toUpperCase();
        const encryptInfo = server.encryptionType !== 'none' ? getTranslator()(server.encryptionType === 'aes' ? 'sync.msg.encInfoAes' : 'sync.msg.encInfoPassword') : '';
        return { success: true, message: getTranslator()('sync.msg.uploadSuccess', { name: server.name, format: formatName, encrypt: encryptInfo, count: countBookmarks(bookmarks) }) };
      } else if (result.status === 401) {
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: getTranslator()('sync.msg.authFailedShort'),
          currentServerId: server.id,
        });
        return { success: false, message: getTranslator()('sync.msg.authFailedCheck') };
      } else {
        const errorMsg = result.error || getTranslator()('sync.msg.uploadFailedHttp', { status: result.status ?? 0 });
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: errorMsg,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${Date.now()}`,
          timestamp: Date.now(),
          type: 'upload',
          result: 'error',
          bookmarkCount: 0,
          serverId: server.id,
          serverName: server.name,
          errorMessage: errorMsg,
        });

        return { success: false, message: errorMsg };
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : getTranslator()('sync.msg.unknownError');
      await updateSyncState({
        isSyncing: false,
        lastSyncResult: 'error',
        errorMessage: errorMsg,
        currentServerId: server.id,
      });

      await addSyncHistory({
        id: `sync_${Date.now()}`,
        timestamp: Date.now(),
        type: 'upload',
        result: 'error',
        bookmarkCount: 0,
        serverId: server.id,
        serverName: server.name,
        errorMessage: errorMsg,
      });

      return { success: false, message: getTranslator()('sync.msg.uploadError', { message: errorMsg }) };
    }
  }, [updateSyncState, addSyncHistory]);

  // 从指定服务器下载
  const downloadFromServer = useCallback(async (
    server: WebDAVServerConfig
  ): Promise<{ success: boolean; message: string; data?: BookmarkNode[] }> => {
    await updateSyncState({ isSyncing: true, errorMessage: null, currentServerId: server.id });

    try {
      // 构建带扩展名的路径
      const basePath = server.syncPath.replace(/\.(json|html|csv)$/i, '');
      const filePath = `${basePath}${getFileExtension(server.fileFormat)}`;
      const url = buildFullUrl(server.serverUrl, filePath);
      const authType = server.authType || 'auto';

      // 发送 GET 请求
      const result = await sendWebDAVRequest(
        url,
        'GET',
        server.username,
        server.password,
        authType,
        undefined,
        30000
      );

      if (result.success && result.status === 200 && result.body) {
        let content: string;
        let bookmarks: BookmarkNode[];

        // 判断是整体加密还是字段级加密
        // 根据服务器配置和文件格式判断
        const hasFieldEncryption = server.encryptionType !== 'none' &&
                                   server.encryptionPassword &&
                                   server.encryptionScope &&
                                   server.encryptionScope.length > 0 &&
                                   server.fileFormat === 'json';

        if (hasFieldEncryption) {
          // 字段级加密：直接反序列化，不解密整体数据
          content = result.body;
          bookmarks = deserializeBookmarks(content, server.fileFormat);
          // 解密书签字段
          bookmarks = await decryptBookmarksRecursive(bookmarks, server.encryptionType, server.encryptionPassword);
        } else {
          // 整体加密：先解密整体数据
          try {
            content = await decryptData(result.body, server.encryptionType, server.encryptionPassword);
          } catch (error) {
            throw new Error(getTranslator()('sync.msg.decryptFailed', { message: error instanceof Error ? error.message : getTranslator()('sync.msg.unknownError') }));
          }
          bookmarks = deserializeBookmarks(content, server.fileFormat);
        }

        const bookmarkCount = countBookmarks(bookmarks);

        const now = Date.now();
        await updateSyncState({
          isSyncing: false,
          lastSyncTime: now,
          lastSyncResult: 'success',
          errorMessage: null,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${now}`,
          timestamp: now,
          type: 'download',
          result: 'success',
          bookmarkCount: bookmarkCount,
          serverId: server.id,
          serverName: server.name,
        });

        const formatName = server.fileFormat.toUpperCase();
        const encryptInfo = server.encryptionType !== 'none' ? getTranslator()(server.encryptionType === 'aes' ? 'sync.msg.decInfoAes' : 'sync.msg.decInfoPassword') : '';

        return {
          success: true,
          message: getTranslator()('sync.msg.downloadSuccess', { name: server.name, format: formatName, encrypt: encryptInfo, count: bookmarkCount }),
          data: bookmarks,
        };
      } else if (result.status === 404) {
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: getTranslator()('sync.msg.fileMissing'),
          currentServerId: server.id,
        });
        return { success: false, message: getTranslator()('sync.msg.remoteFileMissing') };
      } else if (result.status === 401) {
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: getTranslator()('sync.msg.authFailedShort'),
          currentServerId: server.id,
        });
        return { success: false, message: getTranslator()('sync.msg.authFailedCheck') };
      } else {
        const errorMsg = result.error || getTranslator()('sync.msg.downloadFailedHttp', { status: result.status ?? 0 });
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: errorMsg,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${Date.now()}`,
          timestamp: Date.now(),
          type: 'download',
          result: 'error',
          bookmarkCount: 0,
          serverId: server.id,
          serverName: server.name,
          errorMessage: errorMsg,
        });

        return { success: false, message: errorMsg };
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : getTranslator()('sync.msg.unknownError');
      await updateSyncState({
        isSyncing: false,
        lastSyncResult: 'error',
        errorMessage: errorMsg,
        currentServerId: server.id,
      });

      await addSyncHistory({
        id: `sync_${Date.now()}`,
        timestamp: Date.now(),
        type: 'download',
        result: 'error',
        bookmarkCount: 0,
        serverId: server.id,
        serverName: server.name,
        errorMessage: errorMsg,
      });

      return { success: false, message: getTranslator()('sync.msg.downloadError', { message: errorMsg }) };
    }
  }, [updateSyncState, addSyncHistory]);

  // 上传到默认服务器（兼容旧接口）
  const uploadBookmarks = useCallback(async (bookmarks: BookmarkNode[]): Promise<{ success: boolean; message: string }> => {
    const server = defaultServer();
    if (!server) {
      return { success: false, message: getTranslator()('sync.msg.noServerConfigured') };
    }
    return uploadToServer(server, bookmarks);
  }, [defaultServer, uploadToServer]);

  // 从默认服务器下载（兼容旧接口）
  const downloadBookmarks = useCallback(async (): Promise<{ success: boolean; message: string; data?: BookmarkNode[] }> => {
    const server = defaultServer();
    if (!server) {
      return { success: false, message: getTranslator()('sync.msg.noServerConfigured') };
    }
    return downloadFromServer(server);
  }, [defaultServer, downloadFromServer]);

  // 测试默认服务器连接（兼容旧接口）
  const testConnection = useCallback(async (): Promise<{ success: boolean; message: string }> => {
    const server = defaultServer();
    if (!server) {
      return { success: false, message: getTranslator()('sync.msg.noServerConfigured') };
    }
    return testServerConnection(server);
  }, [defaultServer, testServerConnection]);

  // 清空历史记录
  const clearHistory = useCallback(async () => {
    try {
      await extensionStorage.set({ [STORAGE_HISTORY_KEY]: [] });
      setSyncHistory([]);
      return true;
    } catch (error) {
      console.error('清空历史记录失败:', error);
      return false;
    }
  }, []);

  // 删除云端文件
  const deleteCloudFile = useCallback(async (
    server: WebDAVServerConfig
  ): Promise<{ success: boolean; message: string }> => {
    await updateSyncState({ isSyncing: true, errorMessage: null, currentServerId: server.id });

    try {
      // 构建带扩展名的路径
      const basePath = server.syncPath.replace(/\.(json|html|csv)$/i, '');
      const filePath = `${basePath}${getFileExtension(server.fileFormat)}`;
      const url = buildFullUrl(server.serverUrl, filePath);
      const authType = server.authType || 'auto';

      // 发送 DELETE 请求
      const result = await sendWebDAVRequest(
        url,
        'DELETE',
        server.username,
        server.password,
        authType,
        undefined,
        30000
      );

      if (result.success && (result.status === 200 || result.status === 201 || result.status === 204)) {
        const now = Date.now();
        await updateSyncState({
          isSyncing: false,
          lastSyncTime: now,
          lastSyncResult: 'success',
          errorMessage: null,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${now}`,
          timestamp: now,
          type: 'delete',
          result: 'success',
          bookmarkCount: 0,
          serverId: server.id,
          serverName: server.name,
        });

        return { success: true, message: getTranslator()('sync.msg.deleteCloudSuccess', { name: server.name }) };
      } else if (result.status === 401) {
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: getTranslator()('sync.msg.authFailedShort'),
          currentServerId: server.id,
        });
        return { success: false, message: getTranslator()('sync.msg.authFailedCheck') };
      } else if (result.status === 404) {
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: getTranslator()('sync.msg.fileMissing'),
          currentServerId: server.id,
        });
        return { success: false, message: getTranslator()('sync.msg.cloudFileMissing') };
      } else {
        const errorMsg = result.error || getTranslator()('sync.msg.deleteFailedHttp', { status: result.status ?? 0 });
        await updateSyncState({
          isSyncing: false,
          lastSyncResult: 'error',
          errorMessage: errorMsg,
          currentServerId: server.id,
        });

        await addSyncHistory({
          id: `sync_${Date.now()}`,
          timestamp: Date.now(),
          type: 'delete',
          result: 'error',
          bookmarkCount: 0,
          serverId: server.id,
          serverName: server.name,
          errorMessage: errorMsg,
        });

        return { success: false, message: errorMsg };
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : getTranslator()('sync.msg.unknownError');
      await updateSyncState({
        isSyncing: false,
        lastSyncResult: 'error',
        errorMessage: errorMsg,
        currentServerId: server.id,
      });

      await addSyncHistory({
        id: `sync_${Date.now()}`,
        timestamp: Date.now(),
        type: 'delete',
        result: 'error',
        bookmarkCount: 0,
        serverId: server.id,
        serverName: server.name,
        errorMessage: errorMsg,
      });

      return { success: false, message: getTranslator()('sync.msg.deleteError', { message: errorMsg }) };
    }
  }, [updateSyncState, addSyncHistory]);

  return {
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
    uploadBookmarks,
    downloadBookmarks,
    testConnection,
    deleteCloudFile,
    clearHistory,
    // 导出工具函数
    getFileExtension,
    serializeBookmarks,
    deserializeBookmarks,
  };
}

// 统计书签数量
function countBookmarks(nodes: BookmarkNode[]): number {
  let count = 0;
  const traverse = (nodes: BookmarkNode[]) => {
    for (const node of nodes) {
      if (node.url) {
        count++;
      }
      if (node.children) {
        traverse(node.children);
      }
    }
  };
  traverse(nodes);
  return count;
}
