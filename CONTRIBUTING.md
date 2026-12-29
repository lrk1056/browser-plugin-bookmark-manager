# 参与贡献

感谢你对懒猫书签管理的关注！欢迎通过 [Issue 模板](.github/ISSUE_TEMPLATE/) 反馈问题，或通过 Pull Request 提交改进。

- GitHub 主仓库（Issue / PR / Release 以这里为准）：https://github.com/lrk1056/browser-plugin-bookmark-manager
- Gitee 同步镜像：https://gitee.com/liurenkui/browser-plugin-bookmark-manager
- 参与讨论前请阅读 [行为准则](CODE_OF_CONDUCT.md)

## 开发环境

需要 Node.js 18+（推荐 22 LTS）与 npm。

```bash
npm ci          # 安装依赖（使用 lockfile 保证版本一致）
npm run dev     # 启动 Vite 开发服务器
```

## 提交前检查

提交 PR 前，请确保以下命令全部通过：

```bash
npm run lint    # ESLint 检查（0 警告）
npm test        # 核心工具、导入导出、链接验证、i18n 与缓存单元测试
npm run build   # TypeScript 类型检查 + 生产构建
```

CI 会在 push 和 PR 时自动运行上述检查。

## 加载扩展

1. 执行 `npm run build` 生成 `dist/` 目录
2. 打开 `chrome://extensions/`，开启「开发者模式」
3. 点击「加载已解压的扩展程序」，选择 `dist` 文件夹

## 代码约定

- TypeScript 严格模式：禁止未使用的变量与参数（`noUnusedLocals`）。
- ES Module 规范：`"type": "module"`，脚本使用 `import` 而非 `require`。
- React Hook 依赖必须完整，`react-hooks/exhaustive-deps` 不允许有警告，不要用 `eslint-disable` 掩盖。
- 新增用户可见文案时，需同步补齐 `src/i18n/locales/` 下全部 5 种语言（zh / zh-TW / en / ja / ko）。

## 提交 PR

1. Fork GitHub 主仓库并创建特性分支（Gitee 镜像不接受 PR）。
2. 保持改动聚焦，附上清晰的提交说明，并按 PR 模板填写检查清单。
3. 如果修改了行为，请补充或更新 `scripts/test-*.mjs` 下的测试。
4. 提交前确认 `npm run lint`、`npm test`、`npm run build` 均通过。
5. 发布新版本时维护者打 `v*` 标签，Release 工作流会自动运行检查并附上 `dist/` 打包产物。

## 报告问题

提交 Issue 时请说明：浏览器与扩展版本、复现步骤、预期行为与实际行为，以及相关的控制台日志。
