import type { BookmarkNode } from '../types';
import { getTranslator } from '../i18n';

export type ExportFormat = 'json' | 'html' | 'netscape';

/** 将书签树扁平化为带路径的数组 */
export function flattenBookmarksWithPath(nodes: BookmarkNode[]): Array<{ title: string; url: string; path: string }> {
  const results: Array<{ title: string; url: string; path: string }> = [];

  const traverse = (nodeList: BookmarkNode[], currentPath: string[]) => {
    for (const node of nodeList) {
      if (node.url) {
        results.push({
          title: node.title,
          url: node.url,
          path: currentPath.join(' / ') || getTranslator()('common.rootFolder')
        });
      }
      if (node.children) {
        traverse(node.children, [...currentPath, node.title]);
      }
    }
  };

  traverse(nodes, []);
  return results;
}

/** 导出为JSON格式 */
export function exportToJSON(bookmarks: BookmarkNode[]): string {
  const data = flattenBookmarksWithPath(bookmarks);
  return JSON.stringify(data, null, 2);
}

/** 导出为Netscape HTML格式 */
export function exportToNetscape(bookmarks: BookmarkNode[]): string {
  const escapeHtml = (text: string): string => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
`;

  const buildDL = (nodes: BookmarkNode[], depth: number): string => {
    let result = '';
    const indent = '    '.repeat(depth);

    for (const node of nodes) {
      if (node.url) {
        const addDate = node.dateAdded
          ? Math.floor(node.dateAdded / 1000)
          : Math.floor(Date.now() / 1000);
        result += `${indent}<DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${addDate}">${escapeHtml(node.title)}</A>\n`;
      } else {
        const addDate = node.dateAdded
          ? Math.floor(node.dateAdded / 1000)
          : Math.floor(Date.now() / 1000);
        const modifyDate = node.dateGroupModified
          ? Math.floor(node.dateGroupModified / 1000)
          : addDate;

        result += `${indent}<DT><H3 ADD_DATE="${addDate}" LAST_MODIFIED="${modifyDate}">${escapeHtml(node.title)}</H3>\n`;

        if (node.children && node.children.length > 0) {
          result += `${indent}<DL><p>\n`;
          result += buildDL(node.children, depth + 1);
          result += `${indent}</DL><p>\n`;
        }
      }
    }

    return result;
  };

  html += buildDL(bookmarks, 1);
  html += '</DL><p>\n';

  return html;
}

/** 导出为普通HTML格式 */
export function exportToHTML(bookmarks: BookmarkNode[]): string {
  const escapeHtml = (text: string): string => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  let html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(getTranslator()('bookmarks.exportPageTitle'))}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f5f5f5; padding: 20px; }
        .container { max-width: 1200px; margin: 0 auto; }
        h1 { color: #333; margin-bottom: 20px; padding-bottom: 10px; border-bottom: 2px solid #3b82f6; }
        .folder { background: white; border-radius: 8px; margin-bottom: 16px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        .folder-title { background: #f8fafc; padding: 12px 16px; font-weight: 600; color: #1e293b; border-bottom: 1px solid #e2e8f0; }
        .bookmark-list { padding: 12px 16px; }
        .bookmark { padding: 8px 0; border-bottom: 1px solid #f1f5f9; display: flex; align-items: center; gap: 8px; }
        .bookmark:last-child { border-bottom: none; }
        .bookmark a { color: #3b82f6; text-decoration: none; font-size: 14px; }
        .bookmark a:hover { text-decoration: underline; }
        .bookmark .url { color: #94a3b8; font-size: 12px; margin-left: 8px; }
        .stats { background: white; padding: 16px; border-radius: 8px; margin-bottom: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; }
        .stat-item { text-align: center; }
        .stat-value { font-size: 24px; font-weight: bold; color: #3b82f6; }
        .stat-label { font-size: 12px; color: #64748b; margin-top: 4px; }
    </style>
</head>
<body>
    <div class="container">
        <h1>📚 ${escapeHtml(getTranslator()('bookmarks.exportHeading'))}</h1>
`;

  const flatBookmarks = flattenBookmarksWithPath(bookmarks);
  html += `
        <div class="stats">
            <div class="stats-grid">
                <div class="stat-item">
                    <div class="stat-value">${flatBookmarks.length}</div>
                    <div class="stat-label">${escapeHtml(getTranslator()('bookmarks.totalBookmarksLabel'))}</div>
                </div>
            </div>
        </div>
`;

  const grouped = flatBookmarks.reduce((acc, bm) => {
    if (!acc[bm.path]) acc[bm.path] = [];
    acc[bm.path].push(bm);
    return acc;
  }, {} as Record<string, typeof flatBookmarks>);

  for (const [path, items] of Object.entries(grouped)) {
    html += `
        <div class="folder">
            <div class="folder-title">📁 ${escapeHtml(path)}</div>
            <div class="bookmark-list">
`;
    for (const item of items) {
      html += `
                <div class="bookmark">
                    🔗 <a href="${escapeHtml(item.url)}" target="_blank">${escapeHtml(item.title || getTranslator()('bookmarks.untitled'))}</a>
                    <span class="url">${escapeHtml(item.url)}</span>
                </div>
`;
    }
    html += `
            </div>
        </div>
`;
  }

  html += `
    </div>
</body>
</html>`;

  return html;
}

/** 下载文件 */
export function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** 生成导出内容与文件名 */
export function buildExport(format: ExportFormat, bookmarks: BookmarkNode[]): {
  content: string;
  filename: string;
  mimeType: string;
} {
  const date = new Date().toISOString().slice(0, 10);
  switch (format) {
    case 'json':
      return {
        content: exportToJSON(bookmarks),
        filename: `bookmarks_${date}.json`,
        mimeType: 'application/json'
      };
    case 'netscape':
      return {
        content: exportToNetscape(bookmarks),
        filename: `bookmarks_${date}.html`,
        mimeType: 'text/html'
      };
    case 'html':
    default:
      return {
        content: exportToHTML(bookmarks),
        filename: `bookmarks_${date}.html`,
        mimeType: 'text/html'
      };
  }
}

/** 统计书签树中的文件夹数（含根级文件夹本身） */
export function countFolders(nodes: BookmarkNode[]): number {
  let total = 0;
  const traverse = (nodeList: BookmarkNode[]) => {
    for (const node of nodeList) {
      if (!node.url) {
        total++;
        if (node.children) traverse(node.children);
      }
    }
  };
  traverse(nodes);
  return total;
}
