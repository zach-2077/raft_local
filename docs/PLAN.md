# RaftLocal Architecture and Design

## 1. Goals and Scope

`RaftLocal` is a 100% local macOS Electron desktop workspace designed for one human developer collaborating with multiple local AI coding agents. Its layout, visual language, channels, threads, tasks, and artifacts follow the Raft Design System.

### In Scope
- Desktop shell built on `@botiverse/raft-ui@0.116.6` and `@botiverse/ricons@0.3.1`: top bar, left `AppRail`, channel/DM `Sidebar`, `ConversationPanel`, multimodal `Composer`, and resizable side panels (`ThreadPanel`, `Tasks`, `Artifact`, `ProfilePanel`, `ChannelDetails`).
- Embedded storage powered by Node's built-in `node:sqlite` (WAL mode + FTS5 full-text search) and local JSONL event logs under `~/Library/Application Support/RaftLocal/`, with zero cloud services or Docker containers.
- Unified local agent execution via `@botiverse/oar@0.147.0` across 5 runtimes (`claude`, `cursor`, `codex`, `antigravity`, `pi`), with per-agent model/effort/service-tier settings and configurable per-agent session isolation (`none`, `channel`, or `thread`).
- Multi-agent coordination in shared channels and threads through a loopback HTTP bridge and an injected `lraft` CLI (`message`, `channel`, `task`, `artifact`, `proc`), cursor-based incremental unread delivery, and an automatic 4-turn agent-to-agent loop breaker.

### Out of Scope
- Multi-user accounts, authentication servers, role/permission matrices, or guest access.
- Cloud sync or external infrastructure containers (Postgres, Redis, RisingWave, S3).
- Cross-server federation, external chat bridges (Slack, WeChat), or billing systems.

## 2. Environment and Core Dependencies

- Local data directory: `~/Library/Application Support/RaftLocal/` (overridable via `RAFTLOCAL_USER_DATA` for isolated development and smoke tests)
- Node.js: `>=24.0.0` (uses built-in `node:sqlite`)
- Package manager: `pnpm@10.33.0`
- Pinned core packages:
  - `@botiverse/raft-ui`: `0.116.6` (MIT)
  - `@botiverse/ricons`: `0.3.1` (MIT)
  - `@botiverse/oar`: `0.147.0` (Apache-2.0)
  - `@botiverse/porthole`: `0.24.1` (Apache-2.0)
  - `@cursor/sdk`: `1.5.3` (optional proprietary subprocess driver under Cursor's Terms of Service; skipped automatically if omitted via `pnpm install --no-optional`)

### Relationship to Upstream Raft & Licensing
- `RaftLocal` is heavily inspired by Botiverse's [Raft](https://github.com/botiverse/raft-source) and [Raft Design System](https://github.com/botiverse/raft-design), adopting Raft's workspace layout, channel/thread/task/artifact UX, and CLI-based agent collaboration model.
- Upstream `botiverse/raft-source` (the multi-user server/cloud platform) is source-available under `FSL-1.1-ALv2`. To stay 100% license-compatible under `Apache-2.0`, `RaftLocal` does not copy, fork, or bundle source code from `botiverse/raft-source` and is strictly a single-user local desktop tool rather than a competing commercial service.
- All visual design components, icons, runtime adapters, and artifact sandboxes are consumed through Botiverse's standalone OSI open-source packages (`@botiverse/oar` and `@botiverse/porthole` under `Apache-2.0`; `@botiverse/raft-ui` and `@botiverse/ricons` under `MIT`), paired with `RaftLocal`'s own `node:sqlite` + JSONL local backend, with full credits and upstream notices preserved in `LICENSE` and `NOTICE`.

## 3. Process Model and Data Flow

```
┌─────────────────────────── Renderer (React 19 + @botiverse/raft-ui) ───────────────────────────┐
│ AppRail (Chat / Activity / Tasks / Artifacts / Agents / Settings)                              │
│ + Sidebar (#channels, DMs) + ConversationPanel + Side Panel (Thread / Tasks / Artifact / Agent)│
└───────────────────────────────▲─────────────────────────────────────────┬──────────────────────┘
                                │ IPC push snapshots & live stream deltas │ IPC invoke actions
                                │                                         ▼
┌───────────────────────────────┴─────── Preload (window.raftLocal) ──────┴──────────────────────┐
                                │                                         │
┌───────────────────────────────┴──── Electron Main Process (Node 26) ────▼──────────────────────┐
│ 1. WorkspaceStore (SQLite WAL: ~/Library/Application Support/RaftLocal/workspace.sqlite)       │
│ 2. JsonlSessionStore (sessions/<agentId>.raw.jsonl, <agentId>.steps.jsonl, artifacts/<id>/v<N>)│
│ 3. WakeRouter (scoped queues, last_seen_seq cursors, @mentions, <= 4 turn loop breaker)         │
│ 4. LoopbackBridge (http://127.0.0.1:<ephemeralPort>, per-agent bearer RAFTLOCAL_TOKEN)         │
│ 5. OarAgentHost (@botiverse/oar session pool keyed by (agentId, scopeKey) + login shell PATH)  │
└──────────────┬──────────────────────────────────────────────────────────▲──────────────────────┘
               │ spawn / resume session (injects RAFTLOCAL_BRIDGE_CONFIG) │ HTTP requests
               ▼                                                          │
┌────────────────────────────── Local Agent Process (claude / agy / ...) ─┴──────────────────────┐
│ Uses injected lraft CLI to read/post messages, manage tasks & artifacts, and run background    │
│ processes (lraft message / channel / task / artifact / proc)                                   │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Wake Safety and Delivery Rules
1. Channel membership enforcement: agents only wake in public channels they have been invited to (or in their 1:1 DM), when explicitly `@mentioned`, assigned a task, or commented on an artifact they authored.
2. Configurable per-agent session isolation (`session_isolation` in `'none' | 'channel' | 'thread'`): `OarAgentHost`, `WakeRouter`, and `agent_sessions` bind native runtime sessions and turn queues per `(agent_id, scope_key)` — a single shared session across the workspace (`none`), an isolated session per channel/DM (`channel`, default), or an isolated session per thread (`thread`, enabling concurrent turns across multiple threads/tasks in the same channel while top-level messages share the channel's main session). Every task is backed by a channel root message thread (`tasks.source_message_id`), so task discussions and thread replies share one unified conversation stream and session scope. Changing an agent's isolation level clears and resets its stored session bindings.
3. Incremental cursor delivery: `channel_members` tracks `last_seen_seq` per `(channel_id, actor_id)` so wake prompts deliver unread context plus target thread/task coordinates.
4. Loop breaker: `consecutive_agent_turns` pauses automatic agent-to-agent handoffs after 4 consecutive agent turns without human input and posts an interactive `Continue 4 more turns / Stop` card.
5. Dual-path reply deduplication: if an agent posts via `lraft message send` during a turn, its final stdout is recorded only in `Activity` steps; if it finishes without calling the CLI, `WakeRouter` persists its stdout reply automatically (defaulting to the message's thread in public channels when `replyInThread` is enabled).

## 4. Directory Layout

```
raft_local/
├── build/                       # macOS app icons (icon.svg, icon.png, icon.icns)
├── docs/
│   └── PLAN.md
├── scripts/
│   ├── build-cli.mjs            # Bundles standalone out/cli/lraft executable via esbuild
│   └── ensure-electron.mjs
├── src/
│   ├── shared/
│   │   ├── models.ts            # Shared domain types (Agent, Channel, Message, Task, Artifact, Preferences)
│   │   ├── ipc.ts               # Typed Renderer <-> Main IPC contract (window.raftLocal)
│   │   ├── mentions.ts          # @mention parsing and composer autocomplete ranking
│   │   └── pixel-avatar.ts      # Deterministic 14x14 Raft-style pixel avatar SVG generator
│   ├── cli/
│   │   └── lraft.ts             # Local CLI injected into agent PATH
│   ├── main/
│   │   ├── index.ts             # Electron bootstrap, custom raftlocal-media:// protocol, lifecycle
│   │   ├── window.ts            # BrowserWindow creation, fullscreen inset sync, UI smoke check
│   │   ├── data-dir.ts          # User data directory and agent cwd resolution
│   │   ├── shell-env.ts         # macOS login shell PATH synchronization
│   │   ├── db/
│   │   │   ├── schema.ts        # SQLite schema migrations (v7) and FTS5 triggers
│   │   │   └── store.ts         # Transactional data access layer
│   │   ├── sessions/
│   │   │   └── jsonl-store.ts   # Raw OAR event log storage and full-stream/live token usage folding
│   │   ├── agents/
│   │   │   ├── host.ts          # @botiverse/oar runtime probing and scoped live session pool
│   │   │   ├── proc-manager.ts  # Managed background child processes (lraft proc)
│   │   │   └── wake-router.ts   # Mention routing, live stream tracking, loop breaker
│   │   ├── bridge/
│   │   │   └── server.ts        # Authenticated 127.0.0.1 HTTP server for lraft CLI
│   │   └── ipc/
│   │       └── register.ts      # ipcMain handlers, preferences persistence, macOS notifications
│   ├── preload/
│   │   └── index.ts             # contextBridge exposing window.raftLocal
│   └── renderer/
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── styles.css       # Tailwind v4 + @botiverse/raft-ui styles and frame insets
│           ├── i18n.ts          # Bilingual UI helper (zh / en)
│           ├── App.tsx          # AppShell layout, typography token scaling, keyboard shortcuts
│           ├── store/
│           │   └── workspace.ts # Zustand state and IPC push subscription
│           └── components/
│               ├── ActorAvatar.tsx
│               ├── ChannelView.tsx
│               ├── ChatComposer.tsx
│               ├── Destinations.tsx
│               ├── MarkdownView.tsx
│               ├── MessageStream.tsx
│               ├── Overlays.tsx
│               ├── RaftLocalIcon.tsx
│               ├── RailAndSidebar.tsx
│               ├── RuntimeConfigFields.tsx
│               └── SideColumns.tsx
└── tests/
    └── raft-local.test.ts       # Unit and integration tests (SQLite, WakeRouter, CLI, OAR usage)
```

## 5. Core SQLite Tables (`workspace.sqlite`)

1. `agents`: `id, handle, name, avatar_seed, description, runtime_id, model_id, effort, service_tier, session_isolation, cwd, system_prompt, native_session_id, status, status_detail, archived_at, created_at`
2. `agent_sessions`: `agent_id, scope_key, channel_id, thread_root_id, task_id, native_session_id, updated_at`
3. `channels`: `id, kind ('channel' | 'dm'), slug, name, description, dm_agent_id, announcement_artifact_id, consecutive_agent_turns, archived_at, created_at`
4. `channel_members`: `channel_id, actor_id ('me' | agent_id), last_seen_seq, muted`
5. `messages`: `seq (INTEGER PRIMARY KEY AUTOINCREMENT), id, channel_id, thread_root_id, task_id, author_id, body_md, mentions_json, attachments_json, action_card_json, edited_at, created_at`
6. `attachments`: `id, file_name, mime_type, size_bytes, file_path, created_at`
7. `tasks`: `id, channel_id, number, source_message_id (thread root message id; auto-posted when created standalone), title, description, status ('backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'closed'), creator_id, assignee_id, assignees_json, updated_at, created_at`
8. `artifacts`: `id, channel_id, title, kind ('markdown' | 'html'), current_version, created_by, settled, updated_at, created_at`
9. `artifact_versions`: `artifact_id, version, file_path, content_text, note, author_id, created_at`
10. `artifact_comments`: `id, artifact_id, version, author_id, body_md, created_at`
11. `messages_fts`: FTS5 virtual table indexing `messages.body_md`.

## 6. `lraft` Agent CLI Surface

- `lraft inbox check`
- `lraft server info [--channels]`
- `lraft channel members --target "#slug"`
- `lraft message read --target "#slug[:threadId]" [--unread] [--limit 30]`
- `lraft message send --target "#slug[:threadId]" [--body "..."] [--mention @handle]` (also accepts body via `stdin`)
- `lraft message search <query>`
- `lraft task list [--channel "#slug"]`
- `lraft task create --target "#slug" [--message-id <id>] --title "..." [--assignee @handle]...`
- `lraft task update --ref "#slug:#N" [--status backlog|todo|in_progress|in_review|done|closed] [--assignee @handle|none]...`
- `lraft task delete --ref "#slug:#N"`
- `lraft task view --ref "#slug:#N"` / `lraft task reply --ref "#slug:#N" [--body "..."]`
- `lraft artifact publish --target "#slug" --title "..." --file <path> [--id <artifactId>] [--note "..."]`
- `lraft artifact comments --id <artifactId>`
- `lraft proc start --name <name> -- <cmd...>` / `lraft proc list` / `lraft proc stop --name <name>`

## 7. Verification Gates

Every change is verified against three gates before packaging or release:

1. `pnpm check`: Node and Web TypeScript checks plus the Vitest suite covering SQLite storage, FTS5 search, configurable session isolation (`none` / `channel` / `thread`), `WakeRouter` loop breaking, `LoopbackBridge` authentication, `lraft` CLI execution, and full-stream/live OAR token usage folding.
2. `node node_modules/@botiverse/raft-ui/checks/native-scroll-css.mjs src`: verifies zero native CSS scroll containers violate Raft UI's overlay `ScrollArea` rules.
3. `RAFTLOCAL_SMOKE_EXIT=1`: launches the packaged Electron app against a temporary `RAFTLOCAL_USER_DATA` directory and verifies header alignment, single-scroller thread/activity panels, custom media protocol, mention autocomplete, bilingual UI switching, avatar customization, and typography scaling.
