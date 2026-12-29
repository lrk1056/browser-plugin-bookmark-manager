/** 书签树遍历、重复检测、域名归一与画像统计的单元测试。 */
import assert from 'node:assert/strict';
import { loadModule } from './lib/bundle-ts.mjs';
import { test, summary } from './lib/test-harness.mjs';

const h = await loadModule('src/utils/bookmarkHelpers.ts');

const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const tree = [
  {
    id: '0', title: 'root', parentId: '-1', children: [
      {
        id: '1', title: 'Bookmarks bar', parentId: '0', children: [
          {
            id: '10', title: 'Dev', parentId: '1', children: [
              { id: '101', title: 'GitHub', url: 'https://github.com/lrk1056/repo', parentId: '10', dateAdded: now - 10 * DAY },
              { id: '102', title: 'GitHub dup', url: 'https://github.com/lrk1056/repo?utm_source=test', parentId: '10', dateAdded: now },
              { id: '103', title: 'Empty', parentId: '10', children: [] },
            ],
          },
          {
            id: '11', title: 'Work', parentId: '1', children: [
              { id: '111', title: 'Docs', url: 'http://www.example.com:8080/a/?b=2&a=1#top', parentId: '11', dateAdded: now - 100 * DAY },
              { id: '112', title: 'Docs www', url: 'https://example.com:8080/a/?a=1&b=2&_ga=123#top', parentId: '11', dateAdded: now - 40 * DAY },
              { id: '113', title: 'Local 3000', url: 'http://localhost:3000/', parentId: '11', dateAdded: now - 20 * DAY },
              { id: '114', title: 'Local 8080', url: 'http://localhost:8080/', parentId: '11', dateAdded: now - 20 * DAY },
            ],
          },
        ],
      },
    ],
  },
];

console.log('bookmarkHelpers');

test('traverseBookmarks 按深度访问全部节点', () => {
  const visited = [];
  h.traverseBookmarks(tree, (node, depth) => visited.push([node.id, depth]));
  assert.equal(visited.length, 11);
  assert.deepEqual(visited.find(([id]) => id === '101'), ['101', 3]);
});

test('getBookmarkPathString 还原完整文件夹路径', () => {
  const node = tree[0].children[0].children[0].children[0];
  assert.equal(h.getBookmarkPathString(node, tree), 'root / Bookmarks bar / Dev / GitHub');
  assert.equal(h.getBookmarkPathString(tree[0], tree), 'root');
});

test('findEmptyFolders 跳过系统根文件夹且只返回真正空文件夹', () => {
  const empty = h.findEmptyFolders(tree);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].id, '103');
  assert.equal(empty[0].path, 'root / Bookmarks bar / Dev / Empty');
});

test('isTrackingParam 只识别常见跟踪参数', () => {
  assert.equal(h.isTrackingParam('utm_source'), true);
  assert.equal(h.isTrackingParam('UTM_CAMPAIGN'), true);
  assert.equal(h.isTrackingParam('fbclid'), true);
  assert.equal(h.isTrackingParam('id'), false);
  assert.equal(h.isTrackingParam('page'), false);
});

test('normalizeUrlForMatching 三档语义正确', () => {
  const url = '  http://www.example.com:8080/a/?b=2&utm_source=x&a=1#top  ';
  assert.equal(h.normalizeUrlForMatching(url, 'exact'), url.trim());
  assert.equal(
    h.normalizeUrlForMatching(url, 'removeParams'),
    'http://www.example.com:8080/a/?a=1&b=2#top'
  );
  assert.equal(
    h.normalizeUrlForMatching(url, 'normalize'),
    'https://example.com:8080/a?a=1&b=2#top'
  );
  assert.equal(
    h.normalizeUrlForMatching('chrome://settings', 'normalize'),
    'chrome://settings'
  );
});

test('findDuplicates exact 不误合并，removeParams 合并跟踪参数', () => {
  assert.equal(h.findDuplicates(tree, 'exact').length, 0);
  const groups = h.findDuplicates(tree, 'removeParams');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 2);
  assert.deepEqual(groups[0].items.map(i => i.id).sort(), ['101', '102']);
});

test('findDuplicates normalize 合并协议/www/参数顺序但区分端口与 hash', () => {
  const groups = h.findDuplicates(tree, 'normalize');
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.items.length), [2, 2]);
  const ids = groups.flatMap(g => g.items.map(i => i.id)).sort();
  assert.deepEqual(ids, ['101', '102', '111', '112']);
});

test('getMainDomain 处理多级后缀、IP、localhost 与非网页协议', () => {
  assert.equal(h.getMainDomain('https://www.example.com/x'), 'example.com');
  assert.equal(h.getMainDomain('https://a.b.co.uk/x'), 'b.co.uk'); // 复合后缀取末 3 段
  assert.equal(h.getMainDomain('https://user.github.io/repo'), 'user.github.io');
  assert.equal(h.getMainDomain('http://localhost:3000/'), 'localhost');
  assert.equal(h.getMainDomain('http://127.0.0.1:8080/'), '127.0.0.1');
  assert.equal(h.getMainDomain('chrome://settings'), 'other');
  assert.equal(h.getMainDomain('not a url'), 'other');
});

test('extractSiteHost 保留子域并去掉 www 与端口', () => {
  assert.equal(h.extractSiteHost('https://www.sub.example.com:8443/path'), 'sub.example.com');
  assert.ok(h.extractSiteHost('chrome://settings').length > 0);
});

test('buildBookmarkPathMap 一次遍历回填文件夹路径', () => {
  const map = h.buildBookmarkPathMap(tree);
  assert.equal(map.get('101'), 'root / Bookmarks bar / Dev');
  assert.equal(map.get('1'), 'root');
  assert.equal(map.get('0'), '');
});

test('categorizeByDomain 按数量降序分组', () => {
  const cats = h.categorizeByDomain(tree);
  assert.deepEqual(cats.map(c => c.domain), ['example.com', 'github.com', 'localhost']);
  assert.ok(cats.every(c => c.count === 2));
  assert.equal(cats.find(c => c.domain === 'github.com').items.length, 2);
});

test('generateBookmarkProfile 统计总数、深度、域名与月份', () => {
  const profile = h.generateBookmarkProfile(tree);
  assert.equal(profile.totalBookmarks, 6);
  assert.equal(profile.totalFolders, 5);
  assert.equal(profile.totalCount, 11);
  assert.equal(profile.maxDepth, 3);
  assert.equal(profile.avgDepth, 3);
  assert.equal(profile.recentBookmarks.length, 6);
  assert.equal(profile.recentBookmarks[0].id, '102');
  assert.ok(profile.monthlyGrowth.length > 0);
  assert.ok(profile.domainDistribution.length > 0);
});

test('buildClassificationStats 时间分桶总和等于书签总数', () => {
  const stats = h.buildClassificationStats(tree);
  assert.equal(stats.totalBookmarks, 6);
  assert.equal(stats.domain.totalBookmarks, 6);
  assert.equal(stats.site.totalBookmarks, 6);
  const sum = stats.time.buckets.reduce((acc, b) => acc + b.count, 0);
  assert.equal(sum, 6);
  assert.equal(stats.time.monthly.length, 12);
});

summary('bookmarkHelpers');
