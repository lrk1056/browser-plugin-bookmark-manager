import type { BookmarkNode, DomainCategory } from '../types';
import { getMainDomain } from './bookmarkHelpers';

/**
 * 从 URL 中提取主域名。
 * 统一委托给 bookmarkHelpers 的实现，避免两套规则产生不同的分组结果。
 */
export function extractMainDomain(url: string): string {
  return getMainDomain(url);
}

/**
 * 获取域名的显示名称
 */
export function getDomainDisplayName(domain: string): string {
  const displayNames: Record<string, string> = {
    'github.com': 'GitHub',
    'stackoverflow.com': 'Stack Overflow',
    'youtube.com': 'YouTube',
    'google.com': 'Google',
    'baidu.com': '百度',
    'bilibili.com': '哔哩哔哩',
    'zhihu.com': '知乎',
    'weibo.com': '微博',
    'taobao.com': '淘宝',
    'jd.com': '京东',
    'tmall.com': '天猫',
    'douban.com': '豆瓣',
    'juejin.cn': '掘金',
    'csdn.net': 'CSDN',
    'oschina.net': '开源中国',
    'jianshu.com': '简书',
    'segmentfault.com': 'SegmentFault',
    'gitee.com': 'Gitee',
    'gitlab.com': 'GitLab',
    'npmjs.com': 'NPM',
  };

  return displayNames[domain] || domain;
}

/**
 * 按域名对书签进行分组
 */
export function groupBookmarksByDomain(bookmarks: BookmarkNode[]): DomainCategory[] {
  const groups = new Map<string, DomainCategory>();

  const traverse = (node: BookmarkNode) => {
    if (node.url) {
      const domain = extractMainDomain(node.url);

      if (!groups.has(domain)) {
        groups.set(domain, {
          domain,
          count: 0,
          items: []
        });
      }

      const group = groups.get(domain)!;
      group.count++;
      group.items.push({
        id: node.id,
        title: node.title,
        url: node.url
      });
    }

    if (node.children) {
      node.children.forEach(traverse);
    }
  };

  bookmarks.forEach(traverse);

  return Array.from(groups.values()).sort((a, b) => b.count - a.count);
}
