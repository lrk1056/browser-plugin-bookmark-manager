# 版权与许可声明（NOTICE）

## 项目本体

本项目 `browser-plugin-bookmark-manager`（懒猫书签管理）由 liurenkui 维护，采用 MIT License 发布，详见 [LICENSE](LICENSE)。

## 静态资源来源

以下资源均由项目作者 liurenkui 使用 AI 工具自行生成，并随本项目一并以 MIT License 授权分发，不含第三方版权素材：

- `public/icons/*`：扩展图标（含 `icon.png` 及由 `scripts/copy-icons.js` 从 `public/logos/1.png` 生成的 `icon16.png`、`icon48.png`、`icon128.png`）
- `public/logos/*.png`：18 张可更换扩展图标
- `public/audios/*.mp3`：15 个链接验证提示音效（已由原始 WAV 压缩为单声道 48 kbps MP3，原始 WAV 保留于 Git 历史）

## 第三方依赖许可

运行时打包进入 `dist/` 的第三方库遵循各自原始许可，其版权与许可文本随对应 npm 包一并保留：

| 依赖 | 许可 |
| --- | --- |
| react、react-dom、recharts、blueimp-md5 | MIT |
| lucide-react | ISC |

开发/构建依赖（不随运行时分发）：`@types/*`、`@typescript-eslint/eslint-plugin`、`@vitejs/plugin-react`、`autoprefixer`、`eslint`、`eslint-plugin-react-hooks`、`eslint-plugin-react-refresh`、`postcss`、`tailwindcss`、`vite`（MIT）；`@typescript-eslint/parser`（BSD-2-Clause）；`sharp`、`typescript`（Apache-2.0）。完整依赖树见 `package-lock.json`。

## 第三方服务说明

README / PRIVACY 中提及的坚果云、Nextcloud、WebDAV 仅为可由用户自行配置的外部服务示例，本项目不隶属于这些服务，也不使用其商标作为项目标识。
