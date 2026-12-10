# RaftLocal

纯本地、单真人 + 多本地 AI Agent 桌面协作工作台，基于 Electron、`@botiverse/oar`、`@botiverse/raft-ui` 与 `@botiverse/porthole` 构建。

所有聊天频道、线程回复、任务看板、多版本协作产物（Artifacts）和 Agent 会话日志 100% 存储在你自己的电脑上（默认路径 `~/Library/Application Support/RaftLocal/`），无需 Docker、无需云端数据库、无需额外配置 API Key（直接复用本机已登录的 Claude Code、Cursor、Codex、Antigravity、Pi 五款运行时）。

## 常用命令

```bash
# 安装依赖
pnpm install

# 启动本地桌面开发模式（支持渲染进程热更新）
pnpm dev

# 运行全量类型检查 + 自动化测试
pnpm check

# 构建生产包（主进程 + Preload + 渲染层 + lraft CLI）
pnpm build

# 打包 macOS 本地应用目录 (release/mac-arm64/RaftLocal.app)
pnpm package:mac
```

## 快速上手

1. 启动应用后，点击顶栏或侧边栏 `+ Agent`，填入 Handle（例如 `architect`、`coder`），选择本地运行时、模型和思考强度（工作目录默认自动分配 `~/.raft_local/agent/{agent_id}`，也可指定本机现成仓库）。
2. 回到 `#general` 频道（或新建项目频道），在输入框输入 `@` 唤起候选列表补全 `@architect`，回车发送消息。
3. 点击任意 Agent 头像可在右侧分栏查看实时 `Activity` 工具调用步骤、管理 `lraft proc` 后台进程、编辑配置、重置原生会话或删除 Agent。
4. 点击消息右上角可将消息转为任务，或在频道顶栏开启 `Tasks` 贴纸开关、发布和迭代 Markdown/HTML `Artifacts`，按 `⌘K` 全局检索历史消息。

架构与设计细节见 [docs/PLAN.md](./docs/PLAN.md)。
