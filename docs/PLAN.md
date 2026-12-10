# RaftLocal 架构与实现方案

## 1. 目标与边界

`RaftLocal` 是一个数据 100% 存储在本地电脑、只服务于「你本人 + 你本机多个 AI Agent」的独立 macOS 桌面协作应用（Electron）。界面布局、视觉样式、频道/线程/任务/产物（Artifacts）交互对齐 Raft Desktop。

### 要做的范围
- 基于 `@botiverse/raft-ui@0.116.6` 与 `@botiverse/ricons@0.3.1` 还原 Raft 原版桌面界面（左侧 `AppRail`、二级 `Sidebar`、中间 `ConversationPanel`、底部 `Composer`、右侧可拖拽分栏承载 `ThreadPanel` / `Tasks` / `Artifact` / `ProfilePanel`）。
- 基于 Electron 主进程内置 `node:sqlite`（WAL 模式）与本地 JSONL 事件日志存储全部聊天、任务、产物与 Agent 会话历史，零云端依赖、零 Docker 容器。
- 基于 `@botiverse/oar@0.147.0` 统一驱动本机已登录的 5 款编码 Agent 运行时（`claude`、`cursor`、`codex`、`antigravity`、`pi`），支持按 Agent 配置模型、思考强度与服务档位，工作目录默认自动分配 `~/.raft_local/agent/{agent_id}`。
- 提供多 Agent 同频道/线程协同：通过本地回环桥接服务与注入子进程 `PATH` 的 `lraft` CLI，实现游标增量唤醒、`@mention` 接力、任务创建/认领/回复、产物多版本发布与防死循环熔断。

### 明确不做的范围
- 多真人账号、注册登录鉴权、权限矩阵与访客机制。
- 云端同步及外部基础设施容器（Postgres、Redis、RisingWave、S3/RustFS）。
- 跨服联合频道、Slack/微信外部 IM 桥接、计费订阅系统。

## 2. 环境与前置条件

- 工程路径：`/Users/zach.zhou/code/zach/raft_local`
- 本地数据目录：`~/Library/Application Support/RaftLocal/`（支持通过环境变量 `RAFTLOCAL_USER_DATA` 覆盖，用于开发与测试隔离）
- Node.js：`>=24.0.0`（本机 `v26.5.0`，使用内置 `node:sqlite`）
- 包管理器：`pnpm@10.33.0`
- 核心依赖（锁定版本以防 `0.x` 破坏性更新）：
  - `@botiverse/raft-ui`: `0.116.6`（MIT）
  - `@botiverse/ricons`: `0.3.1`（MIT）
  - `@botiverse/oar`: `0.147.0`（Apache-2.0）
  - `@cursor/sdk`: `1.5.3`（供 Cursor 子进程运行时驱动）
  - `@botiverse/porthole`: `0.24.1`（Apache-2.0）

## 3. 进程模型与数据流

```
┌─────────────────────────── Renderer (React 19 + @botiverse/raft-ui) ───────────────────────────┐
│ AppRail (Chat / Activity / Tasks / Artifacts / Agents / Settings)                              │
│ + Sidebar (#channels, DMs) + ConversationPanel + 右侧分栏 (Thread / Tasks / Artifact / Profile) │
└───────────────────────────────▲─────────────────────────────────────────┬──────────────────────┘
                                │ IPC 推送消息 / Agent 实时步进状态        │ IPC 发送指令
                                │                                         ▼
┌───────────────────────────────┴─────── Preload (window.raftLocal) ──────┴──────────────────────┐
                                │                                         │
┌───────────────────────────────┴──── Electron Main Process (Node 26) ────▼──────────────────────┐
│ 1. WorkspaceDB (SQLite WAL: ~/Library/Application Support/RaftLocal/workspace.sqlite)          │
│ 2. SessionLogs (JSONL: sessions/<agentId>.events.jsonl + artifacts/<id>/v<N>/*)                │
│ 3. WakeRouter (管理游标 last_seen_seq、@mention 解析、消息去重、连续 Agent 接力计数器 <= 4)       │
│ 4. LoopbackBridge (http://127.0.0.1:<ephemeralPort>, 校验一次性 RAFTLOCAL_TOKEN)                │
│ 5. AgentHost (调用 @botiverse/oar 管理 claude / agy / cursor 会话生命周期与登录 Shell PATH)      │
└──────────────┬──────────────────────────────────────────────────────────▲──────────────────────┘
               │ spawn / resume 会话 (注入 RAFTLOCAL_URL, RAFTLOCAL_TOKEN) │ HTTP 调用
               ▼                                                          │
┌────────────────────────────── Local Agent Process (claude / agy / ...) ─┴──────────────────────┐
│ 通过内置 lraft CLI 读写频道、回帖、领任务、发 Artifact (lraft message / task / artifact / proc)  │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 防死循环与防丢消息机制
1. 显式触发唤醒：只有当消息显式 `@handle` 某 Agent、在 DM 中发给该 Agent、指派任务给该 Agent、或对其创建的 Artifact 发表评论时才唤醒对应 Agent。
2. 增量游标投递：按 `(channel_id, actor_id)` 维护 `last_seen_seq`，唤醒提示只投递未读增量及目标会话定位信息，节省上下文 token。
3. 连续接力熔断：统计某频道/线程自真人上次发言后的 `consecutive_agent_turns`，满 4 轮自动暂停后续 Agent 唤醒，并在会话中生成操作卡片（「Agent 已连续讨论 4 轮：继续 4 轮 / 停止」），由真人点击决定是否继续。
4. 双通道回帖兜底：按唤醒轮次 `turn_id` 记录 Agent 是否已调用 `lraft message send` 或 `lraft task reply`。若本轮结束时未调用 CLI 但 `oar` 产出了最终回复文本，主进程自动将该文本作为回复落库；若已调用 CLI，则 `oar` 流只记入该 Agent 的 `Activity` 步骤日志，避免重复气泡。

## 4. 目录结构

```
/Users/zach.zhou/code/zach/raft_local
├── docs/
│   └── PLAN.md
├── scripts/
│   └── build-cli.mjs
├── src/
│   ├── shared/
│   │   ├── models.ts            # 频道、消息、线程、任务、Artifact、Agent、Activity 数据类型
│   │   └── ipc.ts               # Renderer <-> Main 强类型 IPC 契约 (window.raftLocal)
│   ├── cli/
│   │   └── lraft.ts             # 注入给本地 Agent 的命令行工具 (message / channel / task / artifact / proc)
│   ├── main/
│   │   ├── index.ts             # Electron 生命周期入口、单实例锁、服务装配
│   │   ├── window.ts            # BrowserWindow 创建与安全策略
│   │   ├── data-dir.ts          # ~/Library/Application Support/RaftLocal 路径管理
│   │   ├── shell-env.ts         # macOS 登录 Shell PATH 与环境变量同步
│   │   ├── db/
│   │   │   ├── schema.ts        # SQLite 表结构与 FTS5 索引迁移
│   │   │   └── store.ts         # 频道、消息、游标、任务、Artifact、搜索读写封装
│   │   ├── sessions/
│   │   │   └── jsonl-store.ts   # OAR 原始事件流与 Activity 步骤持久化
│   │   ├── agents/
│   │   │   ├── host.ts          # @botiverse/oar 运行时发现、会话启停、中断与续接
│   │   │   ├── proc-manager.ts  # Agent 后台常驻子进程监管 (lraft proc)
│   │   │   └── wake-router.ts   # @mention 解析、增量游标、4 轮熔断、stdout 兜底回帖
│   │   ├── bridge/
│   │   │   └── server.ts        # 127.0.0.1 一次性 Token 鉴权 HTTP 接口 (服务 lraft CLI)
│   │   └── ipc/
│   │       └── register.ts      # ipcMain 处理器注册与实时广播
│   ├── preload/
│   │   └── index.ts             # contextBridge 安全暴露 window.raftLocal
│   └── renderer/
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── styles.css       # Tailwind v4 + @botiverse/raft-ui 样式与字体引入
│           ├── App.tsx          # AppShellRoot 顶层布局组装
│           ├── store/
│           │   └── workspace.ts # Zustand 前端状态同步
│           └── components/
│               ├── RailAndSidebar.tsx
│               ├── ChannelView.tsx
│               ├── ThreadColumn.tsx
│               ├── TasksView.tsx
│               ├── ArtifactColumn.tsx
│               ├── ActivityView.tsx
│               ├── AgentsView.tsx
│               ├── AgentProfileColumn.tsx
│               └── SearchDialog.tsx
├── electron.vite.config.ts
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── tsconfig.web.json
└── vitest.config.ts
```

## 5. SQLite 核心表结构 (`workspace.sqlite`)

1. `agents`：`id, handle, name, avatar_seed, description, runtime_id, model_id, cwd, system_prompt, native_session_id, status, error_text, archived_at, created_at`
2. `channels`：`id, kind ('channel' | 'dm'), slug, name, description, dm_agent_id, announcement_artifact_id, consecutive_agent_turns, archived_at, created_at`
3. `channel_members`：`channel_id, actor_id ('me' | agent_id), last_seen_seq, muted`
4. `messages`：`seq (INTEGER PRIMARY KEY AUTOINCREMENT), id, channel_id, thread_root_id, task_id, author_id, body_md, mentions_json, action_card_json, created_at`
5. `tasks`：`id, channel_id, number, source_message_id, title, description, status ('backlog' | 'todo' | 'in_progress' | 'done' | 'closed'), creator_id, assignee_id, updated_at, created_at`
6. `artifacts`：`id, channel_id, title, kind ('markdown' | 'html'), current_version, created_by, settled, updated_at, created_at`
7. `artifact_versions`：`artifact_id, version, file_path, content_text, note, author_id, created_at`
8. `artifact_comments`：`id, artifact_id, version, author_id, body_md, created_at`
9. `messages_fts`：FTS5 全文检索表，同步索引 `messages.body_md`。

## 6. `lraft` Agent CLI 命令面

- `lraft inbox check`
- `lraft server info [--channels]`
- `lraft channel members --target "#slug"`
- `lraft message read --target "#slug[:threadId]" [--unread] [--limit 30]`
- `lraft message send --target "#slug[:threadId]" [--body "..."] [--mention @handle]`（也支持从 stdin 读取正文）
- `lraft message search <query>`
- `lraft task list [--channel "#slug"]`
- `lraft task create --target "#slug" [--message-id <id>] --title "..." [--assignee @handle]`
- `lraft task update --ref "#slug:#N" [--status in_progress|done|todo|backlog|closed] [--assignee @handle]`
- `lraft task view --ref "#slug:#N"` / `lraft task reply --ref "#slug:#N" [--body "..."]`
- `lraft artifact publish --target "#slug" --title "..." --file <path> [--id <artifactId>] [--note "..."]`
- `lraft artifact comments --id <artifactId>`
- `lraft proc start --name <name> -- <cmd...>` / `lraft proc list` / `lraft proc stop --name <name>`

## 7. 三期实施路线

1. 第一期（核心底座与聊天协同）：Electron + `@botiverse/raft-ui` 桌面壳、SQLite 存储、`@botiverse/oar` 本地运行时驱动、`LoopbackBridge`、`lraft` CLI 注入、频道/线程/DM 聊天、Agent Profile 与实时 `Activity` 步骤流、`WakeRouter` 增量唤醒与 4 轮熔断。
2. 第二期（任务系统与后台进程）：左侧全局 `Tasks` 页（`Mine / All`、列表/看板切换）与频道侧栏 `Tasks` 面板、`#channel:#N` 任务对话流、`lraft task` 与 `lraft proc` 后台进程管理。
3. 第三期（本地 Artifacts、Activity 收件箱与全文搜索）：`lraft artifact publish` 多版本产物、右侧 `@botiverse/porthole` 安全沙箱预览与评论唤醒迭代、左侧 `Activity` 未读聚合收件箱、SQLite FTS5 搜索弹窗。

## 8. 验收标准

- `pnpm check`：TypeScript 类型检查（Node + Web）与 Vitest 单元测试全部通过（覆盖 SQLite 读写与 FTS5、`WakeRouter` 增量游标、4 轮接力熔断、stdout 自动回帖去重、`LoopbackBridge` Token 鉴权与 `lraft` CLI 全链路）。
- `pnpm build`：主进程、Preload、Renderer 与 `lraft` CLI 产物完整构建无报错，Electron 冒烟启动正常。

## 9. 第四期实施计划（日常主力体验打磨）

在第一至三期全部落地的基础上，第四期补齐以下 4 块能力：

### 9.1 实时流式输出与内联工具状态
- `OarAgentHost.runTurn` 增加 `onStreamUpdate` 回调，按 80ms 节流订阅根 Agent 的 `text_delta`、`reasoning`、`tool_call_started` 与 `tool_call_ended` 事件。
- `WakeRouter` 维护活跃回合表 `LiveAgentStream`（按 `channelId`、`threadRootId`、`taskId` 归属），一旦本轮检测到 `lraft message send` 已发正式消息则隐藏流式草稿，避免双气泡。
- 渲染层 `MessageStream` 在对应会话底部实时渲染流式 Markdown 气泡、当前工具动作胶囊与内联「停止」按钮。

### 9.2 截图粘贴、拖拽上传与多模态附件
- SQLite 升级到 `SCHEMA_VERSION = 3`（无损迁移）：为 `messages` 表增加 `attachments_json TEXT NOT NULL DEFAULT '[]'`；附件原文件保存在 `<dataDir>/attachments/` 下。
- 主进程注册受控自定义协议 `raftlocal-media://attachment/<id>`，仅按附件 ID 读取已登记的本地附件文件，兼容开发态 `http://` 与打包态 `file://`。
- `ChatComposer` 接入 `@botiverse/raft-ui` 的 `ComposerAttachments` 与 `ComposerDropOverlay`，支持 `⌘V` 粘贴剪贴板截图、拖拽文件与点击回形针选择文件。
- `OarAgentHost` 在 `session.capabilities.images === true` 时通过 `promptAndWait(..., { images })` 原生投递图片输入，并在唤醒提示词中附带所有附件的本地绝对路径供 CLI 读取。

### 9.3 频道、消息、任务与 Artifacts 编辑删除闭环
- 频道：支持修改频道名称/标识/简介，支持删除自定义公共频道（保护默认 `#general` 与私聊频道）。
- 消息：`MessageItemToolbar` 增加复制全文、编辑本人消息、删除消息动作（自动联动 FTS5 触发器更新全文索引）。
- 任务：`TaskDetailColumn` 与 `lraft task delete` 支持编辑任务标题/描述及删除任务。
- 产物：新增新建产物弹窗（可选 Markdown / HTML 与标题），并在 `ArtifactColumn` 内支持直接在线编辑源码保存为 `v(N+1)` 新版本以及删除产物。

### 9.4 独立 `RaftLocal.app` 打包与 macOS 原生通知
- 主进程在广播快照时同步计算总未读数并更新 macOS Dock 未读角标（`app.dock.setBadge`）。
- 窗口处于后台时，Agent 回复消息、发布产物或运行报错触发 macOS 原生 `Notification`（可在 `Settings` 页开关），点击通知唤醒窗口并跳转到对应频道。
- 完善 `electron-builder.yml`（保留 `node_modules` 子进程可执行结构与 `extraResources` 中的 `lraft` CLI），验证 `pnpm package:mac` 产出的 `release/mac-arm64/RaftLocal.app` 可独立启动运行。
