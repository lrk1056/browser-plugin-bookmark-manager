/**
 * 书签文件解析工具（合并页 / 导入导出页共用）
 *
 * 关键点：浏览器使用 HTML5 解析算法处理 Netscape 书签文件时，
 * `<DT><H3>文件夹</H3>` 后面的 `<DL>` 不会被当作 DT 的「相邻兄弟」，
 * 而是会成为该 DT 的「子节点」（夸克 / Chrome / Edge 导出文件均如此）。
 * 旧实现用 `dt.querySelector(':scope + dl')` 找兄弟节点，因此所有子文件夹
 * 里的书签都被跳过，只剩根目录下的少数几条。
 *
 * 本实现不依赖具体的 DOM 层级假设：
 * 1. 先为文档中每一个 <DL> 找到它所属的文件夹名（父 DT 或前置兄弟 DT 中的 <H3>）；
 * 2. 再遍历全部 <a href>，沿祖先链收集所有 <DL> 对应的文件夹名，还原完整路径；
 * 3. 同时处理多个顶层 <DL>、<DD> 包裹、大写/小写标签、实体转义等常见差异。
 */

export type BookmarkFileFormat = 'json' | 'html';

export interface ParsedBookmark {
  /** 稳定 ID：筛选/排序后仍可正确对应选中状态 */
  id: string;
  title: string;
  url: string;
  /** 以 " / " 分隔的文件夹路径 */
  path: string;
  /** 同一文件内是否出现了相同 URL（首条为 false） */
  duplicateInFile: boolean;
}

export interface ParseNotice {
  level: 'warning' | 'info';
  message: string;
}

export interface BookmarkParseStats {
  /** 源文件中 <a href> 标签的数量（HTML）/ 数据条目数量（JSON） */
  sourceLinkCount: number;
  /** 成功解析并保留的书签数量 */
  parsedCount: number;
  /** 被忽略的链接数量（空链接 / 非法协议 / 非法 URL） */
  skippedCount: number;
  /** 被忽略的原因明细 */
  skippedReasons: Record<string, number>;
  /** 文件内重复 URL 的数量 */
  fileDuplicateCount: number;
  /** 检测到的文件夹数量 */
  folderCount: number;
  /** 最深文件夹层级 */
  maxDepth: number;
}

export interface BookmarkParseResult {
  format: BookmarkFileFormat;
  bookmarks: ParsedBookmark[];
  stats: BookmarkParseStats;
  notices: ParseNotice[];
}

export const BOOKMARK_PATH_SEPARATOR = ' / ';
export function getBookmarkRootPath(): string {
  return getTranslator()('import.rootPath');
}
import { getTranslator } from '../i18n';

const PATH_SEPARATOR = BOOKMARK_PATH_SEPARATOR;
const ROOT_PATH = () => getBookmarkRootPath();
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'ftp:', 'file:']);

function normalizePathSegment(name: string): string {
  // 避免文件夹名本身包含 "/" 时与路径分隔符冲突
  return name.replace(/\s*\/\s*/g, '／').trim() || getTranslator()('import.unnamedFolder');
}

function directChildText(element: Element, tagName: string): string | undefined {
  for (const child of Array.from(element.children)) {
    if (child.tagName === tagName) {
      return (child.textContent || '').trim();
    }
  }
  return undefined;
}

function isSafeUrl(rawUrl: string): { ok: boolean; reason?: string } {
  const url = rawUrl.trim();
  if (!url) return { ok: false, reason: getTranslator()('import.emptyLink') };
  if (/^(javascript|data|vbscript)\s*:/i.test(url)) {
    return { ok: false, reason: getTranslator()('import.unsafeProtocol') };
  }
  try {
    const parsed = new URL(url);
    if (!SAFE_PROTOCOLS.has(parsed.protocol)) {
      return { ok: false, reason: getTranslator()('import.unsupportedProtocol', { protocol: parsed.protocol }) };
    }
  } catch {
    return { ok: false, reason: getTranslator()('import.invalidFormat') };
  }
  return { ok: true };
}

function titleFromUrl(url: string): string {
  try {
    return new URL(url).hostname || getTranslator()('bookmarks.untitled');
  } catch {
    return getTranslator()('bookmarks.untitled');
  }
}

/** 自动识别文件格式（大小写不敏感，不依赖扩展名） */
export function detectBookmarkFormat(data: string, fileName = ''): BookmarkFileFormat {
  const trimmed = data.trim();
  try {
    JSON.parse(trimmed);
    return 'json';
  } catch {
    // 不是 JSON，继续按 HTML 判断
  }
  if (/<a\b[^>]*\bhref\s*=/i.test(trimmed) || /<dl\b/i.test(trimmed) || /<!doctype\s+netscape/i.test(trimmed)) {
    return 'html';
  }
  return /\.json$/i.test(fileName) ? 'json' : 'html';
}

/** 还原每个 <DL> 所属的文件夹名，兼容「DL 是 DT 子节点」和「DL 是 DT 兄弟节点」两种结构 */
function buildFolderMap(doc: Document): Map<Element, string> {
  const folderMap = new Map<Element, string>();

  for (const dl of Array.from(doc.querySelectorAll('dl'))) {
    let name: string | undefined;

    // 结构 A（Chrome / 夸克 / Edge 的 HTML5 解析结果）：<DT><H3>文件夹</H3><DL>...</DL>
    const parent = dl.parentElement;
    if (parent && parent.tagName === 'DT') {
      name = directChildText(parent, 'H3');
    }

    // 结构 B（标准 Netscape / XHTML 式）：<DT><H3>文件夹</H3></DT><DL>...</DL>
    if (!name) {
      let sibling = dl.previousElementSibling;
      while (sibling) {
        if (sibling.tagName === 'DL') break;
        if (sibling.tagName === 'DT') {
          name = directChildText(sibling, 'H3');
          break;
        }
        sibling = sibling.previousElementSibling;
      }
    }

    if (name) folderMap.set(dl, normalizePathSegment(name));
  }

  return folderMap;
}

/** 沿祖先链收集文件夹名 */
function resolvePath(anchor: Element, folderMap: Map<Element, string>): string[] {
  const parts: string[] = [];
  let node: Element | null = anchor.parentElement;
  while (node) {
    if (node.tagName === 'DL') {
      const name = folderMap.get(node);
      if (name) parts.unshift(name);
    }
    node = node.parentElement;
  }
  return parts;
}

function finalize(
  format: BookmarkFileFormat,
  sourceLinkCount: number,
  foundFolders: number,
  items: Array<Omit<ParsedBookmark, 'id' | 'duplicateInFile'>>,
  skippedReasons: Record<string, number>
): BookmarkParseResult {
  const seen = new Set<string>();
  const bookmarks: ParsedBookmark[] = [];
  let fileDuplicateCount = 0;
  let maxDepth = 0;

  items.forEach((item, index) => {
    const duplicateInFile = seen.has(item.url);
    if (duplicateInFile) fileDuplicateCount++;
    else seen.add(item.url);

    bookmarks.push({
      ...item,
      id: `bm-${index}`,
      duplicateInFile
    });
    maxDepth = Math.max(maxDepth, item.path === ROOT_PATH() ? 0 : item.path.split(PATH_SEPARATOR).length);
  });

  const skippedCount = Object.values(skippedReasons).reduce((sum, count) => sum + count, 0);
  const notices: ParseNotice[] = [];

  const accounted = bookmarks.length + skippedCount;
  if (sourceLinkCount > 0 && accounted < sourceLinkCount) {
    notices.push({
      level: 'warning',
      message: getTranslator()('import.sourceMismatch', { source: sourceLinkCount, parsed: accounted, missing: sourceLinkCount - accounted })
    });
  }
  if (skippedCount > 0) {
    const detail = Object.entries(skippedReasons)
      .map(([reason, count]) => getTranslator()('import.reasonCount', { reason, count }))
      .join('、');
    notices.push({
      level: 'warning',
      message: getTranslator()('import.skippedNotice', { count: skippedCount, detail })
    });
  }
  if (fileDuplicateCount > 0) {
    notices.push({
      level: 'info',
      message: getTranslator()('import.duplicateNotice', { count: fileDuplicateCount })
    });
  }
  if (foundFolders === 0 && bookmarks.length > 0) {
    notices.push({
      level: 'info',
      message: getTranslator()('import.noFoldersNotice')
    });
  }

  return {
    format,
    bookmarks,
    stats: {
      sourceLinkCount,
      parsedCount: bookmarks.length,
      skippedCount,
      skippedReasons,
      fileDuplicateCount,
      folderCount: foundFolders,
      maxDepth
    },
    notices
  };
}

/** 解析 Netscape / Chrome / 夸克 等浏览器导出的 HTML 书签文件 */
export function parseHtmlBookmarkFile(html: string): BookmarkParseResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const folderMap = buildFolderMap(doc);
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  const sourceLinkCount = (html.match(/<a\b[^>]*?\bhref\s*=/gi) || []).length || anchors.length;

  const items: Array<Omit<ParsedBookmark, 'id' | 'duplicateInFile'>> = [];
  const skippedReasons: Record<string, number> = {};

  for (const anchor of anchors) {
    const rawUrl = (anchor.getAttribute('href') || '').trim();
    const check = isSafeUrl(rawUrl);
    if (!check.ok) {
      const reason = check.reason || getTranslator()('import.invalidLink');
      skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
      continue;
    }

    const parts = resolvePath(anchor, folderMap);
    items.push({
      title: (anchor.textContent || '').trim() || titleFromUrl(rawUrl),
      url: rawUrl,
      path: parts.length ? parts.join(PATH_SEPARATOR) : ROOT_PATH()
    });
  }

  return finalize('html', sourceLinkCount, doc.querySelectorAll('h3').length, items, skippedReasons);
}

interface RawJsonNode {
  url?: unknown;
  link?: unknown;
  title?: unknown;
  name?: unknown;
  path?: unknown;
  children?: unknown;
  roots?: unknown;
  bookmarks?: unknown;
}

function isRecord(value: unknown): value is RawJsonNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析 JSON 书签文件：支持扁平数组、本扩展导出格式、Chrome getTree() 结构 */
export function parseJsonBookmarkFile(json: string): BookmarkParseResult {
  const data: unknown = JSON.parse(json);
  const items: Array<Omit<ParsedBookmark, 'id' | 'duplicateInFile'>> = [];
  const skippedReasons: Record<string, number> = {};
  let sourceLinkCount = 0;
  let folderCount = 0;

  const visit = (value: unknown, path: string[]): void => {
    if (Array.isArray(value)) {
      value.forEach(entry => visit(entry, path));
      return;
    }
    if (!isRecord(value)) return;

    const rawUrl = typeof value.url === 'string' ? value.url : typeof value.link === 'string' ? value.link : '';
    const title = (typeof value.title === 'string' && value.title.trim()) ||
      (typeof value.name === 'string' && value.name.trim()) || '';

    if (rawUrl) {
      sourceLinkCount++;
      const check = isSafeUrl(rawUrl);
      if (!check.ok) {
        const reason = check.reason || getTranslator()('import.invalidLink');
        skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
      } else {
        const explicitPath = typeof value.path === 'string' && value.path.trim() && value.path !== ROOT_PATH()
          ? normalizePathSegment(value.path)
          : '';
        items.push({
          title: title || titleFromUrl(rawUrl),
          url: rawUrl.trim(),
          path: explicitPath || (path.length ? path.join(PATH_SEPARATOR) : ROOT_PATH())
        });
      }
    } else if (title) {
      folderCount++;
    }

    if (Array.isArray(value.children)) {
      const nextPath = title ? [...path, normalizePathSegment(title)] : path;
      visit(value.children, nextPath);
    }
  };

  if (isRecord(data) && isRecord(data.roots)) {
    Object.values(data.roots).forEach(root => visit(root, []));
  } else if (isRecord(data) && Array.isArray(data.bookmarks)) {
    visit(data.bookmarks, []);
  } else {
    visit(data, []);
  }

  return finalize('json', sourceLinkCount, folderCount, items, skippedReasons);
}

/** 统一入口 */
export function parseBookmarkFile(data: string, format: BookmarkFileFormat): BookmarkParseResult {
  if (format === 'json') return parseJsonBookmarkFile(data);
  return parseHtmlBookmarkFile(data);
}
