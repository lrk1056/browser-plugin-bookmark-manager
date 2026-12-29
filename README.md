# 懒猫书签管理 - Chrome 扩展

[![CI](https://github.com/lrk1056/browser-plugin-bookmark-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/lrk1056/browser-plugin-bookmark-manager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

GitHub 主仓库：https://github.com/lrk1056/browser-plugin-bookmark-manager ｜ Gitee 同步镜像：https://gitee.com/liurenkui/browser-plugin-bookmark-manager

一个功能强大的浏览器书签管理插件，帮助用户清理、整理和备份书签。

## 功能特性

- 📊 **书签统计** - 实时显示书签总数、文件夹数量等统计信息
- 📥 **空文件夹检测** - 快速找出并清理空文件夹
- 🔀 **重复书签检测** - 智能识别重复 URL 的书签（支持精确匹配、忽略参数、标准化三种模式）
- 🗒️ **自动归类整理** - 根据域名自动分类书签到对应文件夹
- 📈 **书签画像分析** - 可视化展示书签分布和增长趋势
- ⚠️ **失效书签扫描** - 批量检测失效链接（支持缓存和断点续传）
- 🔒 **隐私书签** - 密码保护私密书签，验证有效期 30 分钟
- ☁️ **WebDAV 同步** - 支持坚果云、Nextcloud、NAS 等 WebDAV 服务的备份与恢复
- 📤 **导入导出** - 支持书签的导入和导出管理

## 技术栈

- React 18 + TypeScript（严格模式）
- Vite 5
- Tailwind CSS 3.4
- Chrome Extension Manifest V3
- Recharts（图表）
- Lucide React（图标）

## 安装与使用

### 开发环境搭建

```bash
# 安装依赖
npm install

# 启动开发服务
npm run dev

# 构建生产版本
npm run build

# 代码检查
npm run lint

# 运行测试
npm test
```

### Chrome 加载插件

1. 执行 `npm run build` 生成 `dist/` 目录
2. 打开 Chrome 浏览器，访问 `chrome://extensions/`
3. 开启右上角的"开发者模式"
4. 点击"加载已解压的扩展程序"
5. 选择项目的 `dist` 文件夹
6. 点击插件图标即可使用

## 项目结构

```
src/
├── background/       # Service Worker（Manifest V3）
├── components/       # React 组件
├── hooks/            # 自定义 Hooks
├── pages/            # 页面组件
├── styles/           # 样式文件
├── types/            # 类型定义
└── utils/            # 工具函数
```

### 核心 Hooks

- `useBookmarks.ts` - 书签数据管理，封装 chrome.bookmarks API
- `usePrivacyBookmarks.ts` - 隐私书签管理，密码验证和文件夹隐藏
- `useLinkValidator.ts` - 失效链接检测，支持批量检测、断点续传和本地缓存
- `useWebDAVSync.ts` - WebDAV 同步配置、加解密与上传下载

## 使用说明

点击 Chrome 工具栏上的懒猫书签管理图标，即可打开书签管理页面。在页面中可以：

1. **概览统计** - 查看书签整体情况和快速操作入口
2. **书签列表** - 浏览、搜索和管理所有书签
3. **重复书签** - 发现并合并重复的书签链接
4. **空文件夹** - 查找并删除没有内容的空文件夹
5. **失效检测** - 批量扫描失效链接（支持暂停/恢复）
6. **自动归类** - 根据域名自动整理书签到对应文件夹
7. **导入导出** - 管理书签的导入和导出
8. **画像分析** - 可视化展示书签使用情况和分布
9. **隐私书签** - 密码保护私密书签空间
10. **云同步** - 通过 WebDAV 备份与恢复书签

## 安全与隐私

- 书签、配置和同步数据仅保存在浏览器本地 `chrome.storage.local`，链接验证缓存保存在 `localStorage`；项目不包含任何统计、埋点或远程上报。
- 「隐私书签」使用 32 位简单哈希（`simpleHash`）做密码校验，用于防止他人随手查看，**不是加密安全级别**，请勿用它保护高敏感内容。
- WebDAV 服务器密码以明文保存在扩展本地存储中；如启用同步，建议使用专用应用密码，并为同步文件启用 AES-256-GCM 加密。
- 扩展申请 `bookmarks`、`tabs`、`storage` 和 `http://*/*`、`https://*/*` 权限：前三者用于书签读写与配置保存；主机权限仅用于检测 http(s) 书签链接有效性，以及访问用户自行配置的 WebDAV 服务器。扩展页面 CSP 为 `script-src 'self'; object-src 'self'`，且未声明 `web_accessible_resources`。

## 功能截图

以下截图均在 Chrome 中加载 `dist/` 后，逐项点击并使用本机真实书签库触发验证所得（不含账号密码等敏感凭据）。

### 概览与整理

| 概览统计与归类结构 | 书签列表与搜索（`github`） |
| --- | --- |
| ![概览统计](docs/screenshots/01-overview.png) | ![书签列表与搜索](docs/screenshots/03-bookmark-search.png) |

| 重复书签检测（标准化模式） | 空文件夹检测 |
| --- | --- |
| ![重复书签](docs/screenshots/04-duplicates.png) | ![空文件夹](docs/screenshots/05-empty-folders.png) |

| 书签列表完整视图 | 导入导出 |
| --- | --- |
| ![书签列表](docs/screenshots/02-bookmark-list.png) | ![导入导出](docs/screenshots/07-import-export.png) |

### 失效链接检测与缓存

| 扫描参数配置 | 真实扫描结果（15 条链接 / 100%，HTTP 200 与响应耗时） |
| --- | --- |
| ![扫描参数配置](docs/screenshots/06-link-validator-config.png) | ![链接验证结果](docs/screenshots/06-link-validator.png) |

| 验证缓存明细（分级 TTL） | 画像分析 |
| --- | --- |
| ![缓存明细](docs/screenshots/06b-cache-inspector.png) | ![画像分析](docs/screenshots/09-profile-analysis.png) |

### 同步与个性化

| WebDAV 同步 | 隐私书签 |
| --- | --- |
| ![WebDAV 同步](docs/screenshots/08-webdav-sync.png) | ![隐私书签](docs/screenshots/10-privacy.png) |

| 偏好设置（语言 / 主题 / Logo / 提示音） |
| --- |
| ![偏好设置](docs/screenshots/11-preferences.png) |

## 相关文档

- [CONTRIBUTING.md](CONTRIBUTING.md) - 开发环境、代码约定与 PR 流程
- [PRIVACY.md](PRIVACY.md) - 数据存储、权限用途与网络访问说明
- [CHANGELOG.md](CHANGELOG.md) - 版本更新记录
- [architecture-analysis.md](architecture-analysis.md) - 功能与架构分析
- [NOTICE.md](NOTICE.md) - 静态资源来源与第三方依赖许可声明

## 参与贡献

欢迎通过 Issue 反馈问题，或通过 Pull Request 提交改进。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## License

MIT（详见 [LICENSE](LICENSE)）
