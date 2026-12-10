---
description: RaftLocal project workflow and automatic git commit rules
---

# RaftLocal Agent Guidelines

## Git Commit Policy

1. Commit verified work automatically: whenever a feature, bug fix, refactor, or plan update is complete and passes verification, commit the changes before ending the task instead of leaving a dirty working tree.
2. Group into logical commits: when a change spans multiple layers, split it into focused Conventional Commits (for example `docs`, `feat(core)`, `feat(ui)`, `fix(...)`, `test`) rather than one large mixed commit.
3. When not to commit:
   - Do not commit failing builds, broken typechecks, or half-finished debugging edits.
   - Do not commit pure Q&A turns or exploratory reads where no project files changed.
   - Never commit build outputs (`out/`, `release/`, `node_modules/`).
   - Never run `git push` or destructive git commands unless the user explicitly asks.

## Verification Before Committing

Run these checks from `/Users/zach.zhou/code/zach/raft_local` before committing code changes:

```bash
pnpm check
node node_modules/@botiverse/raft-ui/checks/native-scroll-css.mjs src
pnpm build
```
