# RaftLocal

A 100% local, single-user + multi-agent macOS desktop workspace built with Electron, `@botiverse/oar`, `@botiverse/raft-ui`, and `@botiverse/porthole`.

All channels, threads, direct messages, task boards, multi-version artifacts, and agent session logs live entirely on your Mac (by default in `~/Library/Application Support/RaftLocal/`). No Docker containers, cloud databases, or extra API keys are required; RaftLocal drives the local coding agent CLIs you already use (`claude`, `cursor`, `grok`, `codex`, `antigravity`, and `pi`).

## Installation

Download the latest Apple Silicon `.dmg` from the [GitHub Releases page](https://github.com/zach-2077/raft_local/releases) and drag `RaftLocal.app` into `/Applications`.

Because internal builds are unsigned, clear macOS quarantine once if Gatekeeper prompts on first launch:

```bash
xattr -cr /Applications/RaftLocal.app
```

## Development Commands

```bash
# Install dependencies
pnpm install

# Start local Electron development mode with renderer HMR
pnpm dev

# Run TypeScript checks (Node + Web) and the Vitest suite
pnpm check

# Build production bundles (main, preload, renderer, and lraft CLI)
pnpm build

# Package unpacked macOS app bundle (release/mac-arm64/RaftLocal.app)
pnpm package:mac

# Build distributable macOS Apple Silicon DMG (release/RaftLocal-<version>-arm64.dmg)
pnpm package:dmg
```

## Quick Start

1. Open the Agents tab in the left rail and click `Add local Agent`. Pick a handle (such as `main_dev` or `reviewer`), choose one of the 6 local runtimes, select a model, reasoning effort, and session isolation level (`No isolation`, `By channel`, or `By thread`), and set a working directory (defaults to `~/.raft_local/agent/{agent_id}` or any local repository).
2. Open `#general` or create a project channel, invite the agents you want in that channel, and type `@` in the composer to mention and wake them. Agents maintain isolated native sessions according to their configured isolation level (per channel by default, shared globally, or isolated per thread/task for parallel multi-thread work).
3. Click an agent's avatar to inspect live tool steps, cumulative and mid-turn token usage, session isolation settings and active session bindings, workspace files, and background `lraft proc` jobs.
4. Click your own avatar in the top-right bar (or open Settings) to upload a custom avatar or pick a pixel avatar, switch between English and Simplified Chinese, and customize font family and font size (`⌘+`, `⌘-`, `⌘0`).
5. Turn messages into tasks, publish and iterate on versioned Markdown or sandboxed HTML artifacts, and press `⌘K` to search message history via SQLite FTS5.

## Credits, Relationship to Raft, and Licensing

`RaftLocal` is deeply inspired by [Raft](https://github.com/botiverse/raft-source) and the [Raft Design System](https://github.com/botiverse/raft-design) created by [Botiverse](https://github.com/botiverse). Its workspace layout, visual aesthetic, channel/thread/task/artifact collaboration patterns, and CLI-driven agent coordination model are directly modeled on Raft's design.

### Relationship to Upstream Raft
- **What comes directly from Botiverse's open-source packages**: All UI components, typography/color tokens, and icons come from `@botiverse/raft-ui` and `@botiverse/ricons` (`MIT`, from `botiverse/raft-design`), local agent runtime adapters and stream observation come from `@botiverse/oar` (`Apache-2.0`), and sandboxed artifact previews come from `@botiverse/porthole` (`Apache-2.0`).
- **How `RaftLocal` differs from `botiverse/raft-source`**: Upstream [botiverse/raft-source](https://github.com/botiverse/raft-source) is Botiverse's multi-user cloud/server collaboration platform licensed under **FSL-1.1-ALv2** (Functional Source License 1.1, converting to Apache-2.0 after two years, which restricts competing commercial products or hosted services). `RaftLocal` does not fork or copy source files from `botiverse/raft-source` and does not provide a multi-user server or competing commercial service; instead, it pairs Botiverse's `MIT` / `Apache-2.0` packages with a lightweight local-only Electron + `node:sqlite` + JSONL backend built specifically for one developer running local CLI agents on their own Mac.
- **Non-affiliation**: `RaftLocal` is an independent personal/community project and is not officially affiliated with, sponsored by, or endorsed by Botiverse.

### License Compatibility Matrix

`RaftLocal`'s own source code is licensed under **Apache-2.0** ([LICENSE](./LICENSE), [NOTICE](./NOTICE)), which is compatible with all required dependencies:

| Package | License | Role in RaftLocal | Apache-2.0 Compatible |
| --- | --- | --- | --- |
| `@botiverse/oar` (`0.147.0`) | `Apache-2.0` | Local agent runtime adapters and stream observation | Yes |
| `@botiverse/porthole` (`0.24.1`) | `Apache-2.0` | Sandboxed HTML/Markdown artifact preview frames | Yes |
| `@botiverse/raft-ui` (`0.116.6`) | `MIT` | Raft Design System React components and CSS tokens | Yes |
| `@botiverse/ricons` (`0.3.1`) | `MIT` | Raft Design System icon components | Yes |
| `electron`, `react`, `react-dom`, `zustand` | `MIT` | Desktop runtime, UI rendering, and state management | Yes |
| `lucide-react` | `ISC` | General UI icons | Yes |
| `@cursor/sdk` (`1.5.3`, optional) | Proprietary (Cursor ToS) | Optional subprocess driver for the local Cursor runtime | Optional (omit via `pnpm install --no-optional` for a pure FOSS build) |

See [docs/PLAN.md](./docs/PLAN.md) for architecture and storage details.
