# 书签识别管理扩展 — 功能与架构分析

> **分析范围**：`src/` 下 43 个 `.ts/.tsx` 及 `src/i18n/locales/*.json`（运行时源码）。
> 按要求**跳过**：各类配置/忽略文件、锁文件、构建配置、打包产物、`public/` 静态资源内容，以及 `scripts/` 下的独立测试脚本（非扩展运行时）。

---

## 1. 整体架构概述

### 1.1 运行时形态：双上下文

| 上下文 | 载体 | 承担职责 |
|---|---|---|
| 扩展页面（React SPA） | 单页入口 → `App.tsx` | 全部书签 CRUD、业务算法、状态管理、UI 渲染、序列化与加解密 |
| Service Worker | `src/background/index.ts`（829 行） | 工具栏图标/管理页窗口管理、**跨域网络代理**、WebDAV 认证协商与缓存 |

两者是**进程隔离**的：SW 完全不读写 `chrome.bookmarks`，也不参与书签数据的序列化；它只作为「能绕过扩展页 CORS 的网络出口」存在。跨上下文仅通过 2 类 `chrome.runtime` 消息与 `chrome.storage.local` 交互。

### 1.2 分层结构

```
main.tsx
  └─ App.tsx                    偏好加载 → I18nProvider + ThemeProvider（全局上下文）
      └─ Manager.tsx           状态中心 + activeNav 伪路由（12 个功能视图）
          ├─ Layout / Sidebar  骨架与导航
          ├─ pages/*           4 个独立功能页（验证 / 设置 / 同步 / 由 Manager 自身承载的 9 个视图）
          └─ components/*      19 个叶子组件（受控展示层）
                  ↓ props 注入 / 回调上抛
              hooks/*          状态 + 副作用（8 个）
                  ↓ 纯函数调用
              utils/*          算法层（5 个）
                  ↓ 类型契约
              types/* · i18n/* 数据模型与多语言

  ⇅ chrome.bookmarks / storage / tabs / runtime.sendMessage
background/index.ts            独立 SW 上下文（网络代理 + 缓存 + 图标）
```

### 1.3 关键设计特征

- **无路由库、无全局状态库**：`Manager.tsx` 的 `activeNav` 状态 + `switch` 完成 12 个视图切换；数据经 props 逐层下发，变更经回调上抛。
- **单一数据源**：`chrome.bookmarks.getTree()` 产生 `rawBookmarks`，所有统计/列表/分析均由它派生；未订阅书签变更事件，任何写操作后必须手动调用 `refresh()` 重取。
- **隐私隔离在容器层**：`filterPublicBookmarks(rawBookmarks)` 生成 `publicBookmarks`，除隐私视图与同步上传外，所有功能模块只能看到公开书签。
- **组件层零耦合**：19 个组件之间无任何相互 import，全部由页面装配；仅 `BookmarkMerge.tsx` 例外地直接写 `chrome.bookmarks.create`。

---

## 2. 核心功能模块职责

### 2.1 入口与全局上下文

| 模块 | 职责 |
|---|---|
| `main.tsx` | React 根节点挂载，引入全局样式 |
| `App.tsx` | 等待偏好加载；应用主题、更新标签页 favicon；组装 `I18nProvider` → `ThemeProvider` → `Manager` |
| `I18nProvider` / `ThemeProvider` | 分别提供翻译函数 `t()` 的 Context、DOM `dark` 类与系统主题跟随 |
| `i18n/` | 自建 JSON 方案（zh / en / zh-TW / ja / ko），`createTranslator` 按 `.` 解析嵌套键，语言非法或键缺失时回退中文/返回键名；与 `chrome.i18n` 无关 |

### 2.2 容器与导航

`Manager.tsx` 是**唯一状态中心**：汇集 `useBookmarks`、`usePrivacyBookmarks`、`usePreferences`、`useI18n`，计算 `publicBookmarks` 与 `publicStats`，并把 `activeNav` 映射到视图：

| 视图 | 承载者 | 主数据源 |
|---|---|---|
| overview | `StatCard` ×4 | `publicStats` + `stats` |
| duplicates | `DuplicateList` | `duplicates(matchMode, privateFolderIds)` |
| empty | `EmptyFolderList` | `emptyFolders(privateFolderIds)` |
| organize | `DomainOrganizer` | `publicBookmarks` + `domainCategories()` |
| merge / analysis / list | `BookmarkMerge` / `AnalysisCharts` / `BookmarkList` | `publicBookmarks` |
| import | `BookmarkImportExport` | `publicBookmarks`（可选 `rawBookmarks` 导出隐私） |
| privacy | `PrivacyAuth` / `PrivacyBookmarkList` / `PrivacySettingsPanel` | `rawBookmarks` + 隐私配置，三态由 `privacyView` + `isAuthValid` 决定 |
| validator / settings / sync | `LinkValidatorPage` / `SettingsPage` / `SyncPage` | 前两者由父级或自身 hook 供数 |

`Sidebar` 提供 12 项导航与统计角标，`Layout` 提供折叠侧栏骨架。

### 2.3 业务组件（按功能域）

| 功能域 | 组件 | 核心职责 |
|---|---|---|
| 浏览与检索 | `BookmarkList`、`PrivacyBookmarkList`、`BookmarkTree` | 目录树 + 扁平书签列表，搜索/排序/递归目录过滤/删除；隐私版按 `privateFolderIds` 过滤子树 |
| 清理去重 | `DuplicateList`、`EmptyFolderList` | 三档匹配模式切换、URL/路径差异高亮、批量删除或「仅保留一个」；空文件夹批量清理 |
| 归类与画像 | `DomainOrganizer`、`AnalysisCharts` | 域名/访问频次/最后访问三规则预览与批量移动；Recharts 呈现域名 TOP8、近 12 月增长、最近 10 条 |
| 导入导出 | `BookmarkImportExport` | JSON / Netscape HTML / 可读 HTML 三格式的导出与解析，导入结果通过 `onImport` 由页面落盘（本地明文，无加密） |
| 智能合并 | `BookmarkMerge` | 格式自动嗅探、原始 URL 精确判重、复刻原目录层级写入书签、进度与统计（组件层唯一直接写 `chrome.bookmarks`） |
| 隐私空间 | `PrivacyAuth`、`PrivacySettingsPanel` | 解锁/设密/重置表单；文件夹树级联勾选（只向下级联），持久化由 hook 完成 |
| 同步预览 | `SyncDownloadPreview` | 云端 vs 本地按原始 URL 比对出「新增 / 冲突 / 重复」，支持选择性合并与冲突策略 |
| 辅助 UI | `FolderSelector`、`ValidationStrategyHint`、`StatCard` | 文件夹范围选择、验证策略静态说明、指标卡 |

组件普遍只持有本地 UI 状态（选中集合、展开状态、搜索词、排序），业务算法与副作用均不在组件层。

### 2.4 Hooks 层（状态与副作用）

| Hook | 职责 | 持久化介质 |
|---|---|---|
| `useBookmarks` | 书签树读取与 CRUD（`getTree/remove/move/create`）；提供 `duplicates`、`emptyFolders`、`domainCategories`、`profile` 等派生计算函数，支持 `excludeIds` 排除隐私子树 | 无（每次实时读取浏览器书签） |
| `usePrivacyBookmarks` | 隐私文件夹配置、弱哈希密码校验、30 分钟认证有效期、`filterPublicBookmarks` / `filterPrivateBookmarks` | `chrome.storage.local`: `privacy_settings`、`privacy_auth` |
| `usePreferences` | 语言/主题/Logo/音效的读写、跨标签同步、`applyTheme` | `chrome.storage.local`: `preferences_settings` |
| `useLinkValidator` | 批量扫描状态机：树扁平化、分批并发（8 条/批、批间 500ms）、暂停/恢复/停止、进度与 ETA、结果分组、缓存命中、完成音效 | 内存（进度/结果）；结果缓存由 utils 写 `localStorage` |
| `useWebDAVSync` | 服务器配置 CRUD、3 种格式序列化、3 档加密、上传/下载/删除/连通性测试、同步状态与历史（上限 50 条） | `chrome.storage.local`: `webdav_sync_settings`、`webdav_sync_state`、`webdav_sync_history` |
| `useI18n` | 从 Context 取 `t()`；`setLanguage` 为空实现 | 无 |
| `useStorage` / `useSyncStorage` | 通用 storage 泛型封装 | 由调用方指定，**当前无消费者** |

### 2.5 Utils 层（纯算法）

| 模块 | 职责 |
|---|---|
| `bookmarkHelpers.ts` | 树遍历、路径计算、空文件夹检测、**URL 三档归一化**（exact 原串 / removeParams 去查询哈希 / normalize 强制 https + 去 www + 去尾斜杠）、重复分组 `Map<normalizedUrl, nodes[]>`、域名分组、画像统计 |
| `linkValidator.ts`（972 行，实际使用） | 协议预分类、状态码分类（4xx 白名单 401/403/405/… 视为有效）、**4 级 CORS 降级**、HEAD 优先 + GET 二次验证、localStorage 结果缓存（3 小时）、展示文案与格式化 |
| `domainParser.ts` | 主域名提取与显示名映射；与 `bookmarkHelpers.categorizeByDomain` 重复实现，**无消费者** |
| `urlValidator.ts` | 简化 `no-cors` 探测，**无消费者**（遗留实现） |
| `index.ts` | barrel，仅导出 3 个模块且漏掉 `linkValidator`；**全项目无引用** |

### 2.6 Background（Service Worker）

| 子模块 | 职责 |
|---|---|
| 图标与窗口 | 点击工具栏图标 → 查找/激活或新建管理页标签；按 `preferences_settings.logo` 动态 `setIcon` |
| 消息入口 `onMessage` | 仅分派 `VALIDATE_LINK` 与 `WEBDAV_REQUEST`，均为异步 `sendResponse` + `return true` |
| 链接代理 | `fetch(url, { redirect:'manual', credentials:'omit' })` + `AbortController` 超时，**只透传** status/statusText/小写化 headers，业务判定完全在前端 |
| WebDAV 引擎 | `auto` 认证探测（Basic 优先，401 读 `WWW-Authenticate`）、简化 Digest（MD5 HA1/HA2/response + HEAD 探测 nonce）、Nextcloud CSRF 头白名单、401 清缓存重试与 Basic↔Digest 切换、方法/状态码归一化（MKCOL 201/405、DELETE 200/204 均算成功） |
| 双层缓存 | 内存 `Map` + `chrome.storage.local`：认证缓存 `webdav_auth_cache`（键 `origin:username`，24h）、目录缓存 `webdav_dir_cache`（键为目录 URL，7 天）；MKCOL 命中目录缓存直接返回合成 405 |
| 生命周期 | `onInstalled` / `onStartup` / SW 顶层立即预热缓存；`storage.onChanged` 监听偏好变化 |

### 2.7 类型模型

`src/types/index.ts` 定义书签节点、统计、重复组、空文件夹、域名分类、画像、导航项、偏好、隐私、链接验证结果/进度/配置等契约。其中 `LinkStatus / LinkCheckResult / CheckProgress` 一组为旧「失效检测」遗留类型，已无消费者；现行的是 `LinkValidatorStatus / LinkValidatorResult`。

---

## 3. 关键业务流程与数据流向

### 3.1 主数据链（读取 + 隐私隔离）

```
chrome.bookmarks.getTree()
  → useBookmarks.rawBookmarks
  → Manager: filterPublicBookmarks(rawBookmarks)   [剔除隐私文件夹整棵子树]
  → publicBookmarks / publicStats
  → 各功能组件（props）→ 本地 UI 派生（过滤、排序、分组、图表）
```

写操作统一为「组件回调 → `useBookmarks.deleteBookmark/deleteBookmarks/moveBookmark` 或页面内 `chrome.bookmarks.create` → `refresh()` → 重新走主数据链」。

### 3.2 派生分析链

`useBookmarks` 的 `duplicates/emptyFolders/domainCategories/profile` 均为**惰性计算函数**：先按 `privateFolderIds` 展开需排除的子树 ID，再过滤整棵树，最后调用 `utils/bookmarkHelpers.ts` 的纯函数。`findDuplicates` 返回的 `path` 留空，由 hook 的 `getBookmarkPath` 回填——这是 utils 与 hooks 之间的隐式契约。`AnalysisCharts` 则在组件内独立做一次 DFS 统计。

### 3.3 失效链接扫描链

```
LinkValidatorPage（UI：范围选择、参数、进度、虚拟列表、批量操作）
  → useLinkValidator.startValidation(targetFolderId)
      → 扁平化书签 + 协议预分类（内置协议直接 ok / 未知协议 skipped / http(s) pending）
      → 分批：batch 内 Promise.all 并发，批间延迟
      → validateLink(url, timeout)  [utils/linkValidator.ts]
          ① 标准 fetch(cors, redirect:manual)
          ② 失败且判定为 CORS → VALIDATE_LINK 消息 → background fetch（redirect:manual）
          ③ → no-cors 探测（opaque 推测 200）
          ④ → Image 探测（GET，推测 200）
          + HEAD 4xx/5xx/超时触发 GET 二次验证
          + classifyStatusCode 得到 ok/redirect/client_error/...
      → 仅成功结果写 localStorage 缓存（3h）→ updateResult / updateProgress
  → 完成后播放音效；批量删除/访问走 chrome.bookmarks.remove / chrome.tabs.create
```

### 3.4 WebDAV 同步链

**上传**：`SyncPage` 取 `rawBookmarks` → `filterPublicBookmarks` 过滤（隐私书签不上传）→ `useWebDAVSync.uploadToServer` → 序列化（JSON/HTML/CSV）→ 加密（整体 `AES:`/`XOR:` 头，或仅 JSON 的字段级 `ENC:` 前缀）→ `WEBDAV_REQUEST` 消息 → background `MKCOL` 建目录 + `PUT` → 写同步状态与历史。

**下载/合并**：`GET` → background 返回 `body` → 按加密头/字段标记解密 → 反序列化 → `SyncPage.cloudBookmarks` → 下载预览组件比对差异并选择性合并 → `onMerge` → `chrome.bookmarks.create` 递归写入 → `refresh()`。合并是纯新增，不去重、不覆盖本地。

**认证协商**：`auto` 模式先查 `webdav_auth_cache`，未命中用 HEAD 探测 Basic/Digest；Digest 用 HEAD 取 nonce（避免 MKCOL 副作用）；401 时清缓存并重试或切换认证类型。前端另有 `confirmedDirsRef` 会话级目录缓存，与 background 的两层缓存相互独立。

### 3.5 偏好设置生效链

`SettingsPage`（本地草稿 + 显式保存）→ `usePreferences.saveSettings` → `chrome.storage.local.set('preferences_settings')` → `onChanged` 广播 →
- 主题：`applyTheme` 切换 DOM `dark` 类 + 系统主题监听；
- 语言：`App.tsx` 重渲染 `I18nProvider`，`createTranslator` 重建 `t()`；
- Logo：`App.tsx` 更新页面 favicon，background 更新工具栏图标；
- 音效：由 `useLinkValidator` 在扫描完成时播放 `/audios/*.wav`。

---

## 4. 依赖关系与边界

### 4.1 依赖方向

```
types ← utils ← hooks ← pages/Manager ← components（仅类型与 props 依赖）
                  ↑             ↑
              i18n / Context  chrome.* API
                  ⇅ runtime 消息 / storage.onChanged
              background/index.ts（不反向依赖前端模块，靠消息字段隐式约定）
```

组件之间**无横向依赖**；`components/index.ts`、`hooks/index.ts`、`utils/index.ts` 三个 barrel 均未被实际引用，消费方一律走文件级深路径导入。

### 4.2 跨上下文消息契约

| 消息 | 发送方 | 请求字段 | 响应字段 | 用途 |
|---|---|---|---|---|
| `VALIDATE_LINK` | `utils/linkValidator.ts` | `url, method(HEAD/GET), timeout` | `success, status, statusText, headers, error` | 绕过 CORS 获取真实状态码与 `Location` |
| `WEBDAV_REQUEST` | `hooks/useWebDAVSync.ts` | `config{url, method(HEAD/GET/PUT/MKCOL/DELETE), username, password, authType, body?, timeout}` | `success, status, statusText, body, error, authType` | 全部 WebDAV 操作的唯一网络出口 |

两套契约彼此独立、不复用；background 的认证/目录缓存仅服务后者。

### 4.3 存储与缓存介质

| 介质 | 键 / 结构 | 归属 | 过期 |
|---|---|---|---|
| `chrome.storage.local` | `preferences_settings` | `usePreferences`（写）/ background（读 logo） | 持久 |
| | `privacy_settings`、`privacy_auth` | `usePrivacyBookmarks` | 认证态 30 分钟 |
| | `webdav_sync_settings/state/history` | `useWebDAVSync` | history 上限 50 条 |
| | `webdav_auth_cache`、`webdav_dir_cache` | background | 24h / 7 天 |
| `localStorage` | `link_validator_cache_v1_*` | `utils/linkValidator.ts` | 3 小时，仅缓存成功结果 |
| 内存 | 扫描进度与结果、两组 SW `Map`、`confirmedDirsRef` | hooks / background | 会话级，刷新即丢失 |

### 4.4 Chrome API 分布

| API | 调用位置 |
|---|---|
| `chrome.bookmarks.getTree/remove/move/create/search` | `useBookmarks`（主）、`Manager`（导入）、`LinkValidator`（删除）、`Sync`（下载合并）、`BookmarkMerge`（合并） |
| `chrome.storage.local.get/set/onChanged` | `usePreferences`、`usePrivacyBookmarks`、`useWebDAVSync`、`useStorage`、background |
| `chrome.runtime.sendMessage / onMessage` | `linkValidator`、`useWebDAVSync` ⇄ background |
| `chrome.tabs.create` | `LinkValidator`（打开链接） |
| `chrome.tabs/windows/action/runtime.getURL` | background（管理页窗口、图标） |

---

## 5. 架构层面的观察

**结构优势**：页面/SW 职责边界清晰；组件为纯展示层；浏览器书签 API 为唯一数据真源；隐私过滤在容器层统一收口；网络代理集中在 SW 便于处理 CORS 与认证。

**需要注意的实现现状**：

1. **阻断项**：`pages/Sync.tsx:47` 引用 `../components/sync` 的 `SyncDownloadPreviewV2`，该目录/符号在项目中不存在；实际存在且 props 完全吻合的是 `components/SyncDownloadPreview.tsx`（当前无引用）。该导入会导致模块解析失败。
2. **死代码 / 遗留**：`urlValidator.ts`、`domainParser.ts`、`BookmarkTree.tsx`、`SyncDownloadPreview.tsx`、`useStorage*`、三个 barrel、旧 `LinkStatus` 系列类型均无消费者；README 提及的 `useLinkChecker.ts` 已不存在。
3. **未接线能力**：WebDAV 的 `autoSync / syncInterval / globalAutoSync` 仅为配置字段，无定时器与 alarms 调度；扫描「断点续传」实为同一次页面会话内的暂停/恢复，进度不持久化；`DomainOrganizer` 的访问频次/时间是 URL 哈希模拟数据，且归类目标文件夹硬编码为书签栏 `'1'`。
4. **口径不一致**：重复检测用 3 档 URL 归一化，而导入/合并/下载合并的落盘去重使用原始 URL 精确相等；域名主域提取存在两套实现；`useBookmarks` 的 `stats/rawStats`、`bookmarks/rawBookmarks` 实际恒等，公开统计在 `Manager` 另算。
5. **安全级别分层**：隐私密码为 32 位弱哈希（源码注明非加密安全），WebDAV 同步则是 AES-256-GCM + PBKDF2；本地导入导出为明文。
6. **文档与实现偏差**：链接验证缓存实际在 `localStorage`（键前缀 `link_validator_cache_v1_`）而非 `chrome.storage.local`；CORS 第 4 级降级实际是 `Image` 探测，文件头注释所述 `webRequest` 并未使用。
