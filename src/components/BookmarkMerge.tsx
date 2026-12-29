import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import type { ChangeEvent, DragEvent, ReactNode } from 'react';
import {
  Upload,
  Download,
  FileJson,
  FileText,
  Globe,
  CheckCircle,
  AlertCircle,
  Loader2,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Link,
  File,
  Folder,
  Copy,
  Search,
  X,
  Shield,
  AlertTriangle,
  RotateCcw,
  FolderPlus,
  FolderOpen,
  Info,
  Ban,
  Layers,
  Check,
  RefreshCw,
  GitMerge
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { BookmarkNode } from '../types';
import {
  BOOKMARK_PATH_SEPARATOR,
  getBookmarkRootPath,
  detectBookmarkFormat,
  parseBookmarkFile
} from '../utils/bookmarkFileParser';
import type {
  BookmarkFileFormat,
  BookmarkParseResult,
  ParsedBookmark
} from '../utils/bookmarkFileParser';
import {
  buildExport,
  countFolders,
  flattenBookmarksWithPath
} from '../utils/bookmarkExporter';
import type { ExportFormat } from '../utils/bookmarkExporter';
import { useI18n } from '../hooks/useI18n';
import { getTranslator } from '../i18n';

interface BookmarkMergeProps {
  bookmarks: BookmarkNode[];
  onRefresh: () => Promise<void>;
  /** 导出「包含隐私书签」时可用的完整书签数据（含隐私） */
  privateBookmarks?: BookmarkNode[];
}

type PageMode = 'import' | 'export';

type ImportStage = 'idle' | 'reading' | 'detecting' | 'parsing' | 'done' | 'error';
type ListTab = 'new' | 'existing' | 'fileDuplicate';
type ProtocolFilter = 'all' | 'https' | 'http' | 'other';

interface Notice {
  type: 'success' | 'error';
  text: string;
}

interface MergeProgressState {
  current: number;
  total: number;
  added: number;
  skipped: number;
  failed: number;
  phase: string;
}

interface MergeResultState {
  added: number;
  skipped: number;
  failed: number;
  total: number;
  cancelled: boolean;
  fileName: string;
}

interface Analysis {
  total: number;
  newBookmarks: ParsedBookmark[];
  existingBookmarks: ParsedBookmark[];
  fileDuplicateBookmarks: ParsedBookmark[];
  folderCount: number;
  parsedFolderCount: number;
  maxDepth: number;
  totalDomains: number;
  topFolders: Array<[string, number]>;
  topDomains: Array<[string, number]>;
  duplicateTitles: Array<[string, number]>;
  httpsCount: number;
  httpCount: number;
  otherCount: number;
}

const PAGE_SIZE = 100;
const MAX_FILE_SIZE = 30 * 1024 * 1024;

interface DirNode {
  path: string;
  name: string;
  children: DirNode[];
  ownCount: number;
  total: number;
  ids: string[];
}

type SelectState = 'none' | 'some' | 'all';

/** 把扁平的 path 字符串还原为目录树，用于按目录聚合展示 */
function buildDirTree(items: ParsedBookmark[]): DirNode[] {
  const roots: DirNode[] = [];
  const index = new Map<string, DirNode>();

  for (const bm of items) {
    const parts = bm.path && bm.path !== getBookmarkRootPath()
      ? bm.path.split(BOOKMARK_PATH_SEPARATOR)
      : [getBookmarkRootPath()];
    let siblings = roots;
    let parentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const path = parentPath ? `${parentPath}${BOOKMARK_PATH_SEPARATOR}${parts[i]}` : parts[i];
      let node = index.get(path);
      if (!node) {
        node = { path, name: parts[i], children: [], ownCount: 0, total: 0, ids: [] };
        index.set(path, node);
        siblings.push(node);
      }
      node.total++;
      node.ids.push(bm.id);
      if (i === parts.length - 1) node.ownCount++;
      siblings = node.children;
      parentPath = path;
    }
  }

  const sortNodes = (nodes: DirNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    nodes.forEach(node => sortNodes(node.children));
  };
  sortNodes(roots);
  return roots;
}

function collectDirPaths(nodes: DirNode[]): string[] {
  const paths: string[] = [];
  const walk = (list: DirNode[]) => {
    for (const node of list) {
      paths.push(node.path);
      walk(node.children);
    }
  };
  walk(nodes);
  return paths;
}

/** 搜索命中片段高亮 */
function Highlight({ text, term }: { text: string; term: string }) {
  const needle = term.trim().toLowerCase();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let hit = lower.indexOf(needle, cursor);
  while (hit >= 0) {
    if (hit > cursor) parts.push(text.slice(cursor, hit));
    parts.push(<mark key={hit} className="bg-yellow-200 text-gray-900 rounded px-0.5">{text.slice(hit, hit + needle.length)}</mark>);
    cursor = hit + needle.length;
    hit = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

/** 支持「部分选中」的三态复选框 */
function TriCheckbox({ state, onChange, label }: {
  state: SelectState;
  onChange: () => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'all'}
      onChange={onChange}
      aria-label={label}
      className="w-3.5 h-3.5 flex-shrink-0 rounded border-gray-300 text-green-600 cursor-pointer"
    />
  );
}

/** 三类内容的视觉与语义配置（文案经由 i18n 键在渲染处翻译） */
const TAB_META: Record<ListTab, {
  labelKey: string;
  icon: LucideIcon;
  hintKey: string;
  scopeHintKey: string;
  active: string;
  iconColor: string;
  countColor: string;
  banner: string;
  groupHead: string;
}> = {
  new: {
    labelKey: 'merge.tab.new.label',
    icon: CheckCircle,
    hintKey: 'merge.tab.new.hint',
    scopeHintKey: 'merge.tab.new.scopeHint',
    active: 'border-green-400 bg-green-50',
    iconColor: 'text-green-600',
    countColor: 'text-green-700',
    banner: 'bg-green-50 border-green-200 text-green-800',
    groupHead: 'bg-green-50/90 text-green-900'
  },
  existing: {
    labelKey: 'merge.tab.existing.label',
    icon: Layers,
    hintKey: 'merge.tab.existing.hint',
    scopeHintKey: 'merge.tab.existing.scopeHint',
    active: 'border-orange-400 bg-orange-50',
    iconColor: 'text-orange-600',
    countColor: 'text-orange-700',
    banner: 'bg-orange-50 border-orange-200 text-orange-800',
    groupHead: 'bg-orange-50/90 text-orange-900'
  },
  fileDuplicate: {
    labelKey: 'merge.tab.fileDuplicate.label',
    icon: Copy,
    hintKey: 'merge.tab.fileDuplicate.hint',
    scopeHintKey: 'merge.tab.fileDuplicate.scopeHint',
    active: 'border-purple-400 bg-purple-50',
    iconColor: 'text-purple-600',
    countColor: 'text-purple-700',
    banner: 'bg-purple-50 border-purple-200 text-purple-800',
    groupHead: 'bg-purple-50/90 text-purple-900'
  }
};

/** 收集本地书签的全部 URL，用于判重 */
function collectUrls(nodes: BookmarkNode[]): Set<string> {
  const urls = new Set<string>();
  const traverse = (nodeList: BookmarkNode[]) => {
    for (const node of nodeList) {
      if (node.url) urls.add(node.url);
      if (node.children) traverse(node.children);
    }
  };
  traverse(nodes);
  return urls;
}

interface FolderOption {
  id: string;
  title: string;
  /** 层级，0 表示「书签栏 / 其他书签 / 移动设备书签」这一层 */
  depth: number;
  /** 完整路径，用于回显与搜索 */
  path: string;
  /** 该文件夹下已有书签数（含子文件夹） */
  count: number;
}

function countBookmarksIn(nodes: BookmarkNode[] | undefined): number {
  let total = 0;
  for (const node of nodes ?? []) {
    if (node.url) total++;
    else total += countBookmarksIn(node.children);
  }
  return total;
}

/** 收集可选的目标文件夹 */
function collectFolders(nodes: BookmarkNode[], parentPath: string[] = [], untitledLabel = getTranslator()('import.unnamedFolder')): FolderOption[] {
  const folders: FolderOption[] = [];
  const traverse = (nodeList: BookmarkNode[], path: string[]) => {
    for (const node of nodeList) {
      if (node.url) continue;
      const title = node.title || untitledLabel;
      const nextPath = [...path, title];
      folders.push({
        id: node.id,
        title,
        depth: path.length,
        path: nextPath.join(BOOKMARK_PATH_SEPARATOR),
        count: countBookmarksIn(node.children)
      });
      if (node.children) traverse(node.children, nextPath);
    }
  };
  traverse(nodes, parentPath);
  return folders;
}

/** 让 React 有机会把进度状态绘制出来（后台标签页中 rAF 会被暂停，因此使用定时器） */
function yieldToUi(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

function basename(name: string): string {
  return name.replace(/\.(json|html?)$/i, '');
}

function StepHeader({ index, title, description, badge }: {
  index: number;
  title: string;
  description: string;
  badge?: string;
}) {
  return (
    <div className="flex items-start gap-3 mb-5">
      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 text-white flex items-center justify-center text-sm font-bold flex-shrink-0">
        {index}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-semibold text-gray-900">{title}</h3>
          {badge && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{badge}</span>
          )}
        </div>
        <p className="text-xs text-gray-500 mt-0.5">{description}</p>
      </div>
    </div>
  );
}

function StatCard({ label, value, tone = 'gray', hint }: {
  label: string;
  value: number | string;
  tone?: 'blue' | 'green' | 'orange' | 'purple' | 'gray' | 'red';
  hint?: string;
}) {
  const tones: Record<string, { bg: string; value: string; label: string }> = {
    blue: { bg: 'bg-blue-50 border-blue-100', value: 'text-blue-600', label: 'text-blue-700' },
    green: { bg: 'bg-green-50 border-green-100', value: 'text-green-600', label: 'text-green-700' },
    orange: { bg: 'bg-orange-50 border-orange-100', value: 'text-orange-600', label: 'text-orange-700' },
    purple: { bg: 'bg-purple-50 border-purple-100', value: 'text-purple-600', label: 'text-purple-700' },
    gray: { bg: 'bg-gray-50 border-gray-200', value: 'text-gray-700', label: 'text-gray-600' },
    red: { bg: 'bg-red-50 border-red-100', value: 'text-red-600', label: 'text-red-700' }
  };
  const t = tones[tone];
  return (
    <div className={`rounded-xl border p-3 ${t.bg}`}>
      <div className={`text-2xl font-bold tabular-nums ${t.value}`}>{value}</div>
      <div className={`text-xs mt-0.5 ${t.label}`}>{label}</div>
      {hint && <div className="text-[11px] text-gray-400 mt-0.5">{hint}</div>}
    </div>
  );
}

function BookmarkRow({ bookmark, selected, onToggle, action, showPath = true, highlightTerm = '' }: {
  bookmark: ParsedBookmark;
  selected?: boolean;
  onToggle?: () => void;
  action?: ReactNode;
  showPath?: boolean;
  highlightTerm?: string;
}) {
  const { t } = useI18n();
  const isHttps = bookmark.url.startsWith('https://');
  return (
    <div className={`flex items-start gap-3 px-3 py-2.5 border-b border-gray-100 last:border-b-0 hover:bg-gray-50 ${selected ? 'bg-green-50/70' : ''}`}>
      {onToggle && (
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          className="w-4 h-4 mt-1 flex-shrink-0 rounded text-green-600 cursor-pointer"
          aria-label={t('merge.row.select', { title: bookmark.title })}
        />
      )}
      <Link className={`w-4 h-4 mt-1 flex-shrink-0 ${isHttps ? 'text-green-500' : 'text-gray-400'}`} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-gray-900 truncate" title={bookmark.title}>
          <Highlight text={bookmark.title} term={highlightTerm} />
        </div>
        <div className="text-xs text-gray-500 truncate flex items-center gap-1" title={bookmark.url}>
          {isHttps ? <Shield className="w-3 h-3 text-green-500 flex-shrink-0" /> : <AlertTriangle className="w-3 h-3 text-yellow-500 flex-shrink-0" />}
          <span className="truncate"><Highlight text={bookmark.url} term={highlightTerm} /></span>
        </div>
        {showPath && bookmark.path && bookmark.path !== getBookmarkRootPath() && (
          <div className="text-[11px] text-gray-400 mt-1 truncate flex items-center gap-1" title={bookmark.path}>
            <FolderOpen className="w-3 h-3 flex-shrink-0" /> {bookmark.path}
          </div>
        )}
      </div>
      {action}
      <a
        href={bookmark.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-gray-300 hover:text-blue-500 flex-shrink-0 mt-0.5"
        title={t('merge.row.openInNewTab')}
      >
        <ExternalLink className="w-4 h-4" />
      </a>
    </div>
  );
}

/** 目标文件夹选择器：树形层级 + 搜索 + 明确的选中态 */
function FolderPicker({ folders, value, onChange, disabled }: {
  folders: FolderOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = folders.find(folder => folder.id === value) ?? folders[0];

  const togglePanel = () => {
    if (!open) {
      // 下方空间不足时向上展开，避免面板被滚动容器裁切
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) setDropUp(window.innerHeight - rect.bottom < 320 && rect.top > 340);
    }
    setOpen(prev => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const term = query.trim().toLowerCase();
  const filtered = term
    ? folders.filter(folder =>
        folder.title.toLowerCase().includes(term) || folder.path.toLowerCase().includes(term))
    : folders;

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => !disabled && togglePanel()}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('merge.folder.pickerAria')}
        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left border rounded-lg bg-white transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed ${
          open ? 'border-blue-500 ring-2 ring-blue-100' : 'border-gray-300 hover:border-gray-400'
        }`}
      >
        <span className="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center flex-shrink-0">
          <FolderOpen className="w-4 h-4 text-purple-500" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-gray-900 truncate">
            {current?.title ?? t('merge.folder.otherBookmarks')}
          </span>
          <span className="block text-[11px] text-gray-400 truncate mt-0.5">
            {!current ? t('merge.folder.defaultLocation') : current.path === current.title ? t('merge.folder.rootFolder') : current.path}
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className={`absolute z-30 w-full rounded-xl border border-gray-200 bg-white shadow-lg overflow-hidden ${dropUp ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
          <div className="p-2 border-b border-gray-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={t('merge.folder.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
          </div>
          <div role="listbox" aria-label={t('merge.folder.listAria')} className="max-h-56 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-gray-400">{t('merge.folder.noMatch')}</div>
            ) : filtered.map(folder => {
              const selected = folder.id === value;
              return (
                <button
                  key={folder.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => { onChange(folder.id); setOpen(false); setQuery(''); }}
                  style={{ paddingLeft: 12 + folder.depth * 14 }}
                  className={`w-full flex items-center gap-2 pr-3 py-1.5 text-left transition-colors ${
                    selected ? 'bg-blue-50' : 'hover:bg-gray-50'
                  }`}
                >
                  {selected
                    ? <Check className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                    : <span className="w-3.5 flex-shrink-0" />}
                  {folder.depth === 0
                    ? <FolderOpen className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                    : <Folder className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className={`block text-xs truncate ${selected ? 'text-blue-700 font-medium' : 'text-gray-700'}`}>
                      {folder.title}
                    </span>
                    {term && (
                      <span className="block text-[10px] text-gray-400 truncate mt-0.5">{folder.path}</span>
                    )}
                  </span>
                  <span className="text-[10px] tabular-nums text-gray-400 flex-shrink-0">{folder.count}</span>
                </button>
              );
            })}
          </div>
          <div className="px-3 py-2 border-t border-gray-100 text-[10px] text-gray-400">
            {t('merge.folder.countHint')}
          </div>
        </div>
      )}
    </div>
  );
}

export function BookmarkMerge({ bookmarks, onRefresh, privateBookmarks }: BookmarkMergeProps) {
  const { t } = useI18n();
  // 页面模式：导入（合并流程） / 导出
  const [pageMode, setPageMode] = useState<PageMode>('import');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('json');
  const [includePrivate, setIncludePrivate] = useState(false);

  const [importFile, setImportFile] = useState<File | null>(null);
  const [importData, setImportData] = useState('');
  const [importFormat, setImportFormat] = useState<BookmarkFileFormat>('html');
  const [detectedFormat, setDetectedFormat] = useState<BookmarkFileFormat | null>(null);
  const [parseReport, setParseReport] = useState<BookmarkParseResult | null>(null);
  const [importStage, setImportStage] = useState<ImportStage>('idle');
  const [readPercent, setReadPercent] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [message, setMessage] = useState<Notice | null>(null);

  const [activeTab, setActiveTab] = useState<ListTab>('new');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterProtocol, setFilterProtocol] = useState<ProtocolFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showDistribution, setShowDistribution] = useState(false);
  // 目录树 / 分组视图状态
  const [expandedDirOverride, setExpandedDirOverride] = useState<Set<string> | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [activePath, setActivePath] = useState<string | null>(null);
  const [onlySelected, setOnlySelected] = useState(false);
  const [duplicateTraceUrl, setDuplicateTraceUrl] = useState<string | null>(null);
  const [showAllTraces, setShowAllTraces] = useState(false);

  const [createNewFolder, setCreateNewFolder] = useState(true);
  const [newFolderName, setNewFolderName] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [isMerging, setIsMerging] = useState(false);
  const [mergeProgress, setMergeProgress] = useState<MergeProgressState | null>(null);
  const [mergeResult, setMergeResult] = useState<MergeResultState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelMergeRef = useRef(false);
  const fileRequestRef = useRef(0);
  const listScrollRef = useRef<HTMLDivElement>(null);

  const existingUrls = useMemo(() => collectUrls(bookmarks), [bookmarks]);
  const folders = useMemo(() => collectFolders(bookmarks, [], t('merge.folder.untitled')), [bookmarks, t]);
  const defaultTargetFolderId = useMemo(
    () => folders.find(f => f.id === '2')?.id ?? folders[0]?.id ?? '2',
    [folders]
  );
  const effectiveFolderId = selectedFolderId || defaultTargetFolderId;
  const currentFolder = useMemo(
    () => folders.find(folder => folder.id === effectiveFolderId) ?? folders[0],
    [folders, effectiveFolderId]
  );

  /** 分类统计：新增 / 本地已有 / 文件内重复，三者之和恒等于解析总数 */
  const analysis = useMemo<Analysis | null>(() => {
    if (!parseReport) return null;
    const all = parseReport.bookmarks;
    const newBookmarks: ParsedBookmark[] = [];
    const existingBookmarks: ParsedBookmark[] = [];
    const fileDuplicateBookmarks: ParsedBookmark[] = [];
    const folderCount: Record<string, number> = {};
    const domainCount: Record<string, number> = {};
    const titleCount: Record<string, number> = {};
    let httpsCount = 0;
    let httpCount = 0;
    let otherCount = 0;

    for (const bm of all) {
      const path = bm.path || getBookmarkRootPath();
      folderCount[path] = (folderCount[path] || 0) + 1;
      try {
        const domain = new URL(bm.url).hostname.replace(/^www\./, '');
        domainCount[domain] = (domainCount[domain] || 0) + 1;
      } catch {
        // URL 已在解析阶段校验，这里只是兜底
      }
      titleCount[bm.title] = (titleCount[bm.title] || 0) + 1;

      if (bm.url.startsWith('https://')) httpsCount++;
      else if (bm.url.startsWith('http://')) httpCount++;
      else otherCount++;

      if (bm.duplicateInFile) fileDuplicateBookmarks.push(bm);
      else if (existingUrls.has(bm.url)) existingBookmarks.push(bm);
      else newBookmarks.push(bm);
    }

    const sortByCount = (entries: Array<[string, number]>) => entries.sort((a, b) => b[1] - a[1]);
    return {
      total: all.length,
      newBookmarks,
      existingBookmarks,
      fileDuplicateBookmarks,
      folderCount: Object.keys(folderCount).length,
      parsedFolderCount: parseReport.stats.folderCount,
      maxDepth: parseReport.stats.maxDepth,
      totalDomains: Object.keys(domainCount).length,
      topFolders: sortByCount(Object.entries(folderCount)).slice(0, 8),
      topDomains: sortByCount(Object.entries(domainCount)).slice(0, 8),
      duplicateTitles: sortByCount(Object.entries(titleCount).filter(([, count]) => count > 1)).slice(0, 5),
      httpsCount,
      httpCount,
      otherCount
    };
  }, [parseReport, existingUrls]);

  const listByTab = useMemo(() => {
    if (!analysis) return [];
    if (activeTab === 'new') return analysis.newBookmarks;
    if (activeTab === 'existing') return analysis.existingBookmarks;
    return analysis.fileDuplicateBookmarks;
  }, [analysis, activeTab]);

  /** 第一层筛选：搜索 + 协议。目录树的计数以此为准，切换目录时保持稳定 */
  const filteredBaseList = useMemo(() => {
    let list = listByTab;
    if (filterProtocol === 'https') list = list.filter(bm => bm.url.startsWith('https://'));
    else if (filterProtocol === 'http') list = list.filter(bm => bm.url.startsWith('http://'));
    else if (filterProtocol === 'other') {
      list = list.filter(bm => !bm.url.startsWith('https://') && !bm.url.startsWith('http://'));
    }
    const term = searchTerm.trim().toLowerCase();
    if (term) {
      list = list.filter(bm =>
        bm.title.toLowerCase().includes(term) ||
        bm.url.toLowerCase().includes(term) ||
        bm.path.toLowerCase().includes(term)
      );
    }
    return list;
  }, [listByTab, filterProtocol, searchTerm]);

  /** 第二层筛选：目录（含子目录）+ 仅看已选 */
  const pathFilteredList = useMemo(() => {
    let list = filteredBaseList;
    if (activePath) {
      const prefix = `${activePath}${BOOKMARK_PATH_SEPARATOR}`;
      list = list.filter(bm => bm.path === activePath || bm.path.startsWith(prefix));
    }
    if (onlySelected) list = list.filter(bm => selectedIds.has(bm.id));
    return list;
  }, [filteredBaseList, activePath, onlySelected, selectedIds]);

  const dirTree = useMemo(() => buildDirTree(filteredBaseList), [filteredBaseList]);
  const allDirPaths = useMemo(() => collectDirPaths(dirTree), [dirTree]);
  const defaultExpandedDirs = useMemo(() => new Set(dirTree.map(node => node.path)), [dirTree]);
  // 搜索时强制展开整棵树，便于直接看到命中的目录
  const expandedDirs = useMemo(
    () => searchTerm.trim() ? new Set(allDirPaths) : (expandedDirOverride ?? defaultExpandedDirs),
    [searchTerm, allDirPaths, expandedDirOverride, defaultExpandedDirs]
  );
  const visibleDirs = useMemo(() => {
    const out: Array<{ node: DirNode; depth: number }> = [];
    const walk = (nodes: DirNode[], depth: number) => {
      for (const node of nodes) {
        out.push({ node, depth });
        if (expandedDirs.has(node.path)) walk(node.children, depth + 1);
      }
    };
    walk(dirTree, 0);
    return out;
  }, [dirTree, expandedDirs]);

  /** 按完整路径把书签聚合成组 */
  const groups = useMemo(() => {
    const map = new Map<string, ParsedBookmark[]>();
    for (const bm of pathFilteredList) {
      const items = map.get(bm.path);
      if (items) items.push(bm);
      else map.set(bm.path, [bm]);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'))
      .map(([path, items]) => ({ path, items }));
  }, [pathFilteredList]);

  /** 增量渲染：按分组顺序分配显示预算，折叠的分组不占用预算 */
  const renderedGroups = useMemo(() => {
    let budget = visibleCount;
    const out: Array<{ path: string; items: ParsedBookmark[]; shown: ParsedBookmark[]; collapsed: boolean }> = [];
    for (const group of groups) {
      if (budget <= 0) break;
      const collapsed = !searchTerm.trim() && collapsedGroups.has(group.path);
      const shown = collapsed ? [] : group.items.slice(0, budget);
      budget -= shown.length;
      out.push({ ...group, shown, collapsed });
    }
    return out;
  }, [groups, visibleCount, collapsedGroups, searchTerm]);

  const displayedCount = renderedGroups.reduce((sum, group) => sum + group.shown.length, 0);
  const allGroupPaths = useMemo(() => new Set(groups.map(group => group.path)), [groups]);
  const matchedDirCount = useMemo(
    () => new Set(filteredBaseList.map(bm => bm.path)).size,
    [filteredBaseList]
  );
  /** 按 URL 建立重复组索引，供「查看重复组」成对展示 */
  const duplicateGroupsByUrl = useMemo(() => {
    const map = new Map<string, ParsedBookmark[]>();
    if (!parseReport) return map;
    for (const bm of parseReport.bookmarks) {
      const items = map.get(bm.url);
      if (items) items.push(bm);
      else map.set(bm.url, [bm]);
    }
    return map;
  }, [parseReport]);

  const selectState = (ids: string[]): SelectState => {
    if (ids.length === 0) return 'none';
    let hits = 0;
    for (const id of ids) if (selectedIds.has(id)) hits++;
    return hits === 0 ? 'none' : hits === ids.length ? 'all' : 'some';
  };

  const allInScopeSelected = pathFilteredList.length > 0
    && pathFilteredList.every(bm => selectedIds.has(bm.id));

  const selectedCount = useMemo(
    () => analysis ? analysis.newBookmarks.filter(bm => selectedIds.has(bm.id)).length : 0,
    [analysis, selectedIds]
  );

  const bookmarksToMergeCount = analysis
    ? (selectedCount > 0 ? selectedCount : analysis.newBookmarks.length)
    : 0;

  const clearPreviewState = useCallback(() => {
    setParseReport(null);
    setMergeResult(null);
    setSelectedIds(new Set());
    setVisibleCount(PAGE_SIZE);
    setSearchTerm('');
    setFilterProtocol('all');
    setActiveTab('new');
    setShowDistribution(false);
    setExpandedDirOverride(null);
    setCollapsedGroups(new Set());
    setActivePath(null);
    setOnlySelected(false);
    setDuplicateTraceUrl(null);
    setShowAllTraces(false);
  }, []);

  const processFile = useCallback((file: File) => {
    const requestId = ++fileRequestRef.current;
    setImportFile(file);
    setNewFolderName(t('merge.file.defaultFolderName', { name: basename(file.name) }));
    setMessage(null);
    clearPreviewState();
    setImportStage('reading');
    setReadPercent(0);
    setDetectedFormat(null);

    if (file.size > MAX_FILE_SIZE) {
      setMessage({ type: 'error', text: t('merge.file.tooLarge', { size: MAX_FILE_SIZE / 1024 / 1024 }) });
      setImportStage('error');
      return;
    }

    const reader = new FileReader();
    reader.onprogress = event => {
      if (requestId !== fileRequestRef.current) return;
      if (event.lengthComputable && event.total > 0) {
        setReadPercent(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    reader.onerror = () => {
      if (requestId !== fileRequestRef.current) return;
      setImportStage('error');
      setMessage({ type: 'error', text: t('merge.file.readFailed') });
    };
    reader.onload = async event => {
      if (requestId !== fileRequestRef.current) return;
      const data = String(event.target?.result ?? '');
      setImportData(data);
      setReadPercent(100);

      if (!data.trim()) {
        setImportStage('error');
        setMessage({ type: 'error', text: t('merge.file.empty') });
        return;
      }

      setImportStage('detecting');
      await yieldToUi();
      if (requestId !== fileRequestRef.current) return;
      const format = detectBookmarkFormat(data, file.name);
      setDetectedFormat(format);
      setImportFormat(format);

      setImportStage('parsing');
      await yieldToUi();
      if (requestId !== fileRequestRef.current) return;
      try {
        const report = parseBookmarkFile(data, format);
        setParseReport(report);
        setImportStage('done');
        if (report.bookmarks.length === 0) {
          setMessage({
            type: 'error',
            text: t('merge.file.noBookmarks')
          });
        } else {
          setMessage({
            type: 'success',
            text: t('merge.file.parseDone', { name: file.name, bookmarks: report.stats.parsedCount, folders: report.stats.folderCount, depth: report.stats.maxDepth })
          });
        }
      } catch (error) {
        setImportStage('error');
        setMessage({
          type: 'error',
          text: t('merge.file.parseFailed', { message: error instanceof Error ? error.message : t('merge.file.unrecognized') })
        });
      }
    };
    reader.readAsText(file);
  }, [clearPreviewState, t]);

  const handleFileSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) processFile(file);
  }, [processFile]);

  const reparseWith = (format: BookmarkFileFormat) => {
    if (!importData) return;
    setImportFormat(format);
    try {
      const report = parseBookmarkFile(importData, format);
      clearPreviewState();
      setParseReport(report);
      setImportStage('done');
      setMessage({
        type: report.bookmarks.length > 0 ? 'success' : 'error',
        text: report.bookmarks.length > 0
          ? t('merge.file.reparsed', { format: format === 'json' ? 'JSON' : 'HTML', count: report.stats.parsedCount })
          : t('merge.file.reparsedEmpty')
      });
    } catch (error) {
      setImportStage('error');
      setMessage({
        type: 'error',
        text: t('merge.file.reparseFailed', { message: error instanceof Error ? error.message : t('merge.file.invalidData') })
      });
    }
  };

  const handleReset = () => {
    fileRequestRef.current++;
    if (fileInputRef.current) fileInputRef.current.value = '';
    setImportFile(null);
    setImportData('');
    setDetectedFormat(null);
    setImportStage('idle');
    setReadPercent(0);
    setMessage(null);
    setNewFolderName('');
    setSelectedFolderId('');
    setIsMerging(false);
    setMergeProgress(null);
    cancelMergeRef.current = false;
    clearPreviewState();
  };

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const allSelected = pathFilteredList.length > 0 && pathFilteredList.every(bm => selectedIds.has(bm.id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      for (const bm of pathFilteredList) {
        if (allSelected) next.delete(bm.id);
        else next.add(bm.id);
      }
      return next;
    });
  };

  /** 按目录 / 分组批量勾选（含子目录） */
  const toggleIds = (ids: string[]) => {
    if (activeTab !== 'new' || ids.length === 0) return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = ids.every(id => next.has(id));
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const invertScope = () => {
    if (activeTab !== 'new') return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      for (const bm of pathFilteredList) {
        if (next.has(bm.id)) next.delete(bm.id);
        else next.add(bm.id);
      }
      return next;
    });
  };

  const toggleDir = (path: string) => {
    setExpandedDirOverride(prev => {
      const next = new Set(prev ?? defaultExpandedDirs);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleGroup = (path: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const setAllDirs = (expand: boolean) => {
    setExpandedDirOverride(expand ? new Set(allDirPaths) : new Set());
  };

  const setAllGroups = (collapse: boolean) => {
    setCollapsedGroups(collapse ? new Set(allGroupPaths) : new Set());
  };

  const switchTab = (tab: ListTab) => {
    setActiveTab(tab);
    setVisibleCount(PAGE_SIZE);
    setActivePath(null);
    setCollapsedGroups(new Set());
    setOnlySelected(false);
    setDuplicateTraceUrl(null);
    setShowAllTraces(false);
  };

  const focusPath = (path: string | null) => {
    setActivePath(path);
    setVisibleCount(PAGE_SIZE);
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const focusMergeButton = () => {
    document.getElementById('merge-action')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleMerge = async () => {
    if (!analysis || analysis.newBookmarks.length === 0) return;
    const targets = selectedCount > 0
      ? analysis.newBookmarks.filter(bm => selectedIds.has(bm.id))
      : analysis.newBookmarks;
    if (targets.length === 0) return;

    setIsMerging(true);
    cancelMergeRef.current = false;
    setMessage(null);
    let added = 0;
    let skipped = 0;
    let failed = 0;
    setMergeProgress({ current: 0, total: targets.length, added: 0, skipped: 0, failed: 0, phase: t('merge.progress.preparing') });

    try {
      let targetFolderId: string;
      if (createNewFolder) {
        // 省略 parentId：Chrome 默认放到「其他书签」，'root' 不是合法的 parentId
        const folder = await chrome.bookmarks.create({
          title: newFolderName.trim() || t('merge.file.defaultFolderName', { name: importFile?.name || t('merge.file.fallback') })
        });
        targetFolderId = folder.id;
      } else {
        targetFolderId = effectiveFolderId;
      }

      const pathMap = new Map<string, string>();
      pathMap.set('', targetFolderId);
      const mergedUrls = new Set<string>();

      for (let i = 0; i < targets.length; i++) {
        if (cancelMergeRef.current) break;
        const bm = targets[i];
        setMergeProgress({
          current: i + 1,
          total: targets.length,
          added,
          skipped,
          failed,
          phase: bm.title || bm.url
        });

        if (existingUrls.has(bm.url) || mergedUrls.has(bm.url)) {
          skipped++;
          continue;
        }

        try {
          let parentId = targetFolderId;
          if (bm.path && bm.path !== getBookmarkRootPath()) {
            const parts = bm.path.split(BOOKMARK_PATH_SEPARATOR);
            let currentPath = '';
            for (const part of parts) {
              const previousPath = currentPath;
              currentPath = currentPath ? `${currentPath}${BOOKMARK_PATH_SEPARATOR}${part}` : part;
              if (!pathMap.has(currentPath)) {
                const folder = await chrome.bookmarks.create({
                  parentId: pathMap.get(previousPath) || targetFolderId,
                  title: part
                });
                pathMap.set(currentPath, folder.id);
              }
            }
            parentId = pathMap.get(bm.path) || targetFolderId;
          }

          await chrome.bookmarks.create({ parentId, title: bm.title, url: bm.url });
          mergedUrls.add(bm.url);
          added++;
        } catch (error) {
          console.error('创建书签失败:', bm, error);
          failed++;
        }
      }

      const cancelled = cancelMergeRef.current;
      setMergeResult({
        added,
        skipped,
        failed,
        total: targets.length,
        cancelled,
        fileName: importFile?.name || ''
      });
      setMessage({
        type: failed > 0 ? 'error' : 'success',
        text: cancelled
          ? t('merge.result.cancelledMsg', { added, remaining: targets.length - added - skipped - failed })
          : failed > 0 ? t('merge.result.doneMsgFailed', { added, skipped, failed }) : t('merge.result.doneMsg', { added, skipped })
      });
      setParseReport(null);
      await onRefresh();
    } catch (error) {
      setMessage({
        type: 'error',
        text: t('merge.result.mergeFailed', { message: error instanceof Error ? error.message : t('merge.result.cannotCreateFolder') })
      });
    } finally {
      setIsMerging(false);
      setMergeProgress(null);
    }
  };

  // ===== 导出书签 =====

  /** 导出数据源：默认公开书签，可选包含隐私书签 */
  const exportSource = includePrivate && privateBookmarks ? privateBookmarks : bookmarks;

  const exportStats = useMemo(() => ({
    bookmarks: flattenBookmarksWithPath(exportSource).length,
    folders: countFolders(exportSource)
  }), [exportSource]);

  const handleExport = () => {
    if (exportStats.bookmarks === 0) {
      setMessage({ type: 'error', text: t('merge.export.emptyLibrary') });
      return;
    }
    try {
      const { content, filename, mimeType } = buildExport(exportFormat, exportSource);
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setMessage({
        type: 'success',
        text: t('merge.export.success', { count: exportStats.bookmarks, filename })
      });
      setTimeout(() => setMessage(null), 4000);
    } catch (error) {
      setMessage({
        type: 'error',
        text: t('merge.export.failedPrefix') + (error instanceof Error ? error.message : t('merge.export.unknownError'))
      });
    }
  };

  const stageIndex = { reading: 0, detecting: 1, parsing: 2, done: 3, error: -1, idle: -1 }[importStage];
  const stageLabels = [t('merge.stage.read'), t('merge.stage.detect'), t('merge.stage.parse'), t('merge.stage.done')];
  const isBusy = importStage === 'reading' || importStage === 'detecting' || importStage === 'parsing';
  const reconciliationOk = parseReport
    ? parseReport.stats.parsedCount + parseReport.stats.skippedCount >= parseReport.stats.sourceLinkCount
    : false;


  return (
    <div className="space-y-5">
      {/* 页面标题 */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 mb-1">{t('nav.merge')}</h2>
          <p className="text-gray-500 text-sm">
            {t('merge.description')}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500 bg-white border border-gray-200 rounded-lg px-3 py-2">
          <Layers className="w-4 h-4 text-blue-500" />
          {t('merge.localCount', { count: existingUrls.size })}
        </div>
      </div>

      {/* 模式切换：导入合并 / 导出书签 */}
      <div className="grid grid-cols-2 gap-2 sm:max-w-md">
        <button
          onClick={() => setPageMode('import')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 text-sm font-medium transition-colors ${
            pageMode === 'import'
              ? 'border-blue-500 bg-blue-50 text-blue-700'
              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
          }`}
        >
          <GitMerge className="w-4 h-4" />
          {t('merge.mode.import')}
        </button>
        <button
          onClick={() => setPageMode('export')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border-2 text-sm font-medium transition-colors ${
            pageMode === 'export'
              ? 'border-blue-500 bg-blue-50 text-blue-700'
              : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
          }`}
        >
          <Download className="w-4 h-4" />
          {t('merge.mode.export')}
        </button>
      </div>

      {/* 全局提示 */}
      {message && (
        <div
          role="alert"
          className={`rounded-xl border p-3 flex items-start gap-2.5 text-sm ${
            message.type === 'success'
              ? 'bg-green-50 border-green-200 text-green-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {message.type === 'success'
            ? <CheckCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            : <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />}
          <span className="flex-1">{message.text}</span>
          <button onClick={() => setMessage(null)} className="text-current opacity-60 hover:opacity-100" aria-label={t('merge.closeHint')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 导入合并流程 */}
      {pageMode === 'import' && (
      <>
      {/* 合并结果 */}
      {mergeResult && (
        <div className="bg-white rounded-2xl border border-green-200 p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
              {mergeResult.cancelled ? <Ban className="w-5 h-5 text-orange-500" /> : <CheckCircle className="w-5 h-5 text-green-600" />}
            </div>
            <div className="flex-1">
              <div className="font-semibold text-gray-900">
                {mergeResult.cancelled ? t('merge.result.cancelledTitle') : t('merge.result.doneTitle')}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">{t('merge.result.source', { name: mergeResult.fileName || t('merge.result.bookmarkFile') })}</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
                <StatCard label={t('merge.result.planned')} value={mergeResult.total} tone="gray" />
                <StatCard label={t('merge.result.added')} value={mergeResult.added} tone="green" />
                <StatCard label={t('merge.result.skipped')} value={mergeResult.skipped} tone="orange" />
                <StatCard label={t('sync.failed')} value={mergeResult.failed} tone={mergeResult.failed > 0 ? 'red' : 'gray'} />
              </div>
              {mergeResult.failed > 0 && (
                <p className="text-xs text-red-600 mt-3">
                  {t('merge.result.failedDetail', { count: mergeResult.failed })}
                </p>
              )}
              <button
                onClick={handleReset}
                className="mt-4 inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                <RotateCcw className="w-4 h-4" /> {t('merge.result.continueOther')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 步骤 1：选择文件 */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6">
        <StepHeader
          index={1}
          title={t('merge.step1.title')}
          description={t('merge.step1.desc')}
          badge={detectedFormat ? t('merge.step1.autoDetect', { format: detectedFormat === 'json' ? 'JSON' : 'Netscape HTML' }) : undefined}
        />

        {/* 格式切换（自动识别后可手动纠正） */}
        <div className="flex items-center gap-2 flex-wrap mb-4">
          <span className="text-xs text-gray-500 mr-1">{t('merge.step1.importFormat')}</span>
          <button
            onClick={() => importData && reparseWith('html')}
            disabled={!importData || isMerging}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
              importFormat === 'html'
                ? 'border-green-300 bg-green-50 text-green-700'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> HTML / Netscape
          </button>
          <button
            onClick={() => importData && reparseWith('json')}
            disabled={!importData || isMerging}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
              importFormat === 'json'
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" /> JSON
          </button>
          {detectedFormat && importFormat !== detectedFormat && (
            <span className="text-xs text-orange-600">{t('merge.step1.manualSwitch')}</span>
          )}
          {importFile && (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="ml-auto inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {t('merge.step1.rechooseFile')}
            </button>
          )}
        </div>

        {/* 拖拽上传区 */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl px-6 py-7 text-center transition-colors ${
            isDragging
              ? 'border-blue-500 bg-blue-50'
              : importFile
              ? 'border-green-300 bg-green-50/60'
              : 'border-gray-300 hover:border-blue-400 hover:bg-blue-50/30'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.html,.htm"
            onChange={handleFileSelect}
            className="hidden"
          />
          {importFile ? (
            <div className="flex items-center justify-center gap-4 flex-wrap">
              <File className="w-9 h-9 text-green-600 flex-shrink-0" />
              <div className="text-left">
                <div className="text-sm font-medium text-gray-900 break-all">{importFile.name}</div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {formatSize(importFile.size)}
                  {importStage === 'done' && <span className="ml-2 text-green-600">{t('merge.progress.parseDone')}</span>}
                  {importStage === 'error' && <span className="ml-2 text-red-600">{t('merge.progress.parseFailed')}</span>}
                </div>
              </div>
              <button
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs text-gray-600 hover:text-red-600 hover:border-red-300"
              >
                <X className="w-3.5 h-3.5" /> {t('merge.dropzone.remove')}
              </button>
            </div>
          ) : (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center gap-2 w-full"
            >
              <Upload className={`w-10 h-10 ${isDragging ? 'text-blue-500' : 'text-gray-400'}`} />
              <span className="text-sm font-medium text-gray-700">{t('merge.dropzone.clickOrDrag')}</span>
              <span className="text-xs text-gray-400">{t('merge.dropzone.supported')}</span>
            </button>
          )}
        </div>

        {/* 导入进度 */}
        {isBusy && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
            <div className="flex items-center justify-between text-sm text-blue-800 mb-2">
              <span className="inline-flex items-center gap-2 font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                {importStage === 'reading' && t('merge.progress.reading')}
                {importStage === 'detecting' && t('merge.progress.detecting')}
                {importStage === 'parsing' && t('merge.progress.parsing')}
              </span>
              <span className="tabular-nums text-xs">
                {importStage === 'reading' ? `${readPercent}%` : t('merge.progress.processing')}
              </span>
            </div>
            <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-200"
                style={{ width: `${importStage === 'reading' ? readPercent : 100}%` }}
              />
            </div>
            <div className="grid grid-cols-4 gap-2 mt-3">
              {stageLabels.map((label, index) => (
                <div key={label} className={`flex items-center gap-1.5 text-[11px] ${index <= stageIndex ? 'text-blue-700' : 'text-gray-400'}`}>
                  {index < stageIndex ? <Check className="w-3 h-3" /> : index === stageIndex ? <Loader2 className="w-3 h-3 animate-spin" /> : <span className="w-3 h-3 rounded-full border border-gray-300" />}
                  <span className="truncate">{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 步骤 2：数量核对与明细 */}
      {analysis && parseReport && (
        <section className="bg-white rounded-2xl border border-gray-200 p-6">
          <StepHeader
            index={2}
            title={t('merge.step2.title')}
            description={t('merge.step2.desc')}
          />

          {/* 完整性校验 */}
          <div className={`rounded-xl border p-4 mb-4 ${
            reconciliationOk ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'
          }`}>
            <div className="flex items-start gap-2.5">
              {reconciliationOk
                ? <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                : <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />}
              <div className="flex-1 min-w-0">
                <div className={`text-sm font-medium ${reconciliationOk ? 'text-green-800' : 'text-amber-800'}`}>
                  {reconciliationOk ? t('merge.check.ok') : t('merge.check.warn')}
                </div>
                <div className="text-xs text-gray-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{t('merge.check.source', { count: parseReport.stats.sourceLinkCount })}</span>
                  <ArrowRight className="w-3 h-3" />
                  <span>{t('merge.check.valid', { count: parseReport.stats.parsedCount })}</span>
                  <span className="text-gray-400">+</span>
                  <span>{t('merge.check.skipped', { count: parseReport.stats.skippedCount })}</span>
                  <span className="text-gray-400">|</span>
                  <span>{t('merge.check.folders', { count: parseReport.stats.folderCount, depth: parseReport.stats.maxDepth })}</span>
                </div>
                {!reconciliationOk && (
                  <div className="text-xs text-amber-700 mt-2">
                    {t('merge.check.suggest')}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 数量统计 */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
            <StatCard label={t('merge.stat.total')} value={analysis.total} tone="blue" hint={t('merge.stat.totalHint')} />
            <StatCard label={t('merge.tab.new.label')} value={analysis.newBookmarks.length} tone="green" hint={t('merge.stat.newHint')} />
            <StatCard label={t('merge.tab.existing.label')} value={analysis.existingBookmarks.length} tone="orange" hint={t('merge.stat.existingHint')} />
            <StatCard label={t('merge.tab.fileDuplicate.label')} value={analysis.fileDuplicateBookmarks.length} tone="purple" hint={t('merge.stat.dupHint')} />
            <StatCard label={t('merge.stat.folders')} value={analysis.parsedFolderCount} tone="gray" hint={t('merge.stat.foldersHint', { count: analysis.folderCount })} />
            <StatCard label={t('merge.stat.domains')} value={analysis.totalDomains} tone="gray" />
          </div>

          {/* 异常提示 */}
          {parseReport.notices.length > 0 && (
            <div className="space-y-2 mb-4">
              {parseReport.notices.map((notice, index) => (
                <div
                  key={index}
                  className={`rounded-lg border p-3 flex items-start gap-2 text-xs ${
                    notice.level === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-blue-50 border-blue-200 text-blue-800'
                  }`}
                >
                  {notice.level === 'warning'
                    ? <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    : <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />}
                  <span>{notice.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* 协议分布 */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
                <Shield className="w-4 h-4 text-gray-500" /> {t('merge.distribution.title')}
              </div>
              <button
                onClick={() => setShowDistribution(!showDistribution)}
                className="text-xs text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
              >
                {showDistribution ? t('merge.distribution.collapse') : t('merge.distribution.expand')}
                {showDistribution ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex h-3 rounded-lg overflow-hidden bg-gray-100">
              {analysis.httpsCount > 0 && <div className="bg-green-500" style={{ width: `${analysis.httpsCount / analysis.total * 100}%` }} title={`HTTPS ${analysis.httpsCount}`} />}
              {analysis.httpCount > 0 && <div className="bg-yellow-400" style={{ width: `${analysis.httpCount / analysis.total * 100}%` }} title={`HTTP ${analysis.httpCount}`} />}
              {analysis.otherCount > 0 && <div className="bg-gray-400" style={{ width: `${analysis.otherCount / analysis.total * 100}%` }} title={t('merge.distribution.other', { count: analysis.otherCount })} />}
            </div>
            <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-600">
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" /> HTTPS {analysis.httpsCount}</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400" /> HTTP {analysis.httpCount}</span>
              {analysis.otherCount > 0 && <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-400" /> {t('merge.distribution.other', { count: analysis.otherCount })}</span>}
            </div>

            {showDistribution && (
              <div className="grid md:grid-cols-2 gap-4 mt-4">
                <div className="bg-gray-50 rounded-xl p-4">
                  <div className="text-sm font-medium text-gray-700 mb-2">{t('merge.distribution.topFolders', { count: analysis.topFolders.length })}</div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {analysis.topFolders.map(([folder, count]) => (
                      <div key={folder} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-600 truncate" title={folder}>{folder}</span>
                        <span className="text-gray-500 tabular-nums flex-shrink-0">{t('merge.distribution.countUnit', { count })}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-gray-50 rounded-xl p-4">
                  <div className="text-sm font-medium text-gray-700 mb-2">{t('merge.distribution.topDomains', { count: analysis.topDomains.length })}</div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {analysis.topDomains.map(([domain, count]) => (
                      <div key={domain} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-600 truncate" title={domain}>{domain}</span>
                        <span className="text-gray-500 tabular-nums flex-shrink-0">{t('merge.distribution.countUnit', { count })}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {analysis.duplicateTitles.length > 0 && (
            <div className="mb-4 rounded-lg bg-yellow-50 border border-yellow-200 p-3 text-xs text-yellow-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>
                {t('merge.duplicateTitlesNotice', { count: analysis.duplicateTitles.length, title: analysis.duplicateTitles[0][0], times: analysis.duplicateTitles[0][1] })}
              </span>
            </div>
          )}

          {/* 书签明细：三类分区 + 目录树 + 分组列表 */}
          <div className="border-t border-gray-200 pt-4">
            {/* 三类内容的视觉区分 */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
              {(Object.keys(TAB_META) as ListTab[]).map(key => {
                const meta = TAB_META[key];
                const Icon = meta.icon;
                const count = key === 'new' ? analysis.newBookmarks.length
                  : key === 'existing' ? analysis.existingBookmarks.length
                  : analysis.fileDuplicateBookmarks.length;
                const active = activeTab === key;
                return (
                  <button
                    key={key}
                    onClick={() => switchTab(key)}
                    className={`rounded-xl border-2 p-3 text-left transition-colors ${active ? meta.active : 'border-gray-200 bg-white hover:border-gray-300'}`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className={`w-4 h-4 flex-shrink-0 ${active ? meta.iconColor : 'text-gray-400'}`} />
                      <span className={`text-sm font-medium ${active ? 'text-gray-900' : 'text-gray-600'}`}>{t(meta.labelKey)}</span>
                      <span className={`ml-auto text-lg font-bold tabular-nums ${active ? meta.countColor : 'text-gray-500'}`}>{count}</span>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1 leading-snug">{t(meta.hintKey)}</p>
                  </button>
                );
              })}
            </div>

            <div className={`rounded-lg border px-3 py-2 text-xs mb-3 flex items-start gap-2 ${TAB_META[activeTab].banner}`}>
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{t(TAB_META[activeTab].scopeHintKey)}</span>
            </div>

            {/* 筛选 */}
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={event => { setSearchTerm(event.target.value); setVisibleCount(PAGE_SIZE); }}
                  placeholder={t('merge.filter.searchPlaceholder')}
                  className="w-full pl-9 pr-8 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
                {searchTerm && (
                  <button
                    onClick={() => { setSearchTerm(''); setVisibleCount(PAGE_SIZE); }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    aria-label={t('merge.filter.clearSearch')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="relative flex-shrink-0">
                <select
                  value={filterProtocol}
                  onChange={event => { setFilterProtocol(event.target.value as ProtocolFilter); setVisibleCount(PAGE_SIZE); }}
                  aria-label={t('merge.filter.protocolAria')}
                  className="appearance-none pl-3 pr-8 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white cursor-pointer"
                >
                  <option value="all">{t('merge.filter.allProtocols')}</option>
                  <option value="https">{t('merge.filter.onlyHttps')}</option>
                  <option value="http">{t('merge.filter.onlyHttp')}</option>
                  <option value="other">{t('merge.filter.otherProtocols')}</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-gray-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* 批量操作条 */}
            <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-600 mr-1">
                {t('merge.batch.inScope', { count: pathFilteredList.length })}
                {pathFilteredList.length !== listByTab.length && <span className="text-gray-400"> {t('merge.batch.ofTotal', { count: listByTab.length })}</span>}
                {activeTab === 'new' && selectedCount > 0 && <span className="ml-2 text-green-700">{t('merge.batch.selected', { count: selectedCount })}</span>}
              </span>
              {activeTab === 'new' && (
                <>
                  <button onClick={toggleSelectAll} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-green-50 hover:border-green-300 text-gray-700">
                    {allInScopeSelected ? t('merge.filter.deselectAll') : t('merge.filter.selectAllScope')}
                  </button>
                  <button onClick={invertScope} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-700">{t('merge.filter.invert')}</button>
                  <button onClick={() => setSelectedIds(new Set())} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-700">{t('merge.filter.clearSelection')}</button>
                  <button
                    onClick={() => { setOnlySelected(!onlySelected); setVisibleCount(PAGE_SIZE); }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs border rounded-lg ${onlySelected ? 'border-green-400 bg-green-50 text-green-700' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}`}
                  >
                    {onlySelected && <Check className="w-3 h-3" />} {t('merge.batch.onlySelected')}
                  </button>
                </>
              )}
              <span className="flex-1" />
              <button onClick={() => setAllDirs(true)} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-600">{t('merge.filter.expandDirs')}</button>
              <button onClick={() => setAllDirs(false)} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-600">{t('merge.filter.collapseDirs')}</button>
              <button onClick={() => setAllGroups(false)} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-600">{t('merge.filter.expandGroups')}</button>
              <button onClick={() => setAllGroups(true)} className="px-2.5 py-1 text-xs border border-gray-300 bg-white rounded-lg hover:bg-gray-100 text-gray-600">{t('merge.filter.collapseGroups')}</button>
              {activeTab === 'fileDuplicate' && pathFilteredList.length > 0 && (
                <button
                  onClick={() => setShowAllTraces(!showAllTraces)}
                  className={`px-2.5 py-1 text-xs border rounded-lg ${showAllTraces ? 'border-purple-400 bg-purple-50 text-purple-700' : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-100'}`}
                >
                  {showAllTraces ? t('merge.filter.collapseDupGroups') : t('merge.filter.expandDupGroups')}
                </button>
              )}
              {activeTab === 'new' && selectedCount > 0 && (
                <button onClick={focusMergeButton} className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-gradient-to-r from-blue-500 to-purple-600 text-white hover:opacity-90">
                  {t('merge.batch.mergeSelected', { count: selectedCount })} <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* 目录面包屑 */}
            {activePath && (
              <div className="flex flex-wrap items-center gap-1 text-xs mb-2 bg-blue-50 border border-blue-100 rounded-lg px-3 py-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                <button onClick={() => focusPath(null)} className="text-blue-600 hover:underline">{t('merge.filter.allDirs')}</button>
                {activePath.split(BOOKMARK_PATH_SEPARATOR).map((segment, index, parts) => {
                  const path = parts.slice(0, index + 1).join(BOOKMARK_PATH_SEPARATOR);
                  return (
                    <span key={path} className="inline-flex items-center gap-1">
                      <ChevronRight className="w-3 h-3 text-gray-400" />
                      <button onClick={() => focusPath(path)} className="text-blue-700 hover:underline">{segment}</button>
                    </span>
                  );
                })}
                <button onClick={() => focusPath(null)} className="ml-auto text-gray-400 hover:text-red-500" aria-label={t('merge.filter.clearDirFilter')}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* 左目录树 + 右分组列表 */}
            <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-3">
              <div className="rounded-xl border border-gray-200 bg-white flex flex-col overflow-hidden">
                <div className="px-3 py-2 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-700 inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" /> {t('merge.tree.title')}
                  </span>
                  <span className="text-[11px] text-gray-400 tabular-nums">{t('merge.tree.dirCount', { count: allDirPaths.length })}</span>
                </div>
                <div className="max-h-[420px] overflow-y-auto p-1.5">
                  {visibleDirs.length === 0 ? (
                    <div className="p-4 text-center text-xs text-gray-400">{t('merge.tree.noMatch')}</div>
                  ) : visibleDirs.map(({ node, depth }) => {
                    const active = activePath === node.path;
                    const hasChildren = node.children.length > 0;
                    const expanded = expandedDirs.has(node.path);
                    return (
                      <div
                        key={node.path}
                        style={{ paddingLeft: depth * 12 }}
                        className={`flex items-center gap-1 rounded-md px-1 py-1 ${active ? 'bg-blue-50' : 'hover:bg-gray-50'}`}
                      >
                        <button
                          onClick={() => toggleDir(node.path)}
                          className={`w-4 h-4 flex-shrink-0 flex items-center justify-center ${hasChildren ? 'text-gray-400 hover:text-gray-700' : 'invisible'}`}
                          aria-label={expanded ? t('merge.tree.collapseDir', { name: node.name }) : t('merge.tree.expandDir', { name: node.name })}
                        >
                          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </button>
                        {activeTab === 'new' && (
                          <TriCheckbox state={selectState(node.ids)} onChange={() => toggleIds(node.ids)} label={t('merge.tree.selectDir', { name: node.name })} />
                        )}
                        {expanded && hasChildren
                          ? <FolderOpen className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                          : <Folder className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />}
                        <button
                          onClick={() => focusPath(active ? null : node.path)}
                          className={`flex-1 min-w-0 flex items-center gap-1 text-left text-xs truncate ${active ? 'text-blue-700 font-medium' : 'text-gray-700'}`}
                          title={node.path}
                        >
                          <span className="truncate"><Highlight text={node.name} term={searchTerm} /></span>
                          <span className="ml-auto text-[10px] tabular-nums text-gray-400 flex-shrink-0">{node.total}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="px-3 py-2 border-t border-gray-100 text-[11px] text-gray-400 leading-snug">
                  {t('merge.tree.hintBasic')}{activeTab === 'new' && t('merge.tree.hintBatch')}{searchTerm.trim() && t('merge.tree.hintSearch')}
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-2 flex-wrap gap-2">
                  <span>
                    {t('merge.list.groupSummary', { groups: groups.length, shown: displayedCount, total: pathFilteredList.length })}
                  </span>
                  {searchTerm.trim() && (
                    <span className="text-blue-600">
                      {t('merge.list.matchSummary', { count: filteredBaseList.length, dirs: matchedDirCount })}
                    </span>
                  )}
                </div>

                <div ref={listScrollRef} className="max-h-[520px] overflow-y-auto border border-gray-200 rounded-xl bg-white">
                  {renderedGroups.length === 0 ? (
                    <div className="p-10 text-center">
                      <Search className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                      <div className="text-sm text-gray-600">
                        {listByTab.length === 0 ? t('merge.list.emptyCategory') : t('merge.list.noMatch')}
                      </div>
                      <div className="text-xs text-gray-400 mt-1">{t('merge.list.tryOther')}</div>
                      {(searchTerm || activePath || filterProtocol !== 'all' || onlySelected) && (
                        <button
                          onClick={() => {
                            setSearchTerm(''); setActivePath(null);
                            setFilterProtocol('all'); setOnlySelected(false);
                            setVisibleCount(PAGE_SIZE);
                          }}
                          className="mt-3 px-3 py-1.5 text-xs border border-gray-300 rounded-lg hover:bg-gray-50"
                        >
                          {t('merge.filter.clearAllFilters')}
                        </button>
                      )}
                    </div>
                  ) : renderedGroups.map(group => (
                    <div key={group.path}>
                      <div className={`sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-gray-200 ${TAB_META[activeTab].groupHead}`}>
                        <button
                          onClick={() => toggleGroup(group.path)}
                          className="w-4 h-4 flex-shrink-0 flex items-center justify-center hover:opacity-70"
                          aria-label={group.collapsed ? t('merge.list.expandGroup', { path: group.path }) : t('merge.list.collapseGroup', { path: group.path })}
                        >
                          {group.collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        {activeTab === 'new' && (
                          <TriCheckbox
                            state={selectState(group.items.map(bm => bm.id))}
                            onChange={() => toggleIds(group.items.map(bm => bm.id))}
                            label={t('merge.list.selectGroup', { path: group.path })}
                          />
                        )}
                        <FolderOpen className="w-4 h-4 flex-shrink-0 opacity-70" />
                        <button
                          onClick={() => focusPath(group.path)}
                          className="flex-1 min-w-0 text-left text-xs font-medium truncate"
                          title={t('merge.list.onlyDir', { path: group.path })}
                        >
                          {group.path.split(BOOKMARK_PATH_SEPARATOR).map((segment, index) => (
                            <span key={index}>
                              {index > 0 && <span className="text-gray-400 mx-1">/</span>}
                              <Highlight text={segment} term={searchTerm} />
                            </span>
                          ))}
                        </button>
                        <span className="text-[11px] tabular-nums opacity-80 flex-shrink-0">
                          {t('merge.list.itemsCount', { count: group.items.length })}
                          {!group.collapsed && group.shown.length < group.items.length && t('merge.list.shownCount', { count: group.shown.length })}
                        </span>
                      </div>
                      {!group.collapsed && group.shown.map(bm => {
                        const rowTraced = duplicateGroupsByUrl.get(bm.url) ?? [];
                        return (
                          <div key={bm.id}>
                            <BookmarkRow
                              bookmark={bm}
                              selected={activeTab === 'new' ? selectedIds.has(bm.id) : undefined}
                              onToggle={activeTab === 'new' ? () => toggleSelection(bm.id) : undefined}
                              showPath={false}
                              highlightTerm={searchTerm}
                              action={activeTab === 'fileDuplicate' ? (
                                <button
                                  onClick={() => setDuplicateTraceUrl(duplicateTraceUrl === bm.url ? null : bm.url)}
                                  className="flex-shrink-0 text-[11px] px-2 py-1 border border-purple-300 bg-white rounded-lg text-purple-700 hover:bg-purple-50"
                                >
                                  {duplicateTraceUrl === bm.url ? t('merge.trace.collapse') : t('merge.trace.viewGroup')}
                                </button>
                              ) : undefined}
                            />
                            {activeTab === 'fileDuplicate' && (duplicateTraceUrl === bm.url || showAllTraces) && (
                              <div className="mx-3 mb-3 rounded-lg border border-purple-200 bg-purple-50 p-3 text-xs">
                                <div className="font-medium text-purple-800 mb-2">{t('merge.trace.sameUrlRecords', { count: rowTraced.length })}</div>
                                {rowTraced.map(item => (
                                  <div key={item.id} className="flex items-start gap-2 py-1.5 border-b border-purple-100 last:border-b-0">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] flex-shrink-0 ${item.duplicateInFile ? 'bg-purple-200 text-purple-800' : 'bg-green-100 text-green-700'}`}>
                                      {item.duplicateInFile ? t('merge.trace.dupItem') : t('merge.trace.firstItem')}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="truncate text-gray-800">{item.title}</div>
                                      <div className="text-gray-500 truncate inline-flex items-center gap-1">
                                        <FolderOpen className="w-3 h-3" /> {item.path}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                                <div className="text-[11px] text-purple-700 mt-2">
                                  {t('merge.trace.note')}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {visibleCount < pathFilteredList.length && (
                  <div className="text-center mt-3">
                    <button
                      onClick={() => setVisibleCount(prev => prev + PAGE_SIZE)}
                      className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700"
                    >
                      {t('merge.list.loadMore', { count: Math.max(0, pathFilteredList.length - visibleCount) })}
                    </button>
                    <button
                      onClick={() => setVisibleCount(pathFilteredList.length)}
                      className="ml-2 px-3 py-2 text-xs text-blue-600 hover:text-blue-800"
                    >
                      {t('merge.list.showAll')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 步骤 3：目标位置与合并 */}
      {analysis && (
        <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-6">
          <StepHeader
            index={3}
            title={t('merge.step3.title')}
            description={t('merge.step3.desc')}
          />

          {/* 目标位置：模式选择 */}
          <div className="grid sm:grid-cols-2 gap-3 mb-5">
            {([
              {
                key: 'new' as const,
                icon: FolderPlus,
                iconClass: 'bg-blue-50 text-blue-500',
                title: t('merge.target.createNew'),
                description: t('merge.target.createNewDesc')
              },
              {
                key: 'existing' as const,
                icon: FolderOpen,
                iconClass: 'bg-purple-50 text-purple-500',
                title: t('merge.target.importExisting'),
                description: t('merge.target.importExistingDesc')
              }
            ]).map(option => {
              const active = option.key === 'new' ? createNewFolder : !createNewFolder;
              const Icon = option.icon;
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCreateNewFolder(option.key === 'new')}
                  className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-colors ${
                    active ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${option.iconClass}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-900">{option.title}</span>
                      {active && (
                        <span className="text-[10px] font-medium text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded-full">
                          {t('merge.target.selectedBadge')}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-gray-500 mt-1 leading-relaxed">{option.description}</span>
                  </span>
                  <span className={`w-4 h-4 mt-1 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${active ? 'border-blue-500' : 'border-gray-300'}`}>
                    {active && <span className="w-2 h-2 rounded-full bg-blue-500" />}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 目标位置：字段区 */}
          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-gray-900">
                  {createNewFolder ? t('merge.target.newNameLabel') : t('merge.target.targetLabel')}
                </h4>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  {createNewFolder
                    ? t('merge.target.newNameHint')
                    : t('merge.target.targetHint')}
                </p>
              </div>
              <span className="text-[11px] text-gray-500 bg-white border border-gray-200 rounded-full px-2 py-0.5 flex-shrink-0">
                {createNewFolder ? t('merge.target.newBadge') : t('merge.target.selectableCount', { count: folders.length })}
              </span>
            </div>

            {createNewFolder ? (
              <>
                <input
                  type="text"
                  value={newFolderName}
                  onChange={event => setNewFolderName(event.target.value)}
                  placeholder={t('merge.target.newNamePlaceholder')}
                  aria-label={t('merge.target.newNameLabel')}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
                <p className="mt-3 text-[11px] text-gray-500 flex items-start gap-1.5 leading-relaxed">
                  <Info className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
                  {t('merge.target.newFolderNote', { count: analysis.parsedFolderCount })}
                </p>
              </>
            ) : (
              <>
                <FolderPicker
                  folders={folders}
                  value={effectiveFolderId}
                  onChange={setSelectedFolderId}
                  disabled={isMerging}
                />
                <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-blue-600 flex-wrap">
                    <span className="font-medium flex-shrink-0">{t('merge.target.currentLocation')}</span>
                    <ChevronRight className="w-3 h-3 text-blue-300 flex-shrink-0" />
                    {(currentFolder?.path ?? t('merge.folder.otherBookmarks')).split(BOOKMARK_PATH_SEPARATOR).map((segment, index, parts) => (
                      <span key={`${segment}-${index}`} className="inline-flex items-center gap-1 min-w-0">
                        <span className={`truncate ${index === parts.length - 1 ? 'text-blue-800 font-medium' : ''}`}>
                          {segment}
                        </span>
                        {index < parts.length - 1 && <span className="text-blue-300">/</span>}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-blue-700/80 mt-1">
{t('merge.target.folderInfo', { existing: currentFolder?.count ?? 0, folders: analysis.parsedFolderCount })}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 合并进度 */}
          {mergeProgress && (
            <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
              <div className="flex items-center justify-between text-sm text-blue-800 mb-2">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin" /> {t('merge.progress.merging')}
                </span>
                <span className="tabular-nums">
                  {mergeProgress.current} / {mergeProgress.total}
                  （{Math.round(mergeProgress.current / Math.max(1, mergeProgress.total) * 100)}%）
                </span>
              </div>
              <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-150"
                  style={{ width: `${mergeProgress.current / Math.max(1, mergeProgress.total) * 100}%` }}
                />
              </div>
              <div className="text-[11px] text-blue-700 mt-2 truncate" title={mergeProgress.phase}>
                {t('merge.progress.current', { phase: mergeProgress.phase })}
              </div>
              <div className="flex flex-wrap gap-4 mt-2 text-xs text-blue-800">
                <span>{t('merge.progress.added', { count: mergeProgress.added })}</span>
                <span>{t('merge.progress.skipped', { count: mergeProgress.skipped })}</span>
                <span>{t('merge.progress.failed', { count: mergeProgress.failed })}</span>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              id="merge-action"
              onClick={handleMerge}
              disabled={isMerging || bookmarksToMergeCount === 0}
              className="flex-1 min-w-[220px] py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:opacity-90 transition-opacity font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isMerging ? (
                <><Loader2 className="w-5 h-5 animate-spin" /> {t('merge.action.mergingWait')}</>
              ) : (
                <>
                  <ArrowRight className="w-5 h-5" />
                  {selectedCount > 0
                    ? t('merge.target.startSelected', { count: selectedCount })
                    : t('merge.target.startAll', { count: bookmarksToMergeCount })}
                </>
              )}
            </button>
            {isMerging && (
              <button
                onClick={() => { cancelMergeRef.current = true; }}
                className="px-4 py-3 border border-gray-300 rounded-xl text-sm text-gray-700 hover:bg-gray-50 inline-flex items-center gap-1.5"
              >
                <Ban className="w-4 h-4" /> {t('merge.action.cancelMerge')}
              </button>
            )}
          </div>

          {bookmarksToMergeCount === 0 && (
            <p className="text-xs text-amber-600 mt-2">
              {t('merge.target.nothingToMerge')}
            </p>
          )}
          {selectedCount === 0 && bookmarksToMergeCount > 0 && (
            <p className="text-xs text-gray-500 mt-2">
              {t('merge.target.selectAllHint', { count: bookmarksToMergeCount })}
            </p>
          )}
        </section>
      )}

      {/* 操作引导 */}
      <section className="bg-gray-50 rounded-2xl border border-gray-200 p-5">
        <h3 className="font-semibold text-gray-900 text-sm mb-3">{t('merge.guide.title')}</h3>
        <div className="grid md:grid-cols-3 gap-3">
          {[
            { n: '1', title: t('merge.guide.step1Title'), text: t('merge.guide.step1Text') },
            { n: '2', title: t('merge.guide.step2Title'), text: t('merge.guide.step2Text') },
            { n: '3', title: t('merge.guide.step3Title'), text: t('merge.guide.step3Text') }
          ].map(step => (
            <div key={step.n} className="bg-white rounded-xl border border-gray-200 p-4">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">{step.n}</span>
                <span className="text-sm font-medium text-gray-900">{step.title}</span>
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">{step.text}</p>
            </div>
          ))}
        </div>
        <div className="flex items-start gap-2 mt-4 text-xs text-gray-500">
          <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-blue-500" />
          <span>
            {t('merge.guide.formats')}
            {t('merge.guide.dedupe')}<code className="px-1 bg-gray-200 rounded">javascript:</code> {t('merge.guide.unsafeSuffix')}
          </span>
        </div>
      </section>
      </>
      )}

      {/* 导出书签 */}
      {pageMode === 'export' && (
      <section className="bg-white rounded-2xl border border-gray-200 p-6">
        <StepHeader
          index={1}
          title={t('merge.export.title')}
          description={t('merge.export.desc')}
          badge={t('merge.export.total', { count: exportStats.bookmarks })}
        />

        {/* 格式选择 */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
          {([
            {
              key: 'json' as const,
              icon: FileJson,
              iconClass: 'bg-blue-50 text-blue-500',
              title: 'JSON',
              description: t('merge.export.jsonDesc')
            },
            {
              key: 'netscape' as const,
              icon: Globe,
              iconClass: 'bg-green-50 text-green-500',
              title: 'Netscape HTML',
              description: t('merge.export.netscapeDesc')
            },
            {
              key: 'html' as const,
              icon: FileText,
              iconClass: 'bg-orange-50 text-orange-500',
              title: t('merge.export.htmlTitle'),
              description: t('merge.export.htmlDesc')
            }
          ]).map(option => {
            const active = exportFormat === option.key;
            const Icon = option.icon;
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={active}
                onClick={() => setExportFormat(option.key)}
                className={`flex items-start gap-3 p-4 rounded-xl border-2 text-left transition-colors ${
                  active ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <span className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${option.iconClass}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900">{option.title}</span>
                    {active && (
                      <span className="text-[10px] font-medium text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded-full">
                        {t('merge.target.selectedBadge')}
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-gray-500 mt-1 leading-relaxed">{option.description}</span>
                </span>
                <span className={`w-4 h-4 mt-1 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${active ? 'border-blue-500' : 'border-gray-300'}`}>
                  {active && <span className="w-2 h-2 rounded-full bg-blue-500" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* 导出信息 */}
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 mb-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard label={t('merge.export.bookmarksLabel')} value={exportStats.bookmarks} tone="blue" />
            <StatCard label={t('merge.stat.folders')} value={exportStats.folders} tone="gray" />
            <StatCard
              label={t('merge.export.scopeLabel')}
              value={includePrivate ? t('merge.export.withPrivate') : t('merge.export.publicOnly')}
              tone={includePrivate ? 'purple' : 'gray'}
            />
            <StatCard label={t('merge.export.formatLabel')} value={exportFormat === 'json' ? 'JSON' : exportFormat === 'netscape' ? 'HTML' : 'HTML'} tone="gray" />
          </div>
          <p className="text-[11px] text-gray-500 mt-3 flex items-start gap-1.5 leading-relaxed">
            <Info className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
            {t('merge.export.formatNote')}
          </p>
        </div>

        {/* 包含隐私数据选项 */}
        {privateBookmarks && (
          <div className="flex items-start gap-3 p-4 mb-5 bg-purple-50 rounded-xl border border-purple-100">
            <input
              type="checkbox"
              id="include-private-merge"
              checked={includePrivate}
              onChange={(e) => setIncludePrivate(e.target.checked)}
              className="w-4 h-4 mt-0.5 text-purple-600 rounded border-gray-300 focus:ring-purple-500"
            />
            <label htmlFor="include-private-merge" className="flex-1 cursor-pointer">
              <span className="text-sm font-medium text-purple-900">{t('merge.export.includePrivate')}</span>
              <p className="text-xs text-purple-700 mt-0.5 leading-relaxed">
                {t('merge.export.includePrivateDesc')}
              </p>
            </label>
          </div>
        )}

        {/* 导出按钮 */}
        <button
          onClick={handleExport}
          disabled={exportStats.bookmarks === 0}
          className="w-full py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:opacity-90 transition-opacity font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download className="w-5 h-5" />
          {t('merge.export.button', { count: exportStats.bookmarks })}
        </button>
        {exportStats.bookmarks === 0 && (
          <p className="text-xs text-amber-600 mt-2">{t('merge.export.emptyHint')}</p>
        )}
      </section>
      )}
    </div>
  );
}
