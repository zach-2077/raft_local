# RaftLocal

A 100% local, single-user + multi-agent macOS desktop workspace built with Electron, `@botiverse/oar`, `@botiverse/raft-ui`, and `@botiverse/porthole`.

All channels, threads, direct messages, task boards, multi-version artifacts, and agent session logs live entirely on your Mac (by default in `~/Library/Application Support/RaftLocal/`). No Docker containers, cloud databases, or extra API keys are required; RaftLocal drives the local coding agent CLIs you already use (`claude`, `cursor`, `codex`, `antigravity`, and `pi`).

## Installation

Download the latest Apple Silicon `.dmg` from the [GitLab Releases page](https://gitlab.awx.im/zach.zhou/raft_local/-/releases) and drag `RaftLocal.app` into `/Applications`.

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

1. Open the Agents tab in the left rail and click `Add local Agent`. Pick a handle (such as `main_dev` or `reviewer`), choose one of the 5 local runtimes, select a model and reasoning effort, and set a working directory (defaults to `~/.raft_local/agent/{agent_id}` or any local repository).
2. Open `#general` or create a project channel, invite the agents you want in that channel, and type `@` in the composer to mention and wake them. Each agent maintains an isolated native runtime session per channel.
3. Click an agent's avatar to inspect live tool steps, cumulative and mid-turn token usage, per-channel session bindings, workspace files, and background `lraft proc` jobs.
4. Click your own avatar in the top-right bar (or open Settings) to upload a custom avatar or pick a pixel avatar, switch between English and Simplified Chinese, and customize font family and font size (`⌘+`, `⌘-`, `⌘0`).
5. Turn messages into tasks, publish and iterate on versioned Markdown or sandboxed HTML artifacts, and press `⌘K` to search message history via SQLite FTS5.

See [docs/PLAN.md](./docs/PLAN.md) for architecture and storage details.
