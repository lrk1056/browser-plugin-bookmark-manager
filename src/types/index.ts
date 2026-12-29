// 扩展的书签节点类型
export interface BookmarkNode {
  id: string;
  parentId?: string;
  title: string;
  url?: string;
  dateAdded?: number;
  dateGroupModified?: number;
  children?: BookmarkNode[];
  /** 在父文件夹中的位置，部分 API 会返回 */
  index?: number;
  // 扩展属性
  path?: string;
  parentTitle?: string;
}

// 书签统计数据
export interface BookmarkStats {
  totalBookmarks: number;
  totalFolders: number;
  emptyFolders: number;
  duplicateGroups: number;
  maxDepth: number;
}

// 重复书签分组
export interface DuplicateGroup {
  /** 归一化后的比较键：组内 URL 可能不同，用它作为稳定的 React key 与分组标识 */
  key: string;
  /** 组内首个书签的原始 URL，仅用于展示 */
  url: string;
  title: string;
  items: DuplicateItem[];
}

export interface DuplicateItem {
  id: string;
  title: string;
  url: string;
  /** 所在文件夹路径（不含书签自身标题） */
  path: string;
  parentId?: string;
  dateAdded?: number;
}

// 空文件夹信息
export interface EmptyFolder {
  id: string;
  title: string;
  path: string;
  parentId?: string;
}

// 域名分类
export interface DomainCategory {
  domain: string;
  count: number;
  items: DomainBookmarkItem[];
}

export interface DomainBookmarkItem {
  id: string;
  title: string;
  url: string;
  dateAdded?: number;
  parentId?: string;
}

// 书签画像数据
export interface BookmarkProfile {
  totalCount: number;
  folderCount: number;
  maxDepth: number;
  avgDepth: number;
  totalBookmarks: number;
  totalFolders: number;
  domainDistribution: { name: string; value: number }[];
  recentBookmarks: RecentBookmark[];
  monthlyGrowth: { month: string; count: number }[];
}

export interface RecentBookmark {
  id: string;
  title: string;
  url: string;
  dateAdded: number;
}

// 导航项
export type NavItem = 'overview' | 'duplicates' | 'empty' | 'analysis' | 'list' | 'merge' | 'privacy' | 'validator' | 'settings' | 'sync';

// 语言类型
export type Language = 'zh' | 'en' | 'zh-TW' | 'ja' | 'ko';

// 主题类型
export type Theme = 'light' | 'dark' | 'auto';

// 偏好设置
export interface PreferencesSettings {
  language: Language;
  logo: string;
  theme: Theme;
  audioEnabled: boolean;
  audioFile: string;
}

// 隐私书签相关类型
export interface PrivacySettings {
  privateFolderIds: string[];  // 隐私文件夹ID列表
  hasPassword: boolean;        // 是否设置了访问密码
  passwordHash?: string;       // 密码哈希（使用简单哈希存储）
}

export interface PrivacyAuthState {
  isAuthenticated: boolean;    // 是否已通过验证
  lastAuthTime: number;        // 最后验证时间（用于超时自动锁定）
}

// 书签节点扩展属性（运行时添加）
export interface BookmarkNodeWithPrivacy extends BookmarkNode {
  isPrivate?: boolean;  // 是否为隐私书签（运行时计算）
}

// 书签列表排序方式
export type BookmarkSortField = 'default' | 'title' | 'dateAdded' | 'url';
export type BookmarkSortOrder = 'asc' | 'desc';

// 重复检测匹配模式
export type DuplicateMatchMode = 'exact' | 'removeParams' | 'normalize';

// ===== 归类统计（只读，不涉及任何写入操作） =====

/** 归类统计的观察维度 */
export type ClassificationDimension = 'domain' | 'site';

/** 一个统计分组：主域名 / 完整站点 / 时间段 */
export interface DistributionBucket {
  key: string;
  count: number;
}

/** 分组分布统计结果 */
export interface GroupedDistribution {
  /** 分组总数 */
  totalGroups: number;
  /** 参与统计的书签总数 */
  totalBookmarks: number;
  /** 全部分组，按书签数降序 */
  all: DistributionBucket[];
  /** 展示用的 TOP N 分组 */
  top: DistributionBucket[];
  /** TOP 之外的分组数与书签数 */
  restGroups: number;
  restBookmarks: number;
  /** 仅含 1 条书签的分组数（长尾指标） */
  singletonGroups: number;
  /** TOP 分组书签数占总数的百分比（0-100） */
  topShare: number;
}

/** 时间段分组，附带占比 */
export interface TimeDistributionBucket extends DistributionBucket {
  share: number;
}

/** 概览页归类统计的完整结果 */
export interface ClassificationStats {
  totalBookmarks: number;
  domain: GroupedDistribution;
  site: GroupedDistribution;
  time: {
    buckets: TimeDistributionBucket[];
    /** 最近 12 个月的月度新增（已补齐空月份） */
    monthly: { month: string; count: number }[];
    unknown: number;
  };
  /** 主域 -> 站点分布，仅用于只读下钻（只保留有多个站点的主域） */
  domainChildren: Record<string, DistributionBucket[]>;
}

// 链接检测结果状态
export type LinkStatus = 'ok' | 'redirect' | 'client_error' | 'server_error' | 'network_error' | 'timeout' | 'skipped' | 'checking';

// 链接检测结果
export interface LinkCheckResult {
  id: string;
  title: string;
  url: string;
  path: string;
  status: LinkStatus;
  statusCode?: number;
  statusText?: string;
  redirectUrl?: string;
  responseTime?: number;
  errorMessage?: string;
  checkedAt: number;
  isCached?: boolean;
}

// 检测进度
export interface CheckProgress {
  total: number;
  processed: number;
  success: number;
  failed: number;
  skipped: number;
  isChecking: boolean;
  isPaused: boolean;
  startTime: number;
  elapsedTime: number;
  currentBatch: number;
  totalBatches: number;
}

// 缓存项
export interface CachedCheckResult {
  result: LinkCheckResult;
  cachedAt: number;
  expiresAt: number;
}

// 检测配置
export interface CheckerConfig {
  batchSize: number;
  batchDelay: number;
  timeout: number;
  cacheDuration: number;
  useCache: boolean;
}

// 链接验证器专用类型（与失效检测完全隔离）
export type LinkValidatorStatus = 'ok' | 'redirect' | 'client_error' | 'server_error' | 'network_error' | 'timeout' | 'skipped' | 'checking' | 'pending';

/** 结果来自缓存时附带的溯源信息 */
export interface LinkValidationCacheInfo {
  validatedAt: number;
  expiresAt: number;
  ttl: number;
  /** 负缓存（失败/超时结论），仅用于短时抑制重复请求 */
  isNegative: boolean;
}

export interface LinkValidatorResult {
  id: string;
  title: string;
  url: string;
  path: string;
  status: LinkValidatorStatus;
  statusCode?: number;
  statusText?: string;
  redirectUrl?: string;
  responseTime?: number;
  errorMessage?: string;
  checkedAt: number;
  isCached?: boolean;
  cache?: LinkValidationCacheInfo;
}
