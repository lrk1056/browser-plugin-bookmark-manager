import type {
  BookmarkNode, EmptyFolder, DuplicateGroup, DomainCategory, BookmarkProfile,
  DuplicateMatchMode, DistributionBucket, GroupedDistribution, ClassificationStats,
  TimeDistributionBucket
} from '../types';
import { getTranslator } from '../i18n';

/**
 * 遍历书签树
 */
export function traverseBookmarks(
  nodes: BookmarkNode[],
  callback: (node: BookmarkNode, depth: number) => void,
  depth = 0
): void {
  nodes.forEach((node) => {
    callback(node, depth);
    if (node.children) {
      traverseBookmarks(node.children, callback, depth + 1);
    }
  });
}

/**
 * 获取书签路径字符串
 */
export function getBookmarkPathString(node: BookmarkNode, rootNodes: BookmarkNode[]): string {
  const path: string[] = [node.title];
  let currentId = node.parentId;

  while (currentId) {
    let found = false;
    const findParent = (nodes: BookmarkNode[]) => {
      for (const n of nodes) {
        if (n.id === currentId) {
          path.unshift(n.title);
          currentId = n.parentId;
          found = true;
          return;
        }
        if (n.children) {
          findParent(n.children);
          if (found) return;
        }
      }
    };
    findParent(rootNodes);
    if (!found) break;
  }

  return path.join(' / ');
}

/**
 * 查找空文件夹
 */
export function findEmptyFolders(nodes: BookmarkNode[]): EmptyFolder[] {
  const emptyFolders: EmptyFolder[] = [];

  const traverse = (node: BookmarkNode, path: string[]) => {
    // 跳过根节点和其他特殊文件夹
    if (node.id === '0' || node.id === '1' || node.id === '2') {
      if (node.children) {
        node.children.forEach(child => traverse(child, [...path, node.title]));
      }
      return;
    }

    if (!node.url && node.children) {
      if (node.children.length === 0) {
        emptyFolders.push({
          id: node.id,
          title: node.title,
          path: [...path, node.title].join(' / '),
          parentId: node.parentId
        });
      } else {
        node.children.forEach(child => traverse(child, [...path, node.title]));
      }
    }
  };

  nodes.forEach(node => traverse(node, []));
  return emptyFolders;
}

/**
 * 常见的跨站跟踪参数。宽松匹配只忽略这些参数，
 * 不会丢弃 ?id=1 / ?id=2 这类决定内容的关键参数，也不会丢弃 #/page 路由。
 */
const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'gbraid', 'wbraid', 'dclid', 'msclkid', 'igshid',
  'mc_cid', 'mc_eid', 'yclid', 'ttclid', 'spm', 'scm', '_ga', '_gl', 'ref_src'
]);

export function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}

interface NormalizeOptions {
  ignoreProtocol: boolean;
  ignoreWww: boolean;
  stripTrailingSlash: boolean;
}

/**
 * 生成用于比较的 URL。仅对 http(s) 做宽松归一化；
 * chrome://、file://、javascript: 等协议返回 null，由调用方回退原始串，
 * 避免把用途完全不同的地址合并成一组。
 */
function buildComparableUrl(url: string, options: NormalizeOptions): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  // host 含端口。旧实现用 hostname 丢掉端口，会把 localhost:3000 与 :8080 误判为重复
  let host = parsed.host.toLowerCase();
  if (options.ignoreWww) host = host.replace(/^www\./, '');

  let pathname = parsed.pathname;
  if (options.stripTrailingSlash && pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  // 去掉跟踪参数并按字典序排序，使 ?a=1&b=2 与 ?b=2&a=1 能匹配
  const params: string[] = [];
  parsed.searchParams.forEach((value, key) => {
    if (isTrackingParam(key)) return;
    params.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  });
  params.sort();
  const search = params.length > 0 ? `?${params.join('&')}` : '';

  const protocol = options.ignoreProtocol ? 'https:' : parsed.protocol;
  // 保留 hash：SPA 路由、文档锚点不同通常意味着不同内容
  return `${protocol}//${host}${pathname}${search}${parsed.hash}`;
}

/**
 * 根据匹配模式规范化 URL
 * - exact        原始字符串（仅去首尾空格）
 * - removeParams 忽略跟踪参数、统一参数顺序；保留协议、端口、路径、hash
 * - normalize    在上一档基础上统一 http/https、去 www、去路径末尾斜杠
 */
export function normalizeUrlForMatching(url: string, mode: DuplicateMatchMode): string {
  const trimmed = url.trim();
  if (mode === 'exact') return trimmed;

  const comparable = buildComparableUrl(trimmed, {
    ignoreProtocol: mode === 'normalize',
    ignoreWww: mode === 'normalize',
    stripTrailingSlash: mode === 'normalize'
  });
  // 解析失败或不属于 http(s)：退化为精确匹配，宁可漏报也不误删
  return comparable ?? trimmed;
}

/**
 * 查找重复书签
 * @param nodes 书签节点列表
 * @param mode 匹配模式，默认为 'exact'
 */
export function findDuplicates(nodes: BookmarkNode[], mode: DuplicateMatchMode = 'exact'): DuplicateGroup[] {
  const groups = new Map<string, { originalUrl: string; nodes: BookmarkNode[] }>();

  const traverse = (node: BookmarkNode) => {
    if (node.url) {
      const key = normalizeUrlForMatching(node.url, mode);
      const existing = groups.get(key);
      if (existing) {
        existing.nodes.push(node);
      } else {
        groups.set(key, { originalUrl: node.url, nodes: [node] });
      }
    }
    if (node.children) {
      node.children.forEach(traverse);
    }
  };

  nodes.forEach(traverse);

  return Array.from(groups.entries())
    .filter(([, data]) => data.nodes.length > 1)
    .map(([key, data]) => ({
      key,
      url: data.originalUrl,
      title: data.nodes[0]?.title || `(${getTranslator()('bookmarks.untitled')})`,
      items: data.nodes.map(node => ({
        id: node.id,
        title: node.title,
        url: node.url || '',
        path: '', // 由 buildBookmarkPathMap 一次性回填
        parentId: node.parentId,
        dateAdded: node.dateAdded
      }))
    }))
    // 重复项最多的组优先展示，便于一次性清理收益最大的部分
    .sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key));
}

/** 常见的两段公共后缀（覆盖主流场景，非完整 Public Suffix List） */
const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'co.jp', 'co.kr',
  'co.nz', 'co.in', 'co.za', 'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
  'com.hk', 'com.tw', 'com.sg', 'com.br', 'com.mx', 'com.tr', 'com.ru',
  'com.pl', 'com.ua', 'github.io', 'gitlab.io', 'pages.dev', 'vercel.app', 'netlify.app'
]);

/**
 * 提取可注册主域名。旧实现会把 127.0.0.1 截成 "0.1"、把 user.github.io 合并到 github.io，
 * 这里显式处理 IP / localhost / 复合后缀 / 非网页协议 / 解析失败。
 */
export function getMainDomain(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'other';
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return 'other';
    if (host === 'localhost' || host.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      return host;
    }

    const parts = host.split('.');
    if (parts.length <= 2) return host;
    if (MULTI_PART_SUFFIXES.has(parts.slice(-2).join('.'))) {
      return parts.slice(-3).join('.');
    }
    return parts.slice(-2).join('.');
  } catch {
    return 'other';
  }
}

/** 提取完整站点（保留子域，去掉 www 与端口） */
export function extractSiteHost(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return getTranslator()('classification.otherProtocol');
    return parsed.hostname.toLowerCase().replace(/^www\./, '') || 'other';
  } catch {
    return getTranslator()('classification.unresolvable');
  }
}

/**
 * 一次遍历构建「节点 id -> 所在文件夹路径」映射。
 * 旧实现在 getDuplicates 中对每个重复项都做一次全树 DFS（最坏 O(N²)）。
 */
export function buildBookmarkPathMap(nodes: BookmarkNode[]): Map<string, string> {
  const paths = new Map<string, string>();
  const walk = (list: BookmarkNode[], parentPath: string[]) => {
    for (const node of list) {
      paths.set(node.id, parentPath.join(' / '));
      if (node.children) {
        const segment = node.title?.trim();
        walk(node.children, segment ? [...parentPath, segment] : parentPath);
      }
    }
  };
  walk(nodes, []);
  return paths;
}

/**
 * 按域名分类书签
 */
export function categorizeByDomain(nodes: BookmarkNode[]): DomainCategory[] {
  const domainMap = new Map<string, DomainCategory>();

  const traverse = (node: BookmarkNode) => {
    if (node.url) {
      const domain = getMainDomain(node.url);
      if (!domainMap.has(domain)) {
        domainMap.set(domain, { domain, count: 0, items: [] });
      }
      const category = domainMap.get(domain)!;
      category.count++;
      category.items.push({
        id: node.id,
        title: node.title,
        url: node.url,
        dateAdded: node.dateAdded,
        parentId: node.parentId
      });
    }
    if (node.children) {
      node.children.forEach(traverse);
    }
  };

  nodes.forEach(traverse);

  return Array.from(domainMap.values())
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
}

/**
 * 生成书签画像数据
 */
export function generateBookmarkProfile(nodes: BookmarkNode[]): BookmarkProfile {
  let totalBookmarks = 0;
  let totalFolders = 0;
  let maxDepth = 0;
  let totalDepth = 0;
  const domainCounts = new Map<string, number>();
  const recentBookmarks: { id: string; title: string; url: string; dateAdded: number }[] = [];
  const monthlyData = new Map<string, number>();

  const traverse = (node: BookmarkNode, depth: number) => {
    if (depth > maxDepth) maxDepth = depth;

    if (node.url) {
      totalBookmarks++;
      totalDepth += depth;

      // 记录最近的书签（最多10个）
      if (node.dateAdded) {
        recentBookmarks.push({
          id: node.id,
          title: node.title,
          url: node.url,
          dateAdded: node.dateAdded
        });
      }

      // 统计月份数据
      if (node.dateAdded) {
        const date = new Date(node.dateAdded);
        const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        monthlyData.set(monthKey, (monthlyData.get(monthKey) || 0) + 1);
      }

      // 统计域名
      try {
        const urlObj = new URL(node.url);
        const domain = urlObj.hostname;
        domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
      } catch {
        // 忽略无效URL
      }
    } else {
      totalFolders++;
    }

    if (node.children) {
      node.children.forEach(child => traverse(child, depth + 1));
    }
  };

  nodes.forEach(node => traverse(node, 0));

  // 排序并限制最近书签数量
  recentBookmarks.sort((a, b) => b.dateAdded - a.dateAdded);

  // 生成域名分布（取前8个）
  const sortedDomains = Array.from(domainCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, value]) => ({ name, value }));

  // 生成月度增长数据（最近12个月）
  const sortedMonths = Array.from(monthlyData.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([month, count]) => ({ month, count }));

  return {
    totalCount: totalBookmarks + totalFolders,
    folderCount: totalFolders,
    maxDepth,
    avgDepth: totalBookmarks > 0 ? Math.round(totalDepth / totalBookmarks) : 0,
    totalBookmarks,
    totalFolders,
    domainDistribution: sortedDomains,
    recentBookmarks: recentBookmarks.slice(0, 10),
    monthlyGrowth: sortedMonths
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface ClassificationStatsOptions {
  /** 每个维度展示的 TOP 数量，默认 8 */
  topN?: number;
  /** 最近添加的天数阈值，默认 30 */
  recentDays?: number;
  /** 较早添加的天数阈值，默认 90 */
  mediumDays?: number;
}

function summarizeDistribution(
  counts: Map<string, number>,
  totalBookmarks: number,
  topN: number
): GroupedDistribution {
  const all: DistributionBucket[] = Array.from(counts.entries())
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

  const top = all.slice(0, topN);
  const rest = all.slice(topN);
  const topBookmarks = top.reduce((sum, bucket) => sum + bucket.count, 0);

  return {
    totalGroups: all.length,
    totalBookmarks,
    all,
    top,
    restGroups: rest.length,
    restBookmarks: rest.reduce((sum, bucket) => sum + bucket.count, 0),
    singletonGroups: all.filter(bucket => bucket.count === 1).length,
    topShare: totalBookmarks > 0 ? Math.round((topBookmarks / totalBookmarks) * 100) : 0
  };
}

/**
 * 构建概览页的归类统计。纯只读计算，不产生任何写入操作。
 * 一次遍历同时算出主域、完整站点、添加时间三个维度，以及「主域 -> 站点」的下钻数据。
 */
export function buildClassificationStats(
  nodes: BookmarkNode[],
  options: ClassificationStatsOptions = {}
): ClassificationStats {
  const topN = options.topN ?? 8;
  const recentDays = options.recentDays ?? 30;
  const mediumDays = options.mediumDays ?? 90;

  const domainCounts = new Map<string, number>();
  const siteCounts = new Map<string, number>();
  const domainSites = new Map<string, Map<string, number>>();
  const monthlyCounts = new Map<string, number>();

  let totalBookmarks = 0;
  let unknown = 0;
  let recent = 0;
  let medium = 0;
  let older = 0;

  const walk = (list: BookmarkNode[]) => {
    for (const node of list) {
      if (node.url) {
        totalBookmarks++;
        const domain = getMainDomain(node.url);
        const site = extractSiteHost(node.url);

        domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
        siteCounts.set(site, (siteCounts.get(site) || 0) + 1);

        let sites = domainSites.get(domain);
        if (!sites) {
          sites = new Map<string, number>();
          domainSites.set(domain, sites);
        }
        sites.set(site, (sites.get(site) || 0) + 1);

        if (!node.dateAdded) {
          unknown++;
        } else {
          const ageDays = Math.max(0, Math.floor((Date.now() - node.dateAdded) / DAY_MS));
          if (ageDays <= recentDays) recent++;
          else if (ageDays <= mediumDays) medium++;
          else older++;

          const date = new Date(node.dateAdded);
          const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          monthlyCounts.set(monthKey, (monthlyCounts.get(monthKey) || 0) + 1);
        }
      } else if (node.children) {
        walk(node.children);
      }
    }
  };

  walk(nodes);

  const timeBuckets: TimeDistributionBucket[] = [
    { key: 'recent', count: recent },
    { key: 'medium', count: medium },
    { key: 'older', count: older },
    { key: 'unknown', count: unknown }
  ].map(bucket => ({
    ...bucket,
    share: totalBookmarks > 0 ? Math.round((bucket.count / totalBookmarks) * 100) : 0
  }));

  // 近 12 个月补齐空月份，保证趋势图连续
  const monthly: { month: string; count: number }[] = [];
  const now = new Date();
  for (let offset = 11; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    monthly.push({ month: monthKey, count: monthlyCounts.get(monthKey) || 0 });
  }

  const domainChildren: Record<string, DistributionBucket[]> = {};
  domainSites.forEach((sites, domain) => {
    if (sites.size <= 1) return;
    domainChildren[domain] = Array.from(sites.entries())
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  });

  return {
    totalBookmarks,
    domain: summarizeDistribution(domainCounts, totalBookmarks, topN),
    site: summarizeDistribution(siteCounts, totalBookmarks, topN),
    time: { buckets: timeBuckets, monthly, unknown },
    domainChildren
  };
}
