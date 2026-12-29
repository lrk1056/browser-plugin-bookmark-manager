/** 书签导入解析与导出格式的单元测试。 */
import assert from 'node:assert/strict';
import { loadModule } from './lib/bundle-ts.mjs';
import { test, summary } from './lib/test-harness.mjs';

// exportToNetscape / exportToHTML 使用 document.createElement('div') 做 HTML 转义
globalThis.document = {
  createElement() {
    return {
      textContent: '',
      get innerHTML() {
        return String(this.textContent)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      },
    };
  },
};

const exp = await loadModule('src/utils/bookmarkExporter.ts');
const parser = await loadModule('src/utils/bookmarkFileParser.ts');

const tree = [
  {
    id: '1', title: 'Bar', children: [
      { id: '10', title: 'Tools & <Docs>', dateAdded: 1700000000000, children: [
        { id: '101', title: 'A & B', url: 'https://example.com/?a=1&b=2', dateAdded: 1700000000000 },
      ] },
      { id: '102', title: 'Root link', url: 'https://github.com/', dateAdded: 1700000000000 },
    ],
  },
];

console.log('bookmarkFileParser / bookmarkExporter');

test('flattenBookmarksWithPath 输出带文件夹路径的扁平列表', () => {
  const flat = exp.flattenBookmarksWithPath(tree);
  assert.equal(flat.length, 2);
  assert.equal(flat[0].title, 'A & B');
  assert.ok(flat[0].path.includes('Tools & <Docs>'));
  assert.ok(flat[1].path.length > 0);
});

test('exportToJSON 生成可解析的 JSON 且保留路径', () => {
  const json = JSON.parse(exp.exportToJSON(tree));
  assert.equal(json.length, 2);
  assert.equal(json[0].url, 'https://example.com/?a=1&b=2');
});

test('exportToNetscape 输出标准头、文件夹结构并转义 HTML', () => {
  const html = exp.exportToNetscape(tree);
  assert.ok(html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'));
  assert.ok(html.includes('<DT><H3'));
  assert.ok(html.includes('<DT><A HREF="https://example.com/?a=1&amp;b=2"'));
  assert.ok(html.includes('Tools &amp; &lt;Docs&gt;'));
  assert.ok(html.includes('ADD_DATE="1700000000"'));
});

test('exportToHTML 输出完整 HTML 页面并转义特殊字符', () => {
  const html = exp.exportToHTML(tree);
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('A &amp; B'));
  assert.ok(html.includes('https://example.com/?a=1&amp;b=2'));
});

test('countFolders 统计含根级在内的文件夹数量', () => {
  assert.equal(exp.countFolders(tree), 2);
});

test('buildExport 返回正确的文件名与 MIME 类型', () => {
  const result = exp.buildExport('json', tree);
  assert.match(result.filename, /^bookmarks_\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(result.mimeType, 'application/json');
  assert.equal(exp.buildExport('html', tree).mimeType, 'text/html');
  assert.equal(exp.buildExport('netscape', tree).mimeType, 'text/html');
});

test('detectBookmarkFormat 依据内容自动识别 JSON / HTML', () => {
  assert.equal(parser.detectBookmarkFormat('{"bookmarks":[]}'), 'json');
  assert.equal(parser.detectBookmarkFormat('<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<A HREF="https://a.com">A</A>'), 'html');
  assert.equal(parser.detectBookmarkFormat('garbage', 'export.json'), 'json');
});

test('parseJsonBookmarkFile 扁平数组：保留路径、过滤危险协议、标记文件内重复', () => {
  const input = JSON.stringify([
    { title: 'A', url: 'https://a.com', path: 'Work / Tools' },
    { title: 'Bad', url: 'javascript:alert(1)' },
    { title: 'A dup', url: 'https://a.com' },
  ]);
  const result = parser.parseJsonBookmarkFile(input);
  assert.equal(result.format, 'json');
  assert.equal(result.stats.sourceLinkCount, 3);
  assert.equal(result.stats.parsedCount, 2);
  assert.equal(result.stats.skippedCount, 1);
  assert.equal(result.stats.fileDuplicateCount, 1);
  assert.equal(result.bookmarks[0].path, 'Work／Tools'); // 路径分隔符冲突时归一为全角斜杠
  assert.equal(result.bookmarks[1].duplicateInFile, true);
  assert.ok(result.notices.some(n => n.level === 'warning'));
  assert.ok(result.notices.some(n => n.level === 'info'));
});

test('parseJsonBookmarkFile 支持 Chrome getTree() roots 嵌套结构', () => {
  const input = JSON.stringify({
    roots: {
      bookmark_bar: {
        title: 'Bookmarks bar',
        children: [
          { title: 'Folder', children: [{ title: 'X', url: 'https://x.com' }] },
        ],
      },
    },
  });
  const result = parser.parseJsonBookmarkFile(input);
  assert.equal(result.stats.parsedCount, 1);
  assert.equal(result.bookmarks[0].path, 'Bookmarks bar / Folder');
  assert.equal(result.stats.folderCount, 2);
});

test('parseBookmarkFile 统一入口按格式分派', () => {
  const result = parser.parseBookmarkFile('[{"title":"A","url":"https://a.com"}]', 'json');
  assert.equal(result.stats.parsedCount, 1);
  assert.equal(result.bookmarks[0].id, 'bm-0');
});

summary('bookmarkFileParser / bookmarkExporter');
