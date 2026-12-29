# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 常用命令

```bash
npm run dev              # 启动 Vite 开发服务器
npm run build            # 完整构建（tsc + vite build + 复制图标）
npm run build:icons      # 仅复制图标文件到 dist 目录
npm run lint             # ESLint 检查（含未使用变量检测，严格模式）
npm run preview          # 预览生产构建
```

构建后加载到 Chrome：`chrome://extensions/` → 开启开发者模式 → 加载已解压的扩展程序 → 选择 `dist` 文件夹

## 技术约束

- **TypeScript 严格模式**：`noUnusedLocals: true`，未使用变量会导致构建失败
- **ES Module 规范**：`"type": "module"`，测试脚本必须用 `import` 而非 `require`
- **定时器类型**：使用 `ReturnType<typeof setTimeout>` 代替 `NodeJS.Timeout`

## 架构核心

### 页面路由与状态

`Manager.tsx` 是状态中心，通过 `activeTab` 控制侧边栏导航切换：

```
Manager.tsx
├── useBookmarks         # 书签数据核心，所有操作后需调用 refresh()
├── usePrivacyBookmarks  # 隐私书签过滤，验证有效期 30 分钟
├── useWebDAVSync        # WebDAV 同步配置
└── hooks/usePreferences # 语言/主题/Logo 设置
```

**关键约束**：隐私书签通过 `filterPublicBookmarks()` 过滤，所有功能模块只能看到公开书签。

### 失效链接检测

实现位于 `src/hooks/useLinkValidator.ts` 和 `src/utils/linkValidator.ts`：

- 支持批量扫描、断点续传、本地缓存
- 通过 background script 的 `VALIDATE_LINK` 消息绕过 CORS
- 缓存键：`link_validation_cache_v2`（分级 TTL），存储在 `localStorage`，由 `src/utils/validationCache.ts` 管理
- 支持文件夹选择验证、音效提醒

### WebDAV 同步关键实现

**CSRF 头兼容性**：只有 Nextcloud 需要 `X-Requested-With: XMLHttpRequest`，其他服务器（如本地 Docker WebDAV）发送此头会返回 400/401。

```typescript
// background/index.ts
function needsCsrfHeader(url: string): boolean {
  return url.includes('remote.php') || url.includes('nextcloud');
}
```

**认证缓存机制**：
- 使用 `chrome.storage.local` 持久化缓存认证类型（Basic/Digest）和 Digest nonce
- 缓存键：`${origin}:${username}`，24 小时过期
- 首次请求时检测认证类型并缓存，后续直接使用缓存
- 401 错误时自动清除缓存并重试
- 相关函数：`loadAuthCache()`, `setCachedAuth()`, `clearCachedAuth()`

**目录缓存机制**：
- 使用 `chrome.storage.local` 持久化缓存已创建的目录路径
- 缓存键：目录路径（如 `https://dav.example.com/bookmarks`），7 天过期
- MKCOL 请求前检查缓存，已确认存在的目录跳过请求
- MKCOL 成功（201 或 405）后缓存目录存在状态
- 相关函数：`loadDirCache()`, `markDirExists()`, `isDirConfirmedExists()`

Background script 处理流程：
1. 前端发送 `WEBDAV_REQUEST` 消息
2. `handleWebDAVRequest()` 优先使用缓存的认证类型，无缓存时检测
3. `executeWebDAVRequest()` 根据 URL 决定是否添加 CSRF 头
4. Digest 认证支持 nonce 缓存和自动重试

### 书签同步功能

- **文件格式**：JSON（完整备份）、HTML（浏览器兼容）、CSV（表格导入）
- **加密选项**：不加密、AES-256-GCM 加密（推荐）、简单 XOR 密码加密
- **加密范围**（仅 JSON 格式）：可选加密 `title`（标题）、`url`（地址）或两者
- 云端文件会添加 `AES:` 或 `XOR:` 头部标识加密类型
- **下载预览**：下载后打开 `SyncDownloadPreview` 对比云端与本地书签差异，支持选择性合并

### i18n 实现

翻译文件位于 `src/i18n/locales/{zh,zh-TW,en,ja,ko}.json`，使用嵌套键如 `t('sync.serverUrl')`。

### 构建输出

- `dist/manifest.json` - 扩展配置（从 `public/manifest.json` 复制）
- `dist/background.js` - Background script（Service Worker）
- `dist/assets/` - JS/CSS 文件
- `dist/logos/` - Logo 图片（从 `public/logos/` 复制）

### 测试脚本

```bash
node scripts/test-nutstore-webdav.js --local     # 本地 Docker WebDAV（Digest 认证）
node scripts/test-nutstore-webdav.js --nutstore  # 坚果云（Basic 认证）
```
