import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntimeRegistry, type Runtime } from "@botiverse/oar";
import { OarAgentHost, type AgentTurnRunner, type TurnRunRequest, type TurnRunResult } from "../src/main/agents/host";
import { JsonlSessionStore } from "../src/main/sessions/jsonl-store";
import { ProcManager } from "../src/main/agents/proc-manager";
import { MAX_CONSECUTIVE_AGENT_TURNS, WakeRouter } from "../src/main/agents/wake-router";
import { LoopbackBridge } from "../src/main/bridge/server";
import { resolveAgentCwd } from "../src/main/data-dir";
import { extractMentions, WorkspaceStore } from "../src/main/db/store";
import { loadPreferences, savePreferences } from "../src/main/ipc/register";
import { mergeShellEnvironment, parseShellEnvironment } from "../src/main/shell-env";
import { detectMentionTrigger, filterMentionAgents } from "../src/shared/mentions";
import {
  createPixelAvatarCandidates,
  generatePixelAvatarSvg,
  getPixelAvatarDataUri,
} from "../src/shared/pixel-avatar";
import React from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_AGENT_CWD_TEMPLATE,
  resolveAgentSessionScopeKey,
  type AgentProfile,
  type ChannelInfo,
  type ChatMessage,
  type RuntimeAvailability,
  type RuntimeModelCatalog,
} from "../src/shared/models";
import { useCreateTaskFormState } from "../src/renderer/src/components/create-task-state";
import { MarkdownView } from "../src/renderer/src/components/MarkdownView";
import {
  filterTasksByAssignee,
  resolveTaskAssigneeFilter,
  summarizeTaskAssigneeCounts,
} from "../src/shared/task-filters";

const execFileAsync = promisify(execFile);
const CLI_PATH = resolve("out/cli/lraft");

class FakeTurnRunner implements AgentTurnRunner {
  readonly calls: TurnRunRequest[] = [];
  readonly #tempDir: string;
  handler: (req: TurnRunRequest) => Promise<TurnRunResult>;

  constructor(
    tempDir: string,
    handler?: (req: TurnRunRequest) => Promise<TurnRunResult>,
  ) {
    this.#tempDir = tempDir;
    this.handler =
      handler ??
      (async () => ({
        text: "Default reply",
        aborted: false,
        error: null,
      }));
  }

  async listRuntimes(): Promise<RuntimeAvailability[]> {
    return [{ id: "claude", label: "Claude Code", available: true, detail: "test" }];
  }

  async listModels(runtimeId: string): Promise<RuntimeModelCatalog> {
    return { runtimeId, status: "ok", detail: null, models: [] };
  }

  writeAgentBridgeFile(params: {
    agentId: string;
    scopeKey?: string;
    channelId?: string;
    threadRootId?: string | null;
    taskId?: string | null;
    turnId: string | null;
    bridgeUrl: string;
    bridgeToken: string;
  }): string {
    const safeScope = (params.scopeKey ?? "global").replace(/[^a-zA-Z0-9_-]+/g, "_");
    const p = join(this.#tempDir, `${params.agentId}__${safeScope}.bridge.json`);
    writeFileSync(
      p,
      JSON.stringify({
        url: params.bridgeUrl,
        token: params.bridgeToken,
        agentId: params.agentId,
        scopeKey: params.scopeKey ?? "global",
        channelId: params.channelId ?? null,
        threadRootId: params.threadRootId ?? null,
        taskId: params.taskId ?? null,
        turnId: params.turnId,
      }),
      "utf8",
    );
    return p;
  }

  async runTurn(req: TurnRunRequest): Promise<TurnRunResult> {
    this.calls.push(req);
    return this.handler(req);
  }

  async stopAgent(): Promise<void> {}
  async reconfigureAgent(): Promise<void> {}
  async removeAgent(): Promise<void> {}
  async resetSession(): Promise<void> {}
  async disposeAll(): Promise<void> {}
}

describe("RaftLocal core storage, wake router, and CLI bridge", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn?.();
    }
  });

  function createTempWorkspace() {
    const dir = mkdtempSync(join(tmpdir(), "raftlocal-test-"));
    const store = new WorkspaceStore(
      join(dir, "workspace.sqlite"),
      join(dir, "artifacts"),
      join(dir, "agent"),
    );
    cleanups.push(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    });
    return { dir, store };
  }

  it("parses @mentions while ignoring fenced code blocks", () => {
    const text = "Hey @Architect and @coder_1, check:\n```\n@ignored_inside_code\n```\nAlso (@Reviewer)";
    expect(extractMentions(text)).toEqual(["architect", "coder_1", "reviewer"]);
  });

  it("detects composer @mention triggers before caret and filters/ranks matching agents", () => {
    expect(detectMentionTrigger("@")).toEqual({ marker: "@", query: "", start: 0 });
    expect(detectMentionTrigger("hello @te")).toEqual({ marker: "@", query: "te", start: 6 });
    expect(detectMentionTrigger("帮我看看@arch")).toEqual({ marker: "@", query: "arch", start: 4 });
    expect(detectMentionTrigger("zach@example.com")).toBeNull();
    expect(detectMentionTrigger("hello @test next")).toBeNull();

    const sampleAgents: AgentProfile[] = [
      {
        id: "ag_1",
        handle: "tester",
        name: "QA Reviewer",
        avatarSeed: "tester",
        description: "",
        runtimeId: "claude",
        modelId: null,
        effort: null,
        serviceTier: null,
        sessionIsolation: "channel",
        cwd: "/tmp",
        systemPrompt: "",
        nativeSessionId: null,
        status: "idle",
        statusDetail: null,
        archivedAt: null,
        createdAt: 1,
      },
      {
        id: "ag_2",
        handle: "architect",
        name: "Test Lead",
        avatarSeed: "architect",
        description: "",
        runtimeId: "antigravity",
        modelId: null,
        effort: null,
        serviceTier: null,
        sessionIsolation: "channel",
        cwd: "/tmp",
        systemPrompt: "",
        nativeSessionId: null,
        status: "idle",
        statusDetail: null,
        archivedAt: null,
        createdAt: 2,
      },
    ];

    expect(filterMentionAgents(sampleAgents, "").map((a) => a.handle)).toEqual([
      "tester",
      "architect",
    ]);
    // "test" matches handle prefix on @tester first, then displayName prefix on @architect ("Test Lead")
    expect(filterMentionAgents(sampleAgents, "test").map((a) => a.handle)).toEqual([
      "tester",
      "architect",
    ]);
    expect(filterMentionAgents(sampleAgents, "anti").map((a) => a.handle)).toEqual([
      "architect",
    ]);
  });

  it("parses and merges macOS login shell environment safely", () => {
    const raw =
      "nvm noisy banner\n__raftlocal_shell_env__\0PATH=/opt/homebrew/bin:/usr/bin\0ANTHROPIC_BASE_URL=https://example.test\0PWD=/wrong\0ELECTRON_RUN_AS_NODE=1\0__raftlocal_shell_env__\nbye";
    const parsed = parseShellEnvironment(raw);
    expect(parsed["ANTHROPIC_BASE_URL"]).toBe("https://example.test");

    const target: NodeJS.ProcessEnv = {
      PATH: "/usr/local/bin:/usr/bin",
      ELECTRON_IS_DEV: "1",
      RAFTLOCAL_USER_DATA: "/custom",
    };
    mergeShellEnvironment(target, parsed);
    expect(target["ANTHROPIC_BASE_URL"]).toBe("https://example.test");
    expect(target["PWD"]).toBeUndefined();
    expect(target["ELECTRON_RUN_AS_NODE"]).toBeUndefined();
    expect(target["PATH"]).toBe("/opt/homebrew/bin:/usr/bin:/usr/local/bin");
  });

  it("manages channels, unread cursors, tasks, multi-version artifacts, and FTS5 search", () => {
    const { store } = createTempWorkspace();

    const channels = store.listChannels();
    expect(channels.some((c) => c.slug === "general")).toBe(true);
    const general = store.getChannelBySlug("general")!;

    const coder = store.createAgent({
      handle: "coder",
      name: "Coder",
      runtimeId: "claude",
      modelId: "sonnet",
      effort: "high",
      serviceTier: "fast",
      cwd: "/tmp",
      description: "Writes clean TypeScript",
    });
    expect(coder.modelId).toBe("sonnet");
    expect(coder.effort).toBe("high");
    expect(coder.serviceTier).toBe("fast");

    const updatedCoder = store.updateAgent({
      id: coder.id,
      effort: "max",
    });
    expect(updatedCoder.effort).toBe("max");

    const msg1 = store.appendMessage({
      channelId: general.id,
      authorId: coder.id,
      bodyMd: "已完成本地 SQLite 全文索引模块 @me",
    });

    const chAfter = store.getChannel(general.id)!;
    expect(chAfter.unreadCount).toBe(1);
    expect(chAfter.mentionCount).toBe(1);

    // Search via FTS5 / Chinese keyword
    const hits = store.searchMessages("全文索引");
    expect(hits.length).toBe(1);
    expect(hits[0]?.messageId).toBe(msg1.id);

    // Task linked to source message
    const task = store.createTask({
      channelId: general.id,
      title: "补齐单元测试",
      sourceMessageId: msg1.id,
      assigneeId: coder.id,
    });
    expect(task.ref).toBe("#general:#1");
    expect(store.getMessage(msg1.id)?.linkedTasks[0]?.ref).toBe("#general:#1");

    // Multi-version artifact written to disk
    const v1 = store.publishArtifact({
      channelId: general.id,
      title: "Architecture Preview",
      kind: "html",
      contentText: "<h1>Version 1</h1>",
      authorId: coder.id,
    });
    expect(v1.currentVersion).toBe(1);
    expect(existsSync(v1.versions[0]!.filePath)).toBe(true);

    const v2 = store.publishArtifact({
      channelId: general.id,
      artifactId: v1.id,
      title: "Architecture Preview",
      kind: "html",
      contentText: "<h1>Version 2</h1>",
      note: "Updated header",
      authorId: coder.id,
    });
    expect(v2.currentVersion).toBe(2);
    expect(v2.versions).toHaveLength(2);
  });

  it("updates agent handle/config and cleanly deletes agents while preserving public history and freeing handle", () => {
    const { store } = createTempWorkspace();
    const general = store.getChannelBySlug("general")!;

    const testAgent = store.createAgent({
      handle: "test",
      name: "Test Bot",
      runtimeId: "antigravity",
      cwd: "/tmp",
    });
    expect(store.listChannels().some((c) => c.slug === "dm-test")).toBe(true);
    expect(store.getChannel(general.id)?.memberIds).toContain(testAgent.id);

    // Rename handle + runtime + model + effort
    const renamed = store.updateAgent({
      id: testAgent.id,
      handle: "architect",
      name: "System Architect",
      runtimeId: "claude",
      modelId: "opus",
      effort: "high",
      serviceTier: "fast",
      cwd: "/tmp/project",
      systemPrompt: "Review carefully",
    });
    expect(renamed.handle).toBe("architect");
    expect(renamed.name).toBe("System Architect");
    expect(renamed.runtimeId).toBe("claude");
    expect(renamed.modelId).toBe("opus");
    expect(renamed.effort).toBe("high");
    expect(store.listChannels().some((c) => c.slug === "dm-architect")).toBe(true);
    expect(store.listChannels().some((c) => c.slug === "dm-test")).toBe(false);

    // Post public message, DM message, and assign task
    const pubMsg = store.appendMessage({
      channelId: general.id,
      authorId: renamed.id,
      bodyMd: "Architecture review complete",
    });
    const dmCh = store.openDm(renamed.id);
    store.appendMessage({
      channelId: dmCh.id,
      authorId: renamed.id,
      bodyMd: "Private DM note",
    });
    const task = store.createTask({
      channelId: general.id,
      title: "Follow up on ADR",
      assigneeId: renamed.id,
      creatorId: renamed.id,
    });

    // Delete agent completely
    store.deleteAgent(renamed.id);

    expect(store.listAgents()).toHaveLength(0);
    expect(store.getAgent("architect")).toBeNull();
    expect(store.listChannels().some((c) => c.kind === "dm")).toBe(false);
    expect(store.getChannel(general.id)?.memberIds).not.toContain(renamed.id);
    expect(store.getTask(task.id)?.assigneeId).toBeNull();
    expect(store.getTask(task.id)?.creatorId).toBe("@architect");
    expect(store.getMessage(pubMsg.id)?.authorId).toBe("@architect");

    // Freed handle @architect can be created again without constraint collision
    const recreated = store.createAgent({
      handle: "architect",
      name: "New Architect",
      runtimeId: "pi",
    });
    expect(recreated.handle).toBe("architect");
    expect(recreated.id).not.toBe(renamed.id);
    expect(recreated.cwd).toContain(`/agent/${recreated.id}`);
    expect(existsSync(recreated.cwd)).toBe(true);

    // Production default without test override resolves to ~/.raft_local/agent/{agent_id}
    const prodDefault = resolveAgentCwd(DEFAULT_AGENT_CWD_TEMPLATE, "ag_demo123");
    expect(prodDefault.cwd).toBe(join(homedir(), ".raft_local", "agent", "ag_demo123"));
    expect(prodDefault.ensureExists).toBe(true);
  });

  it("wakes mentioned agents, deduplicates CLI vs stdout replies, and trips 4-turn loop breaker", async () => {
    const { dir, store } = createTempWorkspace();
    const general = store.getChannelBySlug("general")!;

    const alpha = store.createAgent({
      handle: "alpha",
      name: "Alpha",
      runtimeId: "claude",
      cwd: dir,
    });
    const beta = store.createAgent({
      handle: "beta",
      name: "Beta",
      runtimeId: "agy",
      cwd: dir,
    });

    const addedMessages: ChatMessage[] = [];
    const runner = new FakeTurnRunner(dir);
    const router = new WakeRouter({
      store,
      runner,
      callbacks: {
        onMessageAdded: (m) => addedMessages.push(m),
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
      },
    });
    router.configureBridge({
      bridgeUrl: "http://127.0.0.1:9999",
      bridgeToken: "tok",
      cliBinDir: dir,
      cliBinPath: CLI_PATH,
    });

    // 1) Dual-channel dedup: if turn replied via CLI, stdout fallback must NOT post a second bubble
    runner.handler = async (req) => {
      router.markTurnRepliedViaCli(req.turnId);
      const turnCtx = router.getTurnThreadContext(req.turnId);
      store.appendMessage({
        channelId: general.id,
        authorId: req.agent.id,
        threadRootId: turnCtx?.threadRootId ?? null,
        bodyMd: "Reply sent via lraft CLI",
      });
      return { text: "Duplicate stdout summary that should be suppressed", aborted: false, error: null };
    };

    const humanMsg1 = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Hello @alpha please check",
    });
    router.handleMessagePosted(humanMsg1);
    await router.drain();

    // Channel @mentions default to replying inside the triggering message's thread
    const threadMsgsAfterDedup = store.listMessages(general.id, {
      threadRootId: humanMsg1.id,
    });
    expect(threadMsgsAfterDedup.filter((m) => m.authorId === alpha.id)).toHaveLength(1);
    expect(threadMsgsAfterDedup[threadMsgsAfterDedup.length - 1]?.bodyMd).toBe(
      "Reply sent via lraft CLI",
    );
    expect(store.getMessage(humanMsg1.id)?.replyCount).toBe(1);
    expect(store.getMessage(humanMsg1.id)?.recentReplies[0]?.preview).toBe(
      "Reply sent via lraft CLI",
    );

    // 2) Ping-pong loop breaker: alpha <-> beta endlessly mentioning each other inside the thread
    runner.handler = async (req) => {
      const otherHandle = req.agent.id === alpha.id ? "beta" : "alpha";
      return {
        text: `Ping back to @${otherHandle}`,
        aborted: false,
        error: null,
      };
    };

    const humanKickoff = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Start debate @alpha",
    });
    router.handleMessagePosted(humanKickoff);

    // Wait across chained microtasks until queue settles
    for (let i = 0; i < 12; i++) {
      await router.drain();
      await new Promise((r) => setTimeout(r, 10));
    }

    const allThreadMsgs = store.listMessages(general.id, {
      threadRootId: humanKickoff.id,
    });
    const breakerMsg = allThreadMsgs.find((m) => m.actionCard?.kind === "loop_breaker");
    expect(breakerMsg).toBeDefined();
    expect(breakerMsg?.threadRootId).toBe(humanKickoff.id);
    expect(store.getChannel(general.id)?.consecutiveAgentTurns).toBe(
      MAX_CONSECUTIVE_AGENT_TURNS,
    );

    // 3) Approving "continue" on the loop breaker resets counter and runs one more turn in the same thread
    runner.handler = async () => ({
      text: "Final consensus reached, no further mentions.",
      aborted: false,
      error: null,
    });
    router.resolveLoopBreaker(breakerMsg!.id, "continue");
    for (let i = 0; i < 5; i++) {
      await router.drain();
      await new Promise((r) => setTimeout(r, 10));
    }

    const afterContinue = store.listMessages(general.id, {
      threadRootId: humanKickoff.id,
    });
    expect(
      afterContinue.some((m) => m.bodyMd.includes("Final consensus reached")),
    ).toBe(true);
  });

  it("executes real compiled lraft CLI commands end-to-end over LoopbackBridge", async () => {
    const { dir, store } = createTempWorkspace();
    const coder = store.createAgent({
      handle: "coder",
      name: "Coder",
      runtimeId: "claude",
      cwd: dir,
    });

    const runner = new FakeTurnRunner(dir, async () => ({
      text: "",
      aborted: false,
      error: null,
    }));
    const procManager = new ProcManager(() => {});
    const router = new WakeRouter({
      store,
      runner,
      callbacks: {
        onMessageAdded: () => {},
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
      },
    });
    const deletedArtifactIds: string[] = [];
    const bridge = new LoopbackBridge({
      store,
      wakeRouter: router,
      procManager,
      callbacks: {
        onMessageAdded: () => {},
        onTaskUpdated: () => {},
        onArtifactUpdated: () => {},
        onArtifactDeleted: (artifactId) => {
          deletedArtifactIds.push(artifactId);
        },
      },
    });
    const { url, token } = await bridge.start();
    cleanups.push(async () => {
      procManager.disposeAll();
      await bridge.stop();
    });

    const bridgeFile = runner.writeAgentBridgeFile({
      agentId: coder.id,
      turnId: "turn_cli_e2e",
      bridgeUrl: url,
      bridgeToken: token,
    });

    // Unauthorized token check
    const badBridgeFile = join(dir, "bad.bridge.json");
    writeFileSync(
      badBridgeFile,
      JSON.stringify({ url, token: "wrong-token", agentId: coder.id }),
      "utf8",
    );
    await expect(
      execFileAsync(CLI_PATH, ["--bridge", badBridgeFile, "server", "info"]),
    ).rejects.toThrow();

    // 1. server info
    const infoRes = await execFileAsync(CLI_PATH, ["--bridge", bridgeFile, "server", "info"]);
    expect(infoRes.stdout).toContain("#general");
    expect(infoRes.stdout).toContain("@coder");

    // 2. message send & read
    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "message",
      "send",
      "--target",
      "#general",
      "--body",
      "Hello from compiled lraft CLI!",
    ]);
    const readRes = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "message",
      "read",
      "--target",
      "#general",
    ]);
    expect(readRes.stdout).toContain("Hello from compiled lraft CLI!");

    // 3. task create & update
    const taskCreate = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "create",
      "--target",
      "#general",
      "--title",
      "Implement SQLite WAL",
    ]);
    expect(taskCreate.stdout).toContain("#general:#1");

    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "update",
      "--ref",
      "#general:#1",
      "--status",
      "done",
    ]);
    expect(store.getTask("#general:#1")?.status).toBe("done");

    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "delete",
      "--ref",
      "#general:#1",
    ]);
    expect(store.getTask("#general:#1")).toBeNull();

    // 4. artifact publish / list / delete
    const htmlFile = join(dir, "demo.html");
    writeFileSync(htmlFile, "<!doctype html><h1>Local Porthole Demo</h1>", "utf8");
    const artPub = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "artifact",
      "publish",
      "--target",
      "#general",
      "--title",
      "Demo Card",
      "--file",
      htmlFile,
      "--note",
      "Initial HTML card",
    ]);
    expect(artPub.stdout).toContain("v1");
    expect(store.listArtifacts()).toHaveLength(1);
    const publishedArt = store.listArtifacts()[0]!;
    expect(
      store
        .getActivityFeed()
        .some((entry) => entry.kind === "artifact_update" && entry.artifactId === publishedArt.id),
    ).toBe(true);

    const artList = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "artifact",
      "list",
      "--channel",
      "#general",
    ]);
    expect(artList.stdout).toContain(publishedArt.id);
    expect(artList.stdout).toContain("Demo Card");

    const artDel = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "artifact",
      "delete",
      "--id",
      publishedArt.id,
    ]);
    expect(artDel.stdout).toContain(`Deleted artifact ${publishedArt.id}`);
    expect(store.listArtifacts()).toHaveLength(0);
    expect(deletedArtifactIds).toEqual([publishedArt.id]);
    expect(
      store
        .getActivityFeed()
        .some((entry) => entry.artifactId === publishedArt.id),
    ).toBe(false);

    await expect(
      execFileAsync(CLI_PATH, [
        "--bridge",
        bridgeFile,
        "artifact",
        "delete",
        "--id",
        publishedArt.id,
      ]),
    ).rejects.toThrow();

    // 5. proc start / list / stop
    const procStart = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "proc",
      "start",
      "--name",
      "sleeper",
      "--",
      "sleep 20",
    ]);
    expect(procStart.stdout).toContain('Started background job "sleeper"');

    const procList = await execFileAsync(CLI_PATH, ["--bridge", bridgeFile, "proc", "list"]);
    expect(procList.stdout).toContain("sleeper");

    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "proc",
      "stop",
      "--name",
      "sleeper",
    ]);
    expect(procManager.list()[0]?.status).toBe("stopped");
  });

  it(
    "probes local OAR runtimes installed on this machine",
    async () => {
      const { dir, store } = createTempWorkspace();
      const jsonl = new JsonlSessionStore(join(dir, "sessions"));
      const host = new OarAgentHost({
        store,
        jsonl,
        sessionsDir: join(dir, "sessions"),
        callbacks: {
          onAgentUpdated: () => {},
          onAgentStep: () => {},
        },
      });
      cleanups.push(() => host.disposeAll());

      const runtimes = await host.listRuntimes();
      expect(runtimes.map((r) => r.id)).toEqual([
        "claude",
        "cursor",
        "grok",
        "codex",
        "antigravity",
        "pi",
      ]);

      const [claudeCatalog, cursorCatalog, grokCatalog, piCatalog] = await Promise.all([
        host.listModels("claude"),
        host.listModels("cursor"),
        host.listModels("grok"),
        host.listModels("pi"),
      ]);
      expect(["ok", "unauthenticated", "unavailable"]).toContain(claudeCatalog.status);
      expect(["ok", "unauthenticated", "unavailable"]).toContain(cursorCatalog.status);
      expect(["ok", "unauthenticated", "unavailable"]).toContain(grokCatalog.status);
      expect(piCatalog.status).toBe("ok");
      expect(piCatalog.models.length).toBeGreaterThan(0);
    },
    20_000,
  );

  it("streams live text/tool deltas, forwards image attachments to turns, and supports channel/message/artifact lifecycle", async () => {
    const { dir, store } = createTempWorkspace();

    // 1. Custom channel rename & delete (+ #general guard)
    expect(() => store.deleteChannel("ch_general")).toThrow();
    const customCh = store.createChannel({
      slug: "ui-polish",
      name: "ui-polish",
      description: "Frontend design",
    });
    const renamedCh = store.updateChannel({
      channelId: customCh.id,
      slug: "desktop-ui",
      description: "RaftLocal UI polish",
    });
    expect(renamedCh.slug).toBe("desktop-ui");
    expect(renamedCh.description).toBe("RaftLocal UI polish");

    // 2. Save image & file attachments + message edit & delete syncing FTS5
    const imgAtt = store.saveAttachment({
      fileName: "screenshot.png",
      mimeType: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    expect(imgAtt.isImage).toBe(true);
    expect(imgAtt.mediaUrl).toBe(`raftlocal-media://attachment/${imgAtt.id}`);
    expect(existsSync(imgAtt.filePath)).toBe(true);

    const coder = store.createAgent({
      handle: "coder",
      name: "Coder",
      runtimeId: "claude",
    });

    let observedMidTurnStreams = 0;
    let observedStreamingText = "";
    let observedActiveTool = "";

    const runner = new FakeTurnRunner(dir, async (req) => {
      req.onStreamDelta?.({
        toolTitle: "Reading file",
        toolDetail: "src/App.tsx",
      });
      req.onStreamDelta?.({
        textDelta: "Checking the screenshot ",
      });
      req.onStreamDelta?.({
        textDelta: "and fixing layout.",
      });
      const active = router.getLiveStreams();
      observedMidTurnStreams = active.length;
      observedStreamingText = active[0]?.streamingText ?? "";
      observedActiveTool = active[0]?.activeToolTitle ?? "";
      return {
        text: "Checking the screenshot and fixing layout.",
        aborted: false,
        error: null,
      };
    });

    const router = new WakeRouter({
      store,
      runner,
      callbacks: {
        onMessageAdded: () => {},
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
        onLiveStreamsChanged: () => {},
      },
    });
    router.configureBridge({
      bridgeUrl: "http://127.0.0.1:9999",
      bridgeToken: "tok",
      cliBinDir: dir,
      cliBinPath: CLI_PATH,
    });

    // Before @coder is invited to #desktop-ui, mentioning @coder must neither auto-add nor wake @coder
    const uninvitedMsg = store.appendMessage({
      channelId: renamedCh.id,
      authorId: "me",
      bodyMd: "Should not wake uninvited @coder",
    });
    expect(store.getChannel(renamedCh.id)?.memberIds).toEqual(["me"]);
    const uninvitedTask = store.createTask({
      channelId: renamedCh.id,
      title: "Uninvited assignee ignored",
      assigneeId: coder.id,
    });
    expect(uninvitedTask.assigneeId).toBeNull();
    router.handleMessagePosted(uninvitedMsg);
    router.handleTaskAssigned(uninvitedTask, "me");
    await router.drain();
    expect(runner.calls).toHaveLength(0);

    // Invite @coder to #desktop-ui; now @coder wakes and streams properly
    const withCoder = store.setChannelMembers(renamedCh.id, [coder.id]);
    expect(withCoder.memberIds).toContain(coder.id);

    const msgWithImg = store.appendMessage({
      channelId: renamedCh.id,
      authorId: "me",
      bodyMd: "Look at this UI bug @coder",
      attachments: [imgAtt],
    });
    expect(msgWithImg.attachments).toHaveLength(1);

    router.handleMessagePosted(msgWithImg);
    await router.drain();

    expect(observedMidTurnStreams).toBe(1);
    expect(observedActiveTool).toBe("Reading file");
    expect(observedStreamingText).toBe("Checking the screenshot and fixing layout.");
    expect(router.getLiveStreams()).toHaveLength(0);
    expect(runner.calls[0]?.images).toEqual([
      { path: imgAtt.filePath, mediaType: "image/png" },
    ]);
    expect(runner.calls[0]?.prompt).toContain(imgAtt.filePath);
    expect(runner.calls[0]?.prompt).toContain(`#desktop-ui:${msgWithImg.id}`);
    expect(store.getMessage(msgWithImg.id)?.replyCount).toBe(1);

    // Edit message updates editedAt and FTS5 index
    const edited = store.updateMessage({
      messageId: msgWithImg.id,
      bodyMd: "Updated distinctive keyword xylophone @coder",
    });
    expect(edited.editedAt).not.toBeNull();
    expect(store.searchMessages("xylophone")).toHaveLength(1);

    // Delete message removes it from FTS5 index
    store.deleteMessage(edited.id);
    expect(store.searchMessages("xylophone")).toHaveLength(0);

    // Artifact delete cleans up disk folder
    const art = store.publishArtifact({
      channelId: renamedCh.id,
      title: "Temp Preview",
      kind: "html",
      contentText: "<p>hello</p>",
    });
    const artFile = art.versions[0]!.filePath;
    expect(existsSync(artFile)).toBe(true);
    const deletedArt = store.deleteArtifact(art.id);
    expect(deletedArt?.id).toBe(art.id);
    expect(store.deleteArtifact(art.id)).toBeNull();
    expect(store.getArtifact(art.id)).toBeNull();
    expect(existsSync(artFile)).toBe(false);

    // Delete custom channel cascades remaining messages
    store.deleteChannel(renamedCh.id);
    expect(store.getChannel(renamedCh.id)).toBeNull();

    // Workspace preferences persist desktopNotifications + language ("zh" | "en") + replyInThread + user profile
    const prefsPath = join(dir, "preferences.json");
    expect(loadPreferences(prefsPath)).toEqual({
      desktopNotifications: true,
      language: "zh",
      replyInThread: true,
      userName: "",
      userAvatarSeed: null,
      userAvatarImageUrl: null,
      fontFamily: "system",
      fontSize: 14,
    });
    savePreferences(prefsPath, {
      desktopNotifications: false,
      language: "en",
      replyInThread: false,
      userName: "",
      userAvatarSeed: null,
      userAvatarImageUrl: null,
      fontFamily: "modern",
      fontSize: 16,
    });
    expect(loadPreferences(prefsPath)).toEqual({
      desktopNotifications: false,
      language: "en",
      replyInThread: false,
      userName: "",
      userAvatarSeed: null,
      userAvatarImageUrl: null,
      fontFamily: "modern",
      fontSize: 16,
    });
  });

  it("isolates agent native sessions per channel and generates deterministic pixel avatars", async () => {
    const { dir, store } = createTempWorkspace();
    const general = store.getChannelBySlug("general")!;
    const backendCh = store.createChannel({
      slug: "backend-api",
      name: "backend-api",
    });

    const bot = store.createAgent({
      handle: "pixelbot",
      name: "Pixel Bot",
      avatarSeed: "pixelbot-custom-seed-1",
      runtimeId: "claude",
    });
    expect(bot.avatarSeed).toBe("pixelbot-custom-seed-1");

    const rerolled = store.updateAgent({
      id: bot.id,
      avatarSeed: "pixelbot-custom-seed-2",
    });
    expect(rerolled.avatarSeed).toBe("pixelbot-custom-seed-2");

    // Deterministic SVG & data URI generation
    const svgA1 = generatePixelAvatarSvg("pixelbot-custom-seed-2");
    const svgA2 = generatePixelAvatarSvg("pixelbot-custom-seed-2");
    const svgB = generatePixelAvatarSvg("completely-different-bot");
    expect(svgA1).toBe(svgA2);
    expect(svgA1).toContain('viewBox="0 0 14 14"');
    expect(svgA1).not.toBe(svgB);
    expect(getPixelAvatarDataUri("pixelbot-custom-seed-2")).toMatch(
      /^data:image\/svg\+xml;utf8,/,
    );
    expect(createPixelAvatarCandidates("pixelbot", 6)).toHaveLength(6);

    // Per-channel native session isolation in SQLite
    store.setChannelMembers(backendCh.id, [bot.id]);
    const dmCh = store.openDm(bot.id);
    store.setAgentChannelSessionId(bot.id, general.id, "sess_general_111");
    store.setAgentChannelSessionId(bot.id, backendCh.id, "sess_backend_222");
    store.setAgentChannelSessionId(bot.id, dmCh.id, "sess_dm_333");

    expect(store.getAgentChannelSessionId(bot.id, general.id)).toBe("sess_general_111");
    expect(store.getAgentChannelSessionId(bot.id, backendCh.id)).toBe("sess_backend_222");
    expect(store.getAgentChannelSessionId(bot.id, dmCh.id)).toBe("sess_dm_333");
    expect(store.listAgentSessions(bot.id)).toHaveLength(3);

    // Resetting one channel session leaves other channels untouched
    store.clearAgentChannelSessions(bot.id, general.id);
    expect(store.getAgentChannelSessionId(bot.id, general.id)).toBeNull();
    expect(store.getAgentChannelSessionId(bot.id, backendCh.id)).toBe("sess_backend_222");
    expect(store.getAgentChannelSessionId(bot.id, dmCh.id)).toBe("sess_dm_333");

    // WakeRouter passes distinct channelId per channel turn
    const runner = new FakeTurnRunner(dir);
    const router = new WakeRouter({
      store,
      runner,
      callbacks: {
        onMessageAdded: () => {},
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
      },
    });
    router.configureBridge({
      bridgeUrl: "http://127.0.0.1:9999",
      bridgeToken: "tok",
      cliBinDir: dir,
      cliBinPath: CLI_PATH,
    });

    const mGeneral = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Ping in general @pixelbot",
    });
    const mBackend = store.appendMessage({
      channelId: backendCh.id,
      authorId: "me",
      bodyMd: "Ping in backend @pixelbot",
    });
    router.handleMessagePosted(mGeneral);
    router.handleMessagePosted(mBackend);
    await router.drain();

    const calledChannels = runner.calls.map((c) => c.channelId).sort();
    expect(calledChannels).toEqual([backendCh.id, general.id].sort());

    // Changing runtimeId clears all channel session bindings cleanly
    store.updateAgent({ id: bot.id, runtimeId: "codex" });
    expect(store.listAgentSessions(bot.id)).toHaveLength(0);
  });

  it("supports per-agent session isolation (none / channel / thread), concurrent thread execution, v4->v5 migration, and reset on isolation change", async () => {
    const migDir = mkdtempSync(join(tmpdir(), "raftlocal-mig-v4-"));
    cleanups.push(() => rmSync(migDir, { recursive: true, force: true }));
    const migDbPath = join(migDir, "workspace.sqlite");

    // 1) Simulate a v4 SQLite workspace with agent_channel_sessions
    const rawV4 = new DatabaseSync(migDbPath);
    rawV4.exec(`
      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        avatar_seed TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        runtime_id TEXT NOT NULL,
        model_id TEXT,
        effort TEXT,
        service_tier TEXT,
        cwd TEXT NOT NULL,
        system_prompt TEXT NOT NULL DEFAULT '',
        native_session_id TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        status_detail TEXT,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        dm_agent_id TEXT,
        announcement_artifact_id TEXT,
        consecutive_agent_turns INTEGER NOT NULL DEFAULT 0,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channel_members (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL,
        last_seen_seq INTEGER NOT NULL DEFAULT 0,
        muted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (channel_id, actor_id)
      );
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        thread_root_id TEXT,
        task_id TEXT,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        action_card_json TEXT,
        edited_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE VIRTUAL TABLE messages_fts USING fts5(
        message_id UNINDEXED,
        channel_id UNINDEXED,
        body_md,
        tokenize = 'unicode61'
      );
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        source_message_id TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        creator_id TEXT NOT NULL,
        assignee_id TEXT,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (channel_id, number)
      );
      CREATE TABLE artifacts (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('markdown', 'html')),
        current_version INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        settled INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE artifact_versions (
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        content_text TEXT NOT NULL,
        note TEXT,
        author_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (artifact_id, version)
      );
      CREATE TABLE artifact_comments (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE agent_channel_sessions (
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        native_session_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (agent_id, channel_id)
      );
      INSERT INTO channels (id, kind, slug, name, description, created_at)
      VALUES ('ch_general', 'channel', 'general', 'general', '', 100);
      INSERT INTO agents (id, handle, name, avatar_seed, runtime_id, cwd, native_session_id, created_at)
      VALUES ('ag_legacy', 'legacybot', 'Legacy Bot', 'legacybot', 'claude', '/tmp', 'sess_legacy_gen', 100);
      INSERT INTO agent_channel_sessions (agent_id, channel_id, native_session_id, updated_at)
      VALUES ('ag_legacy', 'ch_general', 'sess_legacy_gen', 200);
      PRAGMA user_version = 4;
    `);
    rawV4.close();

    const migratedStore = new WorkspaceStore(
      migDbPath,
      join(migDir, "artifacts"),
      join(migDir, "agent"),
    );
    cleanups.push(() => migratedStore.close());

    const migratedAgent = migratedStore.getAgent("ag_legacy")!;
    expect(migratedAgent.sessionIsolation).toBe("channel");
    expect(migratedStore.getAgentSessionId("ag_legacy", "channel:ch_general")).toBe(
      "sess_legacy_gen",
    );
    expect(migratedStore.listAgentSessions("ag_legacy")).toMatchObject([
      {
        scopeKey: "channel:ch_general",
        scopeKind: "channel",
        channelId: "ch_general",
        channelSlug: "general",
        nativeSessionId: "sess_legacy_gen",
      },
    ]);

    // 2) Test none / channel / thread scope resolution, queueing, and concurrent thread execution
    const { dir, store } = createTempWorkspace();
    const general = store.getChannelBySlug("general")!;
    const designCh = store.createChannel({ slug: "design", name: "design" });

    const globalBot = store.createAgent({
      handle: "globalbot",
      name: "Global Bot",
      runtimeId: "claude",
      sessionIsolation: "none",
      cwd: dir,
    });
    const channelBot = store.createAgent({
      handle: "channelbot",
      name: "Channel Bot",
      runtimeId: "claude",
      cwd: dir,
    });
    const threadBot = store.createAgent({
      handle: "threadbot",
      name: "Thread Bot",
      runtimeId: "claude",
      sessionIsolation: "thread",
      cwd: dir,
    });

    expect(globalBot.sessionIsolation).toBe("none");
    expect(channelBot.sessionIsolation).toBe("channel");
    expect(threadBot.sessionIsolation).toBe("thread");

    store.setChannelMembers(designCh.id, [globalBot.id, channelBot.id, threadBot.id]);

    expect(
      resolveAgentSessionScopeKey("none", {
        channelId: general.id,
        threadRootId: "msg_1",
      }),
    ).toBe("global");
    expect(
      resolveAgentSessionScopeKey("channel", {
        channelId: general.id,
        threadRootId: "msg_1",
      }),
    ).toBe(`channel:${general.id}`);
    expect(
      resolveAgentSessionScopeKey("thread", {
        channelId: general.id,
        threadRootId: "msg_1",
      }),
    ).toBe(`thread:${general.id}:msg_1`);
    expect(
      resolveAgentSessionScopeKey("thread", {
        channelId: general.id,
        threadRootId: null,
        taskId: "tsk_1",
      }),
    ).toBe(`task:${general.id}:tsk_1`);
    expect(
      resolveAgentSessionScopeKey("thread", {
        channelId: general.id,
        threadRootId: null,
        taskId: null,
      }),
    ).toBe(`channel:${general.id}`);

    let replyInThreadPref = true;
    const runner = new FakeTurnRunner(dir);
    const router = new WakeRouter({
      store,
      runner,
      getReplyInThread: () => replyInThreadPref,
      callbacks: {
        onMessageAdded: () => {},
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
      },
    });
    router.configureBridge({
      bridgeUrl: "http://127.0.0.1:9999",
      bridgeToken: "tok",
      cliBinDir: dir,
      cliBinPath: CLI_PATH,
    });

    // 2a) "none" isolation serializes turns across different channels onto one "global" scope
    let globalInFlight = 0;
    let globalMaxConcurrent = 0;
    runner.handler = async () => {
      globalInFlight++;
      globalMaxConcurrent = Math.max(globalMaxConcurrent, globalInFlight);
      await new Promise((r) => setTimeout(r, 25));
      globalInFlight--;
      return { text: "Global reply", aborted: false, error: null };
    };

    const g1 = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "First @globalbot",
    });
    const g2 = store.appendMessage({
      channelId: designCh.id,
      authorId: "me",
      bodyMd: "Second @globalbot",
    });
    router.handleMessagePosted(g1);
    router.handleMessagePosted(g2);
    await router.drain();

    expect(globalMaxConcurrent).toBe(1);
    expect(runner.calls.map((c) => c.scopeKey)).toEqual(["global", "global"]);

    // 2b) "thread" isolation runs two threads in the SAME channel concurrently, ref-counting workingByChannel
    runner.calls.length = 0;
    let releaseThreadA!: () => void;
    let releaseThreadB!: () => void;
    const gateA = new Promise<void>((r) => {
      releaseThreadA = r;
    });
    const gateB = new Promise<void>((r) => {
      releaseThreadB = r;
    });
    let threadStartedCount = 0;
    let bothStartedResolve!: () => void;
    const bothStarted = new Promise<void>((r) => {
      bothStartedResolve = r;
    });

    runner.handler = async (req) => {
      threadStartedCount++;
      if (threadStartedCount === 2) bothStartedResolve();
      if (req.threadRootId === tMsgA.id) {
        await gateA;
      } else if (req.threadRootId === tMsgB.id) {
        await gateB;
      }
      return { text: `Done ${req.scopeKey}`, aborted: false, error: null };
    };

    const tMsgA = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Investigate auth flow @threadbot",
    });
    const tMsgB = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Optimize SQLite query @threadbot",
    });

    router.handleMessagePosted(tMsgA);
    router.handleMessagePosted(tMsgB);
    await bothStarted;

    expect(router.getLiveStreams()).toHaveLength(2);
    expect(
      router
        .getLiveStreams()
        .map((s) => s.sessionScopeKey)
        .sort(),
    ).toEqual(
      [`thread:${general.id}:${tMsgA.id}`, `thread:${general.id}:${tMsgB.id}`].sort(),
    );
    expect(router.getWorkingByChannel()[general.id]).toEqual([threadBot.id]);

    // Finish Thread A while Thread B is still running -> workingByChannel must still keep threadBot!
    releaseThreadA();
    await new Promise((r) => setTimeout(r, 20));
    expect(router.getLiveStreams()).toHaveLength(1);
    expect(router.getWorkingByChannel()[general.id]).toEqual([threadBot.id]);

    // Finish Thread B -> workingByChannel clears cleanly
    releaseThreadB();
    await router.drain();
    expect(router.getLiveStreams()).toHaveLength(0);
    expect(router.getWorkingByChannel()[general.id]).toBeUndefined();

    // Follow-up reply inside Thread A reuses Thread A's exact scopeKey
    runner.calls.length = 0;
    runner.handler = async () => ({ text: "Follow-up done", aborted: false, error: null });
    const tMsgAReply = store.appendMessage({
      channelId: general.id,
      threadRootId: tMsgA.id,
      authorId: "me",
      bodyMd: "One more check @threadbot",
    });
    router.handleMessagePosted(tMsgAReply);
    await router.drain();
    expect(runner.calls[0]?.scopeKey).toBe(`thread:${general.id}:${tMsgA.id}`);

    // Unthreaded DM messages and unthreaded channel messages (when replyInThread=false) share main channel session
    runner.calls.length = 0;
    const dmThreadBot = store.openDm(threadBot.id);
    const dmTopMsg = store.appendMessage({
      channelId: dmThreadBot.id,
      authorId: "me",
      bodyMd: "Quick DM question",
    });
    replyInThreadPref = false;
    const unthreadedChMsg = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Top-level channel question @threadbot",
    });
    router.handleMessagePosted(dmTopMsg);
    router.handleMessagePosted(unthreadedChMsg);
    await router.drain();
    expect(runner.calls.map((c) => c.scopeKey)).toEqual([
      `channel:${dmThreadBot.id}`,
      `channel:${general.id}`,
    ]);

    // 3) Scoped session persistence, per-thread reset, message/task delete cleanup, and reset-all when changing sessionIsolation
    const task1 = store.createTask({
      channelId: general.id,
      title: "Refactor session pool",
      assigneeId: threadBot.id,
    });
    store.setAgentSessionId({
      agentId: threadBot.id,
      scopeKey: `thread:${general.id}:${tMsgA.id}`,
      channelId: general.id,
      threadRootId: tMsgA.id,
      nativeSessionId: "sess_thread_A",
    });
    store.setAgentSessionId({
      agentId: threadBot.id,
      scopeKey: `thread:${general.id}:${tMsgB.id}`,
      channelId: general.id,
      threadRootId: tMsgB.id,
      nativeSessionId: "sess_thread_B",
    });
    store.setAgentSessionId({
      agentId: threadBot.id,
      scopeKey: `task:${general.id}:${task1.id}`,
      channelId: general.id,
      taskId: task1.id,
      nativeSessionId: "sess_task_1",
    });
    store.setAgentRuntimeState(threadBot.id, { nativeSessionId: "sess_task_1" });

    const listed = store.listAgentSessions(threadBot.id);
    expect(listed).toHaveLength(3);
    expect(listed.find((b) => b.scopeKind === "task")?.taskRef).toBe("#general:#1");
    expect(
      listed.find((b) => b.threadRootId === tMsgA.id)?.threadPreview,
    ).toContain("Investigate auth flow");

    // Resetting only Thread A leaves Thread B and Task #1 untouched
    store.clearAgentSessions(threadBot.id, `thread:${general.id}:${tMsgA.id}`);
    expect(store.listAgentSessions(threadBot.id)).toHaveLength(2);

    // Deleting Task #1 cleans up its task session row
    store.deleteTask(task1.id);
    expect(store.listAgentSessions(threadBot.id)).toHaveLength(1);

    // Switching sessionIsolation resets and clears all remaining stored session bindings + nativeSessionId
    const switched = store.updateAgent({
      id: threadBot.id,
      sessionIsolation: "none",
    });
    expect(switched.sessionIsolation).toBe("none");
    expect(switched.nativeSessionId).toBeNull();
    expect(store.listAgentSessions(threadBot.id)).toHaveLength(0);
  });

  it("summarizes full-stream OAR usage across >800 lines, live Claude message_deltas, multiple sessions/restarts, and persists user avatar prefs", () => {
    const dir = mkdtempSync(join(tmpdir(), "raft-local-usage-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));

    const jsonl = new JsonlSessionStore(dir);
    const agentId = "ag_usage_test";

    // Session A: initial model event + 1000 text_delta frames + live Claude message_delta mid-turn
    jsonl.appendRawEvent(agentId, {
      sessionId: "sess_ch_1",
      agentPath: [],
      seq: 1,
      kind: "frame",
      body: {
        events: [{ kind: "model", model: "gpt-sol-latest[1m]" }],
      },
    });
    for (let i = 2; i <= 1005; i++) {
      jsonl.appendRawEvent(agentId, {
        sessionId: "sess_ch_1",
        agentPath: [],
        seq: i,
        kind: "frame",
        body: {
          events: [{ kind: "text_delta", text: "chunk" }],
        },
      });
    }
    jsonl.appendRawEvent(agentId, {
      sessionId: "sess_ch_1",
      agentPath: [],
      seq: 1006,
      kind: "frame",
      body: {
        type: "stream_event",
        events: [],
        native: {
          type: "stream_event",
          event: {
            type: "message_delta",
            usage: {
              input_tokens: 100,
              output_tokens: 50,
              cache_read_input_tokens: 900,
              cache_creation_input_tokens: 200,
            },
          },
        },
      },
    });

    // Mid-turn before result/success: live message_delta tokens and model past 1000 lines are reported!
    const midTurn = jsonl.summarizeAgentUsage(agentId);
    expect(midTurn.reportedModel).toBe("gpt-sol-latest[1m]");
    expect(midTurn.inputTokens).toBe(1200);
    expect(midTurn.outputTokens).toBe(50);
    expect(midTurn.cacheReadTokens).toBe(900);
    expect(midTurn.cacheWriteTokens).toBe(200);

    // Turn finishes with authoritative OAR usage event: replaces live delta without double-counting
    jsonl.appendRawEvent(agentId, {
      sessionId: "sess_ch_1",
      agentPath: [],
      seq: 1007,
      kind: "frame",
      body: {
        events: [
          {
            kind: "usage",
            usage: {
              tokens: { input: 1200, output: 50, cacheRead: 900, cacheWrite: 200 },
              total: { input: 1200, output: 50, cacheRead: 900, cacheWrite: 200 },
            },
          },
        ],
      },
    });

    // Even after 900 more streaming frames in Turn 2, Turn 1 usage is NOT lost
    for (let i = 1008; i <= 1910; i++) {
      jsonl.appendRawEvent(agentId, {
        sessionId: "sess_ch_1",
        agentPath: [],
        seq: i,
        kind: "frame",
        body: {
          events: [{ kind: "text_delta", text: "turn2" }],
        },
      });
    }
    const afterStreaming = jsonl.summarizeAgentUsage(agentId);
    expect(afterStreaming.inputTokens).toBe(1200);
    expect(afterStreaming.outputTokens).toBe(50);

    // App restart resumes sess_ch_1 (seq resets to 1) + separate channel sess_ch_2 with context window
    jsonl.appendRawEvent(agentId, {
      sessionId: "sess_ch_1",
      agentPath: [],
      seq: 1,
      kind: "frame",
      body: {
        events: [
          {
            kind: "usage",
            usage: {
              total: { input: 300, output: 25, cacheRead: 100, cacheWrite: 0 },
            },
          },
        ],
      },
    });
    jsonl.appendRawEvent(agentId, {
      sessionId: "sess_ch_2",
      agentPath: [],
      seq: 1,
      kind: "frame",
      body: {
        events: [
          {
            kind: "usage",
            usage: {
              context: { tokens: 31311, contextWindow: 1048576, percent: 3 },
              total: { input: 500, output: 75 },
            },
          },
        ],
      },
    });

    const combined = jsonl.summarizeAgentUsage(agentId);
    expect(combined.inputTokens).toBe(2000);
    expect(combined.outputTokens).toBe(150);
    expect(combined.cacheReadTokens).toBe(1000);
    expect(combined.cacheWriteTokens).toBe(200);
    expect(combined.contextTokens).toBe(31311);
    expect(combined.contextWindow).toBe(1048576);
    expect(combined.contextPercent).toBe(3);

    // User profile, avatar & typography preferences round-trip
    const prefsPath = join(dir, "preferences.json");
    savePreferences(prefsPath, {
      desktopNotifications: true,
      language: "zh",
      replyInThread: true,
      userName: "Zach",
      userAvatarSeed: "zach-pixel-42",
      userAvatarImageUrl: null,
      fontFamily: "serif",
      fontSize: 16,
    });
    const loadedPrefs = loadPreferences(prefsPath);
    expect(loadedPrefs.userName).toBe("Zach");
    expect(loadedPrefs.userAvatarSeed).toBe("zach-pixel-42");
    expect(loadedPrefs.userAvatarImageUrl).toBeNull();
    expect(loadedPrefs.fontFamily).toBe("serif");
    expect(loadedPrefs.fontSize).toBe(16);
  });

  it("supports multi-agent task assignment, in_review and backward status transitions without spurious wakes, and v5->v6 migration", async () => {
    // 1) Simulate a v5 SQLite workspace with single assignee_id on tasks
    const migDir = mkdtempSync(join(tmpdir(), "raftlocal-mig-v5-"));
    cleanups.push(() => rmSync(migDir, { recursive: true, force: true }));
    const migDbPath = join(migDir, "workspace.sqlite");

    const rawV5 = new DatabaseSync(migDbPath);
    rawV5.exec(`
      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        avatar_seed TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        runtime_id TEXT NOT NULL,
        model_id TEXT,
        effort TEXT,
        service_tier TEXT,
        session_isolation TEXT NOT NULL DEFAULT 'channel',
        cwd TEXT NOT NULL,
        system_prompt TEXT NOT NULL DEFAULT '',
        native_session_id TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        status_detail TEXT,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        dm_agent_id TEXT,
        announcement_artifact_id TEXT,
        consecutive_agent_turns INTEGER NOT NULL DEFAULT 0,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channel_members (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL,
        last_seen_seq INTEGER NOT NULL DEFAULT 0,
        muted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (channel_id, actor_id)
      );
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        thread_root_id TEXT,
        task_id TEXT,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        action_card_json TEXT,
        edited_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE VIRTUAL TABLE messages_fts USING fts5(
        message_id UNINDEXED,
        channel_id UNINDEXED,
        body_md,
        tokenize = 'unicode61'
      );
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        source_message_id TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        creator_id TEXT NOT NULL,
        assignee_id TEXT,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (channel_id, number)
      );
      CREATE TABLE artifacts (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('markdown', 'html')),
        current_version INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        settled INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE artifact_versions (
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        content_text TEXT NOT NULL,
        note TEXT,
        author_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (artifact_id, version)
      );
      CREATE TABLE artifact_comments (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE agent_sessions (
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        scope_key TEXT NOT NULL,
        channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
        thread_root_id TEXT,
        task_id TEXT,
        native_session_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (agent_id, scope_key)
      );
      INSERT INTO channels (id, kind, slug, name, description, created_at)
      VALUES ('ch_general', 'channel', 'general', 'general', '', 100);
      INSERT INTO agents (id, handle, name, avatar_seed, runtime_id, cwd, created_at)
      VALUES ('ag_dev', 'dev', 'Dev', 'dev', 'claude', '/tmp', 100);
      INSERT INTO tasks (id, channel_id, number, title, description, status, creator_id, assignee_id, updated_at, created_at)
      VALUES ('tsk_v5', 'ch_general', 1, 'Legacy single assignee', '', 'in_progress', 'me', 'ag_dev', 200, 200);
      PRAGMA user_version = 5;
    `);
    rawV5.close();

    const migratedStore = new WorkspaceStore(
      migDbPath,
      join(migDir, "artifacts"),
      join(migDir, "agent"),
    );
    cleanups.push(() => migratedStore.close());
    const migratedTask = migratedStore.getTask("tsk_v5")!;
    expect(migratedTask.assigneeId).toBe("ag_dev");
    expect(migratedTask.assigneeIds).toEqual(["ag_dev"]);

    // 2) End-to-end multi-agent assignment, CLI --assignee flags, in_review, and backward status transitions
    const { dir, store } = createTempWorkspace();
    const general = store.getChannelBySlug("general")!;

    const dev = store.createAgent({
      handle: "dev",
      name: "Developer",
      runtimeId: "claude",
      cwd: dir,
    });
    const reviewer = store.createAgent({
      handle: "reviewer",
      name: "Reviewer",
      runtimeId: "codex",
      cwd: dir,
    });
    const sec = store.createAgent({
      handle: "sec",
      name: "Security",
      runtimeId: "pi",
      cwd: dir,
    });

    const runner = new FakeTurnRunner(dir, async () => ({
      text: "",
      aborted: false,
      error: null,
    }));
    const procManager = new ProcManager(() => {});
    cleanups.push(() => procManager.disposeAll());

    const router = new WakeRouter({
      store,
      runner,
      callbacks: {
        onMessageAdded: () => {},
        onMessageUpdated: () => {},
        onWorkingChanged: () => {},
      },
    });
    const deletedArtifactIds: string[] = [];
    const bridge = new LoopbackBridge({
      store,
      wakeRouter: router,
      procManager,
      callbacks: {
        onMessageAdded: () => {},
        onTaskUpdated: () => {},
        onArtifactUpdated: () => {},
        onArtifactDeleted: (artifactId) => {
          deletedArtifactIds.push(artifactId);
        },
      },
    });
    const { url, token } = await bridge.start();
    cleanups.push(() => bridge.stop());

    router.configureBridge({
      bridgeUrl: url,
      bridgeToken: token,
      cliBinDir: resolve("out/cli"),
      cliBinPath: CLI_PATH,
    });

    const bridgeFile = runner.writeAgentBridgeFile({
      agentId: "me",
      turnId: null,
      bridgeUrl: url,
      bridgeToken: token,
    });

    // Create task assigned to both @dev and @reviewer via compiled lraft CLI
    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "create",
      "--target",
      "#general",
      "--title",
      "Implement & review OAuth flow",
      "--assignee",
      "@dev",
      "--assignee",
      "@reviewer",
    ]);
    await router.drain();

    const created = store.getTask("#general:#1")!;
    expect(created.assigneeIds).toEqual([dev.id, reviewer.id]);
    expect(created.assigneeId).toBe(dev.id);
    expect(runner.calls.map((c) => c.agent.id).sort()).toEqual(
      [dev.id, reviewer.id].sort(),
    );
    expect(runner.calls[0]?.prompt).toContain(
      "Task assignees: @dev (Developer), @reviewer (Reviewer)",
    );

    // Move status forward (todo -> in_progress -> in_review) and backward (in_review -> in_progress, done -> in_review -> in_progress)
    runner.calls.length = 0;
    for (const st of [
      "in_progress",
      "in_review",
      "in_progress",
      "done",
      "in-review",
      "in_progress",
    ]) {
      await execFileAsync(CLI_PATH, [
        "--bridge",
        bridgeFile,
        "task",
        "update",
        "--ref",
        "#general:#1",
        "--status",
        st,
      ]);
    }
    await router.drain();
    expect(store.getTask("#general:#1")?.status).toBe("in_progress");
    // Status changes alone must NOT trigger agent wakes
    expect(runner.calls).toHaveLength(0);

    // Move to in_review via store.updateTask directly and back to in_progress
    expect(
      store.updateTask({ taskId: created.id, status: "in_review" }).status,
    ).toBe("in_review");
    expect(
      store.updateTask({ taskId: created.id, status: "in_progress" }).status,
    ).toBe("in_progress");

    // Human replies on task explicitly @mentioning @reviewer -> wakes ONLY @reviewer
    runner.calls.length = 0;
    const mentionReviewerMsg = store.appendMessage({
      channelId: general.id,
      taskId: created.id,
      authorId: "me",
      bodyMd: "Please review token refresh edge cases @reviewer",
    });
    router.handleMessagePosted(mentionReviewerMsg);
    await router.drain();
    expect(runner.calls.map((c) => c.agent.id)).toEqual([reviewer.id]);

    // Human replies on task with NO @mention -> wakes all assigned agents (@dev and @reviewer)
    runner.calls.length = 0;
    const generalTaskMsg = store.appendMessage({
      channelId: general.id,
      taskId: created.id,
      authorId: "me",
      bodyMd: "Updated acceptance criteria for everyone",
    });
    router.handleMessagePosted(generalTaskMsg);
    await router.drain();
    expect(runner.calls.map((c) => c.agent.id).sort()).toEqual(
      [dev.id, reviewer.id].sort(),
    );

    // Adding @sec to existing [@dev, @reviewer] via comma-separated CLI wakes ONLY newly added @sec
    runner.calls.length = 0;
    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "update",
      "--ref",
      "#general:#1",
      "--assignee",
      "@dev,@reviewer,@sec",
    ]);
    await router.drain();
    expect(store.getTask("#general:#1")?.assigneeIds).toEqual([
      dev.id,
      reviewer.id,
      sec.id,
    ]);
    expect(runner.calls.map((c) => c.agent.id)).toEqual([sec.id]);

    // Deleting @reviewer removes it cleanly from assignees_json while preserving @dev and @sec
    store.deleteAgent(reviewer.id);
    expect(store.getTask("#general:#1")?.assigneeIds).toEqual([dev.id, sec.id]);

    // Clearing assignees via --assignee none empties assigneeIds
    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "update",
      "--ref",
      "#general:#1",
      "--assignee",
      "none",
    ]);
    expect(store.getTask("#general:#1")?.assigneeIds).toEqual([]);
    expect(store.getTask("#general:#1")?.assigneeId).toBeNull();

    // 3) Standalone task auto-posts a channel root message, reuses existing message when sourceMessageId is provided,
    //    and unifies lraft task reply / view with thread messages & thread-level session scopes
    expect(created.sourceMessageId).toMatch(/^msg_/);
    const channelRootMsgs = store.listMessages(general.id);
    const createdRootMsg = channelRootMsgs.find((m) => m.id === created.sourceMessageId);
    expect(createdRootMsg).toBeDefined();
    expect(createdRootMsg?.bodyMd).toContain("**Implement & review OAuth flow**");
    expect(createdRootMsg?.linkedTasks[0]?.ref).toBe("#general:#1");

    // Creating a task from an existing message reuses that message instead of auto-posting a duplicate
    const existingMsg = store.appendMessage({
      channelId: general.id,
      authorId: "me",
      bodyMd: "Existing thread root to convert into task #2",
    });
    const countBeforeReuse = store.listMessages(general.id).length;
    const reusedTask = store.createTask({
      channelId: general.id,
      title: "Converted task",
      sourceMessageId: existingMsg.id,
      assigneeIds: [dev.id],
    });
    expect(reusedTask.sourceMessageId).toBe(existingMsg.id);
    expect(store.listMessages(general.id).length).toBe(countBeforeReuse);

    // lraft task reply posts directly into the task's thread, visible to both task view and message read
    await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "reply",
      "--ref",
      "#general:#1",
      "--body",
      "Unified thread reply via task CLI",
    ]);
    const threadRead = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "message",
      "read",
      "--target",
      `#general:${created.sourceMessageId}`,
    ]);
    expect(threadRead.stdout).toContain("Unified thread reply via task CLI");
    const taskView = await execFileAsync(CLI_PATH, [
      "--bridge",
      bridgeFile,
      "task",
      "view",
      "--ref",
      "#general:#1",
    ]);
    expect(taskView.stdout).toContain("Unified thread reply via task CLI");
    expect(store.getTask(created.id)?.replyCount).toBe(
      store.getMessage(created.sourceMessageId)?.replyCount,
    );

    // Under "thread" isolation, task assignment wakes inside thread:<channelId>:<sourceMessageId>
    store.updateAgent({ id: dev.id, sessionIsolation: "thread" });
    runner.calls.length = 0;
    router.handleTaskAssigned(reusedTask, "me", [dev.id]);
    await router.drain();
    expect(runner.calls[0]?.threadRootId).toBe(existingMsg.id);
    expect(runner.calls[0]?.scopeKey).toBe(`thread:${general.id}:${existingMsg.id}`);

    // 4) SQLite v6 -> v7 migration backfills root messages for standalone tasks and converts task_id replies into thread replies
    const migV6Dir = mkdtempSync(join(tmpdir(), "raftlocal-mig-v6-"));
    cleanups.push(() => rmSync(migV6Dir, { recursive: true, force: true }));
    const migV6DbPath = join(migV6Dir, "workspace.sqlite");
    const rawV6 = new DatabaseSync(migV6DbPath);
    rawV6.exec(`
      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        avatar_seed TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        runtime_id TEXT NOT NULL,
        model_id TEXT,
        effort TEXT,
        service_tier TEXT,
        session_isolation TEXT NOT NULL DEFAULT 'thread',
        cwd TEXT NOT NULL,
        system_prompt TEXT NOT NULL DEFAULT '',
        native_session_id TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        status_detail TEXT,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channels (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        dm_agent_id TEXT,
        announcement_artifact_id TEXT,
        consecutive_agent_turns INTEGER NOT NULL DEFAULT 0,
        archived_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE channel_members (
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        actor_id TEXT NOT NULL,
        last_seen_seq INTEGER NOT NULL DEFAULT 0,
        muted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (channel_id, actor_id)
      );
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        thread_root_id TEXT,
        task_id TEXT,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        attachments_json TEXT NOT NULL DEFAULT '[]',
        action_card_json TEXT,
        edited_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE VIRTUAL TABLE messages_fts USING fts5(
        message_id UNINDEXED,
        channel_id UNINDEXED,
        body_md,
        tokenize = 'unicode61'
      );
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        number INTEGER NOT NULL,
        source_message_id TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        creator_id TEXT NOT NULL,
        assignee_id TEXT,
        assignees_json TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (channel_id, number)
      );
      CREATE TABLE artifacts (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('markdown', 'html')),
        current_version INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL,
        settled INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE artifact_versions (
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        file_path TEXT NOT NULL,
        content_text TEXT NOT NULL,
        note TEXT,
        author_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (artifact_id, version)
      );
      CREATE TABLE artifact_comments (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        author_id TEXT NOT NULL,
        body_md TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE agent_sessions (
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        scope_key TEXT NOT NULL,
        channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
        thread_root_id TEXT,
        task_id TEXT,
        native_session_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (agent_id, scope_key)
      );
      INSERT INTO channels (id, kind, slug, name, description, created_at)
      VALUES ('ch_general', 'channel', 'general', 'general', '', 100);
      INSERT INTO agents (id, handle, name, avatar_seed, runtime_id, session_isolation, cwd, created_at)
      VALUES ('ag_dev', 'dev', 'Dev', 'dev', 'claude', 'thread', '/tmp', 100);
      INSERT INTO tasks (id, channel_id, number, source_message_id, title, description, status, creator_id, assignee_id, assignees_json, updated_at, created_at)
      VALUES ('tsk_orphan', 'ch_general', 1, NULL, 'Standalone legacy task', 'Legacy specs', 'in_review', 'me', 'ag_dev', '["ag_dev"]', 200, 150);
      INSERT INTO messages (id, channel_id, thread_root_id, task_id, author_id, body_md, created_at)
      VALUES ('msg_legacy_reply_1', 'ch_general', NULL, 'tsk_orphan', 'me', 'First legacy task comment', 160),
             ('msg_legacy_reply_2', 'ch_general', NULL, 'tsk_orphan', 'ag_dev', 'Second legacy task comment', 170);
      INSERT INTO agent_sessions (agent_id, scope_key, channel_id, thread_root_id, task_id, native_session_id, updated_at)
      VALUES ('ag_dev', 'task:ch_general:tsk_orphan', 'ch_general', NULL, 'tsk_orphan', 'sess_legacy_task', 180);
      PRAGMA user_version = 6;
    `);
    rawV6.close();

    const migratedV7Store = new WorkspaceStore(
      migV6DbPath,
      join(migV6Dir, "artifacts"),
      join(migV6Dir, "agent"),
    );
    cleanups.push(() => migratedV7Store.close());

    const migratedV7Task = migratedV7Store.getTask("tsk_orphan")!;
    expect(migratedV7Task.sourceMessageId).toBe("msg_task_orphan");
    expect(migratedV7Task.replyCount).toBe(2);
    const migratedThreadMsgs = migratedV7Store.listMessages("ch_general", {
      threadRootId: migratedV7Task.sourceMessageId,
    });
    expect(migratedThreadMsgs.map((m) => m.id)).toEqual([
      "msg_task_orphan",
      "msg_legacy_reply_1",
      "msg_legacy_reply_2",
    ]);
    expect(
      migratedV7Store.getAgentSessionId("ag_dev", "thread:ch_general:msg_task_orphan"),
    ).toBe("sess_legacy_task");
  });

  it("handles in-app runtime sign-in, prompt input, deduplication, cancellation, and logout", async () => {
    const { dir, store } = createTempWorkspace();
    const jsonl = new JsonlSessionStore(join(dir, "sessions"));

    let loggedIn = false;
    let requireCodePrompt = true;

    const fakeCursorRuntime = {
      id: "cursor",
      installation: async () => ({
        kind: "available" as const,
        via: "bundled" as const,
        version: "1.5.3",
      }),
      authStatus: async () =>
        loggedIn
          ? {
              kind: "logged_in" as const,
              source: "Cursor.auth.status",
              account: { email: "dev@example.com", plan: "Pro" },
            }
          : {
              kind: "logged_out" as const,
              source: "Cursor.auth.status",
              detail: "Sign in to Cursor SDK",
            },
      login: async (_inst, interaction) => {
        interaction.onEvent({
          kind: "auth_url",
          url: "https://cursor.com/login/pkce-test",
          instructions: "Complete sign-in in browser",
        });
        if (requireCodePrompt) {
          const code = await interaction.prompt({
            kind: "manual_code",
            message: "Paste verification code",
            placeholder: "123456",
          });
          if (code !== "OK-CODE") {
            return { kind: "failed" as const, reason: "rejected" as const, detail: "Bad code" };
          }
        } else {
          if (interaction.signal?.aborted) {
            throw new Error("aborted");
          }
          await new Promise<void>((_resolve, reject) => {
            interaction.signal?.addEventListener(
              "abort",
              () => reject(new Error("aborted")),
              { once: true },
            );
          });
        }
        loggedIn = true;
        return {
          kind: "logged_in" as const,
          account: { email: "dev@example.com", plan: "Pro" },
        };
      },
      logout: async () => {
        loggedIn = false;
        return { kind: "logged_out" as const };
      },
    } as unknown as Runtime;

    const host = new OarAgentHost({
      store,
      jsonl,
      sessionsDir: join(dir, "sessions"),
      registry: createRuntimeRegistry([fakeCursorRuntime]),
      callbacks: {
        onAgentUpdated: () => {},
        onAgentStep: () => {},
      },
    });
    cleanups.push(() => host.disposeAll());

    const rts = await host.listRuntimes();
    expect(rts).toHaveLength(1);
    expect(rts[0]?.id).toBe("cursor");
    expect(rts[0]?.canLogin).toBe(true);

    const beforeAuth = await host.getRuntimeAuthStatus("cursor");
    expect(beforeAuth.state).toBe("logged_out");
    expect(beforeAuth.canLogin).toBe(true);
    expect(beforeAuth.canLogout).toBe(true);

    const autoOpenedUrls: string[] = [];
    const progressSnapshots: string[] = [];

    const loginPromise1 = host.loginRuntime("cursor", {
      onAutoOpenUrl: (u) => autoOpenedUrls.push(u),
      onProgress: (p) => {
        if (p.promptMessage) {
          progressSnapshots.push(`prompt:${p.promptMessage}`);
          host.submitRuntimeLoginInput("cursor", "OK-CODE");
        } else if (p.authUrl) {
          progressSnapshots.push(`url:${p.authUrl}`);
        }
      },
    });
    // Concurrent call shares the same active login without opening a second browser tab
    const loginPromise2 = host.loginRuntime("cursor", {
      onAutoOpenUrl: (u) => autoOpenedUrls.push(u),
    });

    const [res1, res2] = await Promise.all([loginPromise1, loginPromise2]);
    expect(res1.status).toBe("logged_in");
    expect(res1.accountLabel).toBe("dev@example.com (Pro)");
    expect(res2.status).toBe("logged_in");
    expect(autoOpenedUrls).toEqual(["https://cursor.com/login/pkce-test"]);
    expect(progressSnapshots).toContain("url:https://cursor.com/login/pkce-test");
    expect(progressSnapshots).toContain("prompt:Paste verification code");

    const afterAuth = await host.getRuntimeAuthStatus("cursor");
    expect(afterAuth.state).toBe("logged_in");
    expect(afterAuth.accountLabel).toBe("dev@example.com (Pro)");

    const loggedOut = await host.logoutRuntime("cursor");
    expect(loggedOut.state).toBe("logged_out");

    // Verify cancellation aborts in-flight login cleanly
    requireCodePrompt = false;
    const cancelPromise = host.loginRuntime("cursor", {
      onProgress: (p) => {
        if (p.authUrl) {
          host.cancelRuntimeLogin("cursor");
        }
      },
    });
    const cancelledRes = await cancelPromise;
    expect(cancelledRes.status).toBe("cancelled");
  });

  it("preserves CreateTaskDialog channel selection across clicks, background updates, DMs, and channel deletions", async () => {
    const prevActEnv = (globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"];
    const prevWindow = (globalThis as Record<string, unknown>)["window"];
    (globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = true;
    if (prevWindow === undefined) {
      (globalThis as Record<string, unknown>)["window"] = globalThis;
    }

    const doc = {
      defaultView: { HTMLIFrameElement: class {} },
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
    };
    const container = {
      nodeType: 1,
      nodeName: "DIV",
      tagName: "DIV",
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      addEventListener() {},
      removeEventListener() {},
    };
    const root = createRoot(container as unknown as Element);

    cleanups.push(async () => {
      await React.act(async () => {
        root.unmount();
      });
      (globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = prevActEnv;
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>)["window"];
      }
    });

    const mkChannel = (
      id: string,
      slug: string,
      kind: "channel" | "dm",
      memberIds: string[],
    ): ChannelInfo => ({
      id,
      kind,
      slug,
      name: slug,
      description: "",
      dmAgentId: kind === "dm" ? (memberIds.find((m) => m !== "me") ?? null) : null,
      announcementArtifactId: null,
      consecutiveAgentTurns: 0,
      unreadCount: 0,
      mentionCount: 0,
      lastMessagePreview: null,
      lastMessageAt: null,
      memberIds,
      archivedAt: null,
      createdAt: 1,
    });

    const mkAgent = (id: string, handle: string): AgentProfile => ({
      id,
      handle,
      name: handle,
      avatarSeed: handle,
      description: "",
      runtimeId: "claude",
      modelId: null,
      effort: null,
      serviceTier: null,
      sessionIsolation: "channel",
      cwd: DEFAULT_AGENT_CWD_TEMPLATE,
      systemPrompt: "",
      nativeSessionId: null,
      status: "idle",
      statusDetail: null,
      archivedAt: null,
      createdAt: 1,
    });

    const agGeneral = mkAgent("ag_gen", "genbot");
    const agDesign = mkAgent("ag_des", "designer");
    const agents = [agGeneral, agDesign];

    const baseChannels: ChannelInfo[] = [
      mkChannel("ch_general", "general", "channel", ["me", agGeneral.id]),
      mkChannel("ch_design", "design", "channel", ["me", agDesign.id]),
      mkChannel("ch_ephemeral", "ephemeral", "channel", ["me"]),
      mkChannel("dm_designer", "@designer", "dm", ["me", agDesign.id]),
    ];

    let latest!: ReturnType<typeof useCreateTaskFormState>;
    function HookHost(props: Parameters<typeof useCreateTaskFormState>[0]) {
      latest = useCreateTaskFormState(props);
      return null;
    }

    // 1. Mount closed, then open while activeChannelId is #general
    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: false,
          activeChannelId: "ch_general",
          channels: baseChannels,
          agents,
        }),
      );
    });
    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: true,
          activeChannelId: "ch_general",
          channels: baseChannels,
          agents,
        }),
      );
    });
    expect(latest.effectiveChannelId).toBe("ch_general");
    expect(latest.channelAgents.map((a) => a.handle)).toEqual(["genbot"]);

    // Assign @genbot in #general, then click #design channel pill
    await React.act(async () => {
      latest.toggleCreateAssignee(agGeneral.id);
    });
    expect(latest.assigneeIds).toEqual([agGeneral.id]);

    await React.act(async () => {
      latest.setChannelId("ch_design");
    });
    // Must stay on #design (not clobbered back to activeChannelId #general) and prune non-member assignees
    expect(latest.effectiveChannelId).toBe("ch_design");
    expect(latest.selectedChannel?.slug).toBe("design");
    expect(latest.channelAgents.map((a) => a.handle)).toEqual(["designer"]);
    expect(latest.assigneeIds).toEqual([]);

    // 2. Background channel snapshot refresh while dialog remains open must not reset user's selected channel
    const refreshedChannels = baseChannels.map((c) => ({ ...c, unreadCount: c.unreadCount + 1 }));
    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: true,
          activeChannelId: "ch_general",
          channels: refreshedChannels,
          agents,
        }),
      );
    });
    expect(latest.effectiveChannelId).toBe("ch_design");

    // 3. Select #ephemeral, close dialog, delete #ephemeral while activeChannelId is a DM, and reopen
    await React.act(async () => {
      latest.setChannelId("ch_ephemeral");
    });
    expect(latest.effectiveChannelId).toBe("ch_ephemeral");

    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: false,
          activeChannelId: "dm_designer",
          channels: refreshedChannels.filter((c) => c.id !== "ch_ephemeral"),
          agents,
        }),
      );
    });
    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: true,
          activeChannelId: "dm_designer",
          channels: refreshedChannels.filter((c) => c.id !== "ch_ephemeral"),
          agents,
        }),
      );
    });
    // Must fall back cleanly to first public channel (#general), never leaving stale deleted ID or DM ID
    expect(latest.effectiveChannelId).toBe("ch_general");
    expect(latest.selectedChannel?.id).toBe("ch_general");

    // 4. Select #design while open, then delete #design while dialog stays open -> falls back cleanly
    await React.act(async () => {
      latest.setChannelId("ch_design");
    });
    expect(latest.effectiveChannelId).toBe("ch_design");

    await React.act(async () => {
      root.render(
        React.createElement(HookHost, {
          open: true,
          activeChannelId: "dm_designer",
          channels: refreshedChannels.filter(
            (c) => c.id !== "ch_ephemeral" && c.id !== "ch_design",
          ),
          agents,
        }),
      );
    });
    expect(latest.effectiveChannelId).toBe("ch_general");
    expect(latest.selectedChannel?.id).toBe("ch_general");
  });

  it("renders nested inline GFM, tables, italics, nested lists, and autolinks in MarkdownView", () => {
    const sampleAgent: AgentProfile = {
      id: "ag_grok",
      handle: "grok",
      name: "grok",
      avatarSeed: "grok",
      description: "",
      runtimeId: "grok",
      modelId: null,
      effort: null,
      serviceTier: null,
      sessionIsolation: "channel",
      cwd: DEFAULT_AGENT_CWD_TEMPLATE,
      systemPrompt: "",
      nativeSessionId: null,
      status: "idle",
      statusDetail: null,
      archivedAt: null,
      createdAt: 1,
    };

    const sampleMd = [
      "##### 五级标题测试",
      "- **链接**：https://juejin.cn/post/7662955846780157998",
      "- **项目**：**[danielgatis/rembg](https://github.com/danielgatis/rembg)**（`birefnet-*` / u2net_cloth_seg）",
      "  - *注意：商用可改用 MIT 的 `birefnet-*` 模型。*",
      "",
      "| 维度 | BG Remove Pro | BGSweep |",
      "|---|---|---|",
      "| **推理位置** | 客户端 WebGPU | 服务端 GPU（`/api/remove-background`） |",
      "",
      "1. **收录范围**：",
      "   - 只收 `rembg` 仓库（https://github.com/danielgatis/rembg）？",
      "   - 收掘金文章？",
      "2. **`category` 分类名**：",
      "   - 复用 `VibeDesign` 里的 **Cache API (`caches`)** 或 **`birefnet-*`**",
      "",
      "参考 [Wiki](https://en.wikipedia.org/wiki/PNG_(file_format)) 与 [Bad](javascript:alert(1)) 以及 ~~旧方案~~ @grok @me",
    ].join("\n");

    const html = renderToStaticMarkup(
      React.createElement(MarkdownView, {
        content: sampleMd,
        agents: [sampleAgent],
      }),
    );

    // 1. Bold wrapping links & inline code renders inner <a data-slot="markdown-link"> and <code>, not raw markdown
    expect(html).toContain('href="https://github.com/danielgatis/rembg"');
    expect(html).not.toContain("[danielgatis/rembg](https://github.com/danielgatis/rembg)");
    expect(html).toContain("<strong><code");
    expect(html).not.toContain("`category`");
    expect(html).not.toContain("`caches`");

    // 2. Italics render <em> even when containing inline code with `*`
    expect(html).toContain("<em");
    expect(html).not.toContain("*注意：");

    // 3. GFM table renders <table data-slot="markdown-table"> with <th> and <td>
    expect(html).toContain('data-slot="markdown-table"');
    expect(html).toContain('data-slot="markdown-header-cell"');
    expect(html).toContain('data-slot="markdown-cell"');
    expect(html).not.toContain("|---|---|---|");

    // 4. Ordered list with indented unordered sub-bullets stays a single <ol> instead of splitting
    const olCount = (html.match(/<ol\b/g) ?? []).length;
    expect(olCount).toBe(1);
    expect(html).toContain("<ul");

    // 5. h5 heading, bare autolinks (with CJK paren trimming), balanced parens in link href, intraword underscores, strikethrough, @mentions, and XSS protocol guard
    expect(html).toContain("<h5");
    expect(html).toContain('href="https://juejin.cn/post/7662955846780157998"');
    expect(html).toContain('href="https://en.wikipedia.org/wiki/PNG_(file_format)"');
    expect(html).toContain("u2net_cloth_seg");
    expect(html).toContain("<del");
    expect(html).toContain("@grok");
    expect(html).toContain("@me");
    expect(html).not.toContain('href="javascript:');
  });

  it("filters tasks strictly by assignee (All, Mine, Unassigned, and individual Agents) rather than creatorId", () => {
    const agentIds = ["ag_dev", "ag_rev", "ag_grok"];
    const sampleTasks = [
      // Created by 'me' but assigned exclusively to @main_developer — must NOT match 'me'
      { id: "t1", creatorId: "me", assigneeId: "ag_dev", assigneeIds: ["ag_dev"] },
      // Created by 'me' and co-assigned to 'me' + @main_reviewer — matches both 'me' and 'ag_rev'
      { id: "t2", creatorId: "me", assigneeId: "me", assigneeIds: ["me", "ag_rev"] },
      // Created by 'me' and unassigned
      { id: "t3", creatorId: "me", assigneeId: null, assigneeIds: [] },
      // Legacy assigneeId-only record
      { id: "t4", creatorId: "me", assigneeId: "ag_dev", assigneeIds: [] },
    ];

    const counts = summarizeTaskAssigneeCounts(sampleTasks, agentIds);
    expect(counts.all).toBe(4);
    expect(counts.me).toBe(1);
    expect(counts.unassigned).toBe(1);
    expect(counts.byAgentId.get("ag_dev")).toBe(2);
    expect(counts.byAgentId.get("ag_rev")).toBe(1);
    expect(counts.byAgentId.get("ag_grok")).toBe(0);

    expect(filterTasksByAssignee(sampleTasks, "all", agentIds).map((t) => t.id)).toEqual([
      "t1",
      "t2",
      "t3",
      "t4",
    ]);
    expect(filterTasksByAssignee(sampleTasks, "me", agentIds).map((t) => t.id)).toEqual([
      "t2",
    ]);
    expect(
      filterTasksByAssignee(sampleTasks, "unassigned", agentIds).map((t) => t.id),
    ).toEqual(["t3"]);
    expect(filterTasksByAssignee(sampleTasks, "ag_dev", agentIds).map((t) => t.id)).toEqual([
      "t1",
      "t4",
    ]);
    expect(filterTasksByAssignee(sampleTasks, "ag_grok", agentIds).map((t) => t.id)).toEqual(
      [],
    );

    // Deleted or unknown agent filter falls back cleanly to 'all'
    expect(resolveTaskAssigneeFilter("ag_deleted", agentIds)).toBe("all");
    expect(
      filterTasksByAssignee(sampleTasks, "ag_deleted", agentIds).map((t) => t.id),
    ).toEqual(["t1", "t2", "t3", "t4"]);
  });
});
