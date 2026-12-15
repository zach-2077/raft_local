import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from "electron";
import type {
  CommentArtifactInput,
  CreateAgentInput,
  CreateChannelInput,
  CreateTaskInput,
  PublishArtifactInput,
  SaveAttachmentInput,
  SendMessageInput,
  UpdateAgentInput,
  UpdateChannelInput,
  UpdateMessageInput,
  UpdateTaskInput,
  WorkspacePushEvent,
} from "@shared/ipc";
import type {
  AgentInspectInfo,
  RuntimeAvailability,
  WorkspacePreferences,
  WorkspaceSnapshot,
} from "@shared/models";
import type { AgentTurnRunner } from "../agents/host";
import type { ProcManager } from "../agents/proc-manager";
import type { WakeRouter } from "../agents/wake-router";
import type { WorkspaceStore } from "../db/store";
import type { JsonlSessionStore } from "../sessions/jsonl-store";

export const PUSH_CHANNEL = "raftlocal:push";

const DEFAULT_PREFERENCES: WorkspacePreferences = {
  desktopNotifications: true,
  language: "zh",
  replyInThread: true,
  userName: "",
  userAvatarSeed: null,
  userAvatarImageUrl: null,
  fontFamily: "system",
  fontSize: 14,
};

function clampFontSize(val: unknown): number {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    return DEFAULT_PREFERENCES.fontSize;
  }
  return Math.min(20, Math.max(12, Math.round(val)));
}

function isSafeExternalAuthUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function loadPreferences(preferencesPath: string): WorkspacePreferences {
  if (!existsSync(preferencesPath)) return { ...DEFAULT_PREFERENCES };
  try {
    const parsed = JSON.parse(readFileSync(preferencesPath, "utf8")) as Partial<WorkspacePreferences>;
    return {
      desktopNotifications:
        typeof parsed.desktopNotifications === "boolean"
          ? parsed.desktopNotifications
          : DEFAULT_PREFERENCES.desktopNotifications,
      language: parsed.language === "en" ? "en" : "zh",
      replyInThread:
        typeof parsed.replyInThread === "boolean"
          ? parsed.replyInThread
          : DEFAULT_PREFERENCES.replyInThread,
      userName:
        typeof parsed.userName === "string"
          ? parsed.userName.slice(0, 48)
          : DEFAULT_PREFERENCES.userName,
      userAvatarSeed:
        typeof parsed.userAvatarSeed === "string" && parsed.userAvatarSeed.trim()
          ? parsed.userAvatarSeed.trim()
          : null,
      userAvatarImageUrl:
        typeof parsed.userAvatarImageUrl === "string" && parsed.userAvatarImageUrl.trim()
          ? parsed.userAvatarImageUrl.trim()
          : null,
      fontFamily:
        typeof parsed.fontFamily === "string" && parsed.fontFamily.trim()
          ? parsed.fontFamily.trim().slice(0, 64)
          : DEFAULT_PREFERENCES.fontFamily,
      fontSize: clampFontSize(parsed.fontSize),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(
  preferencesPath: string,
  prefs: WorkspacePreferences,
): WorkspacePreferences {
  writeFileSync(preferencesPath, JSON.stringify(prefs, null, 2), "utf8");
  return prefs;
}

export function broadcastPushEvent(event: WorkspacePushEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(PUSH_CHANNEL, event);
    }
  }
}

export function updateDockUnreadBadge(channels: Array<{ unreadCount: number }>): void {
  if (process.platform !== "darwin" || !app.dock) return;
  const total = channels.reduce((sum, ch) => sum + (ch.unreadCount || 0), 0);
  try {
    app.dock.setBadge(total > 0 ? String(total) : "");
  } catch {
    // Ignore dock badge error in headless/smoke environments
  }
}

export function registerIpcHandlers(deps: {
  dataDir: string;
  preferencesPath: string;
  store: WorkspaceStore;
  jsonl: JsonlSessionStore;
  host: AgentTurnRunner;
  wakeRouter: WakeRouter;
  procManager: ProcManager;
}): {
  getPreferences: () => WorkspacePreferences;
  broadcastSnapshot: () => Promise<void>;
  notifyBackgroundEvent: (payload: {
    title: string;
    titleEn?: string;
    body: string;
    bodyEn?: string;
    channelId: string;
    threadRootId?: string | null;
    artifactId?: string | null;
  }) => void;
} {
  let cachedRuntimes: RuntimeAvailability[] | null = null;
  let preferences = loadPreferences(deps.preferencesPath);
  const reportedModelCache = new Map<string, string | null>();

  const enrichAgents = (): WorkspaceSnapshot["agents"] => {
    return deps.store.listAgents().map((ag) => {
      if (ag.modelId && ag.modelId !== "default") {
        return { ...ag, reportedModel: ag.modelId };
      }
      if (!reportedModelCache.has(ag.id) || ag.status === "working") {
        reportedModelCache.set(
          ag.id,
          deps.jsonl.summarizeAgentUsage(ag.id).reportedModel,
        );
      }
      return { ...ag, reportedModel: reportedModelCache.get(ag.id) ?? null };
    });
  };

  const buildSnapshot = async (): Promise<WorkspaceSnapshot> => {
    if (!cachedRuntimes) {
      cachedRuntimes = await deps.host.listRuntimes();
    }
    const channels = deps.store.listChannels();
    updateDockUnreadBadge(channels);
    return {
      dataDir: deps.dataDir,
      computerName: hostname(),
      agents: enrichAgents(),
      channels,
      tasks: deps.store.listTasks(),
      artifacts: deps.store.listArtifacts(),
      runtimes: cachedRuntimes,
      workingByChannel: deps.wakeRouter.getWorkingByChannel(),
      liveStreams: deps.wakeRouter.getLiveStreams(),
      procs: deps.procManager.list(),
      preferences,
    };
  };

  const broadcastSnapshot = async (): Promise<void> => {
    const snapshot = await buildSnapshot();
    broadcastPushEvent({ type: "snapshot", snapshot });
  };

  const notifyBackgroundEvent = (payload: {
    title: string;
    titleEn?: string;
    body: string;
    bodyEn?: string;
    channelId: string;
    threadRootId?: string | null;
    artifactId?: string | null;
  }) => {
    if (process.env["RAFTLOCAL_SMOKE_EXIT"] === "1") return;
    if (!preferences.desktopNotifications || !Notification.isSupported()) return;

    const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
    const anyFocused = wins.some((w) => w.isVisible() && !w.isMinimized() && w.isFocused());
    if (anyFocused) return;

    const isEn = preferences.language === "en";
    try {
      const n = new Notification({
        title: isEn && payload.titleEn ? payload.titleEn : payload.title,
        body: isEn && payload.bodyEn ? payload.bodyEn : payload.body,
      });
      n.on("click", () => {
        const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
        if (win) {
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
        broadcastPushEvent({
          type: "navigate_channel",
          channelId: payload.channelId,
          threadRootId: payload.threadRootId ?? null,
          artifactId: payload.artifactId ?? null,
        });
      });
      n.show();
    } catch {
      // Ignore OS notification error in unsigned dev shell if denied
    }
  };

  ipcMain.handle("raftlocal:getSnapshot", async () => buildSnapshot());

  ipcMain.handle("raftlocal:refreshRuntimes", async () => {
    cachedRuntimes = await deps.host.listRuntimes();
    void broadcastSnapshot();
    return cachedRuntimes;
  });

  ipcMain.handle(
    "raftlocal:listRuntimeModels",
    async (_ev, runtimeId: string, cwd?: string) => {
      return deps.host.listModels(runtimeId, cwd);
    },
  );

  ipcMain.handle("raftlocal:getRuntimeAuthStatus", async (_ev, runtimeId: string) => {
    if (!deps.host.getRuntimeAuthStatus) {
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unknown",
        accountLabel: null,
        detail: null,
      };
    }
    return deps.host.getRuntimeAuthStatus(runtimeId);
  });

  ipcMain.handle("raftlocal:loginRuntime", async (_ev, runtimeId: string) => {
    if (!deps.host.loginRuntime) {
      return {
        runtimeId,
        status: "unsupported",
        accountLabel: null,
        detail: "Runtime sign-in is unavailable",
      };
    }
    const res = await deps.host.loginRuntime(runtimeId, {
      onProgress: (progress) => {
        broadcastPushEvent({ type: "runtime_login_progress", progress });
      },
      onAutoOpenUrl: (url) => {
        if (process.env["RAFTLOCAL_SMOKE_EXIT"] === "1") return;
        if (isSafeExternalAuthUrl(url)) {
          void shell.openExternal(url);
        }
      },
    });
    if (res.status === "logged_in") {
      cachedRuntimes = await deps.host.listRuntimes();
      void broadcastSnapshot();
    }
    return res;
  });

  ipcMain.handle(
    "raftlocal:submitRuntimeLoginInput",
    (_ev, runtimeId: string, value: string) => {
      deps.host.submitRuntimeLoginInput?.(runtimeId, value);
    },
  );

  ipcMain.handle("raftlocal:cancelRuntimeLogin", (_ev, runtimeId: string) => {
    deps.host.cancelRuntimeLogin?.(runtimeId);
  });

  ipcMain.handle("raftlocal:logoutRuntime", async (_ev, runtimeId: string) => {
    if (!deps.host.logoutRuntime) {
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unknown",
        accountLabel: null,
        detail: null,
      };
    }
    return deps.host.logoutRuntime(runtimeId);
  });

  ipcMain.handle("raftlocal:openExternalUrl", async (_ev, url: string) => {
    if (process.env["RAFTLOCAL_SMOKE_EXIT"] === "1") return;
    if (!isSafeExternalAuthUrl(url)) return;
    await shell.openExternal(url);
  });

  ipcMain.handle("raftlocal:pickDirectory", async (ev) => {
    const win = BrowserWindow.fromWebContents(ev.sender);
    const res = win
      ? await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
  });

  ipcMain.handle("raftlocal:saveAttachment", (_ev, input: SaveAttachmentInput) => {
    return deps.store.saveAttachment(input);
  });

  ipcMain.handle("raftlocal:pickAttachments", async (ev) => {
    const win = BrowserWindow.fromWebContents(ev.sender);
    const opts: Electron.OpenDialogOptions = {
      properties: ["openFile", "multiSelections"],
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return [];
    return res.filePaths.map((fp) => deps.store.saveAttachmentFromPath(fp));
  });

  ipcMain.handle("raftlocal:openAttachmentPath", async (_ev, attachmentId: string) => {
    const att = deps.store.getAttachment(attachmentId);
    if (!att) return;
    await shell.openPath(att.filePath);
  });

  ipcMain.handle("raftlocal:createAgent", async (_ev, input: CreateAgentInput) => {
    const agent = deps.store.createAgent(input);
    await broadcastSnapshot();
    return agent;
  });

  ipcMain.handle("raftlocal:updateAgent", async (_ev, input: UpdateAgentInput) => {
    const prev = deps.store.getAgent(input.id);
    const updated = deps.store.updateAgent(input);
    if (
      prev &&
      (prev.handle !== updated.handle ||
        prev.runtimeId !== updated.runtimeId ||
        prev.cwd !== updated.cwd ||
        prev.modelId !== updated.modelId ||
        prev.effort !== updated.effort ||
        prev.serviceTier !== updated.serviceTier ||
        prev.sessionIsolation !== updated.sessionIsolation ||
        prev.systemPrompt !== updated.systemPrompt)
    ) {
      reportedModelCache.delete(updated.id);
      await deps.host.reconfigureAgent(updated.id);
    }
    await broadcastSnapshot();
    return deps.store.getAgent(updated.id)!;
  });

  ipcMain.handle(
    "raftlocal:stopAgent",
    async (_ev, agentId: string, scopeOrChannelId?: string) => {
      await deps.host.stopAgent(agentId, scopeOrChannelId);
      if (!scopeOrChannelId) {
        deps.procManager.stopAllForAgent(agentId);
      }
      await broadcastSnapshot();
    },
  );

  ipcMain.handle(
    "raftlocal:resetAgentSession",
    async (_ev, agentId: string, scopeOrChannelId?: string) => {
      await deps.host.resetSession(agentId, scopeOrChannelId);
      await broadcastSnapshot();
      return deps.store.getAgent(agentId)!;
    },
  );

  const removeAgentFull = async (agentId: string) => {
    await deps.host.removeAgent(agentId);
    deps.procManager.stopAllForAgent(agentId);
    deps.jsonl.deleteAgentFiles(agentId);
    deps.store.deleteAgent(agentId);
    await broadcastSnapshot();
  };

  ipcMain.handle("raftlocal:deleteAgent", async (_ev, agentId: string) => {
    await removeAgentFull(agentId);
  });

  ipcMain.handle("raftlocal:archiveAgent", async (_ev, agentId: string) => {
    await removeAgentFull(agentId);
  });

  ipcMain.handle("raftlocal:getAgentSteps", (_ev, agentId: string) => {
    return deps.jsonl.readSteps(agentId, 200);
  });

  ipcMain.handle("raftlocal:inspectAgent", (_ev, agentId: string): AgentInspectInfo => {
    const agent = deps.store.getAgent(agentId);
    const usage = deps.jsonl.summarizeAgentUsage(agentId);

    const workspaceEntries: AgentInspectInfo["workspaceEntries"] = [];
    if (agent && existsSync(agent.cwd)) {
      try {
        const entries = readdirSync(agent.cwd, { withFileTypes: true }).slice(0, 60);
        for (const ent of entries) {
          if (ent.name === ".DS_Store") continue;
          try {
            const st = statSync(join(agent.cwd, ent.name));
            workspaceEntries.push({
              name: ent.name,
              isDirectory: ent.isDirectory(),
              sizeBytes: ent.isDirectory() ? 0 : st.size,
              updatedAt: st.mtimeMs,
            });
          } catch {
            // Skip unreadable entry
          }
        }
        workspaceEntries.sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
      } catch {
        // Skip unreadable directory
      }
    }

    return {
      usage,
      workspaceEntries,
      sessions: deps.store.listAgentSessions(agentId),
    };
  });

  ipcMain.handle("raftlocal:openPathInFinder", async (_ev, targetPath: string) => {
    if (targetPath && existsSync(targetPath)) {
      await shell.openPath(targetPath);
    }
  });

  ipcMain.handle("raftlocal:createChannel", async (_ev, input: CreateChannelInput) => {
    const channel = deps.store.createChannel(input);
    await broadcastSnapshot();
    return channel;
  });

  ipcMain.handle("raftlocal:updateChannel", async (_ev, input: UpdateChannelInput) => {
    const channel = deps.store.updateChannel(input);
    await broadcastSnapshot();
    return channel;
  });

  ipcMain.handle("raftlocal:deleteChannel", async (_ev, channelId: string) => {
    deps.store.deleteChannel(channelId);
    await broadcastSnapshot();
  });

  ipcMain.handle("raftlocal:openDm", async (_ev, agentId: string) => {
    const dm = deps.store.openDm(agentId);
    await broadcastSnapshot();
    return dm;
  });

  ipcMain.handle(
    "raftlocal:setChannelMembers",
    async (_ev, channelId: string, agentIds: string[]) => {
      const ch = deps.store.setChannelMembers(channelId, agentIds);
      await broadcastSnapshot();
      return ch;
    },
  );

  ipcMain.handle("raftlocal:markChannelRead", async (_ev, channelId: string) => {
    deps.store.markChannelSeen(channelId, "me");
    await broadcastSnapshot();
  });

  ipcMain.handle(
    "raftlocal:listMessages",
    (_ev, channelId: string, opts?: { threadRootId?: string | null; taskId?: string | null }) => {
      return deps.store.listMessages(channelId, opts);
    },
  );

  ipcMain.handle("raftlocal:sendMessage", async (_ev, input: SendMessageInput) => {
    const msg = deps.store.appendMessage({
      channelId: input.channelId,
      authorId: "me",
      bodyMd: input.bodyMd,
      attachments: input.attachments ?? [],
      threadRootId: input.threadRootId ?? null,
      taskId: input.taskId ?? null,
    });

    if (input.createTask) {
      const channel = deps.store.getChannel(input.channelId);
      const validAssigneeIds: string[] = [];
      for (const m of msg.mentions) {
        if (m === "me") continue;
        const mentionedAgent = deps.store.getAgent(m);
        if (
          mentionedAgent &&
          channel?.memberIds.includes(mentionedAgent.id) &&
          !validAssigneeIds.includes(mentionedAgent.id)
        ) {
          validAssigneeIds.push(mentionedAgent.id);
        }
      }
      const fallbackTitle =
        input.bodyMd.split("\n")[0]?.slice(0, 120) ||
        input.attachments?.[0]?.fileName ||
        (preferences.language === "en" ? "New Task" : "新任务");
      const task = deps.store.createTask({
        channelId: input.channelId,
        title: fallbackTitle,
        description: input.bodyMd,
        sourceMessageId: msg.threadRootId ?? msg.id,
        assigneeIds: validAssigneeIds,
        creatorId: "me",
      });
      broadcastPushEvent({ type: "task_updated", task });
    }

    const freshMsg = deps.store.getMessage(msg.id) ?? msg;
    broadcastPushEvent({ type: "message_added", message: freshMsg });
    deps.wakeRouter.handleMessagePosted(freshMsg);
    await broadcastSnapshot();
    return freshMsg;
  });

  ipcMain.handle("raftlocal:updateMessage", async (_ev, input: UpdateMessageInput) => {
    const updated = deps.store.updateMessage(input);
    broadcastPushEvent({ type: "message_updated", message: updated });
    await broadcastSnapshot();
    return updated;
  });

  ipcMain.handle("raftlocal:deleteMessage", async (_ev, messageId: string) => {
    const deleted = deps.store.deleteMessage(messageId);
    if (deleted) {
      broadcastPushEvent({
        type: "message_deleted",
        messageId,
        channelId: deleted.channelId,
        threadRootId: deleted.threadRootId,
        taskId: deleted.taskId,
      });
      await broadcastSnapshot();
    }
  });

  ipcMain.handle(
    "raftlocal:resolveLoopBreaker",
    async (_ev, messageId: string, decision: "continue" | "stop") => {
      deps.wakeRouter.resolveLoopBreaker(messageId, decision);
      await broadcastSnapshot();
    },
  );

  ipcMain.handle("raftlocal:listTasks", (_ev, channelId?: string | null) => {
    return deps.store.listTasks(channelId);
  });

  ipcMain.handle("raftlocal:createTask", async (_ev, input: CreateTaskInput) => {
    const hadSource = Boolean(input.sourceMessageId);
    const task = deps.store.createTask({ ...input, creatorId: "me" });
    const rootMsg = deps.store.getMessage(task.sourceMessageId);
    if (rootMsg) {
      broadcastPushEvent({
        type: hadSource ? "message_updated" : "message_added",
        message: rootMsg,
      });
    }
    broadcastPushEvent({ type: "task_updated", task });
    deps.wakeRouter.handleTaskAssigned(task, "me");
    await broadcastSnapshot();
    return task;
  });

  ipcMain.handle("raftlocal:updateTask", async (_ev, input: UpdateTaskInput) => {
    const prev = deps.store.getTask(input.taskId);
    const prevSet = new Set(prev?.assigneeIds ?? []);
    const task = deps.store.updateTask(input);
    broadcastPushEvent({ type: "task_updated", task });
    const rootMsg = deps.store.getMessage(task.sourceMessageId);
    if (rootMsg) {
      broadcastPushEvent({ type: "message_updated", message: rootMsg });
    }
    const newlyAdded = task.assigneeIds.filter((id) => !prevSet.has(id));
    if (newlyAdded.length > 0) {
      deps.wakeRouter.handleTaskAssigned(task, "me", newlyAdded);
    }
    await broadcastSnapshot();
    return task;
  });

  ipcMain.handle("raftlocal:deleteTask", async (_ev, taskId: string) => {
    const deleted = deps.store.deleteTask(taskId);
    if (deleted) {
      const rootMsg = deps.store.getMessage(deleted.sourceMessageId);
      if (rootMsg) {
        broadcastPushEvent({ type: "message_updated", message: rootMsg });
      }
    }
    await broadcastSnapshot();
  });

  ipcMain.handle("raftlocal:listArtifacts", (_ev, channelId?: string | null) => {
    return deps.store.listArtifacts(channelId);
  });

  ipcMain.handle("raftlocal:getArtifact", (_ev, artifactId: string) => {
    const art = deps.store.getArtifact(artifactId);
    if (!art) throw new Error(`Artifact not found: ${artifactId}`);
    return art;
  });

  ipcMain.handle("raftlocal:publishArtifact", async (_ev, input: PublishArtifactInput) => {
    const detail = deps.store.publishArtifact({ ...input, authorId: "me" });
    const isEn = preferences.language === "en";
    const msg = deps.store.appendMessage({
      channelId: input.channelId,
      authorId: "me",
      bodyMd: isEn
        ? input.note
          ? `Published artifact **${detail.title}** (v${String(detail.currentVersion)}): ${input.note}`
          : `Published artifact **${detail.title}** (v${String(detail.currentVersion)})`
        : input.note
          ? `发布了产物 **${detail.title}** (v${String(detail.currentVersion)})：${input.note}`
          : `发布了产物 **${detail.title}** (v${String(detail.currentVersion)})`,
      actionCard: {
        kind: "artifact_published",
        artifactId: detail.id,
        title: detail.title,
        artifactKind: detail.kind,
        version: detail.currentVersion,
        note: input.note ?? null,
      },
    });
    broadcastPushEvent({ type: "artifact_updated", artifact: detail });
    broadcastPushEvent({ type: "message_added", message: msg });
    await broadcastSnapshot();
    return detail;
  });

  ipcMain.handle("raftlocal:commentArtifact", async (_ev, input: CommentArtifactInput) => {
    const detail = deps.store.addArtifactComment({
      artifactId: input.artifactId,
      authorId: "me",
      bodyMd: input.bodyMd,
    });
    deps.wakeRouter.handleArtifactCommented(detail, "me");
    broadcastPushEvent({ type: "artifact_updated", artifact: detail });
    await broadcastSnapshot();
    return detail;
  });

  ipcMain.handle("raftlocal:deleteArtifact", async (_ev, artifactId: string) => {
    const deleted = deps.store.deleteArtifact(artifactId);
    if (deleted) {
      broadcastPushEvent({ type: "artifact_deleted", artifactId: deleted.id });
    }
    await broadcastSnapshot();
  });

  ipcMain.handle("raftlocal:getActivityFeed", () => {
    return deps.store.getActivityFeed();
  });

  ipcMain.handle("raftlocal:markAllActivityRead", async () => {
    deps.store.markAllActivityRead();
    await broadcastSnapshot();
  });

  ipcMain.handle(
    "raftlocal:searchMessages",
    (_ev, query: string, channelId?: string | null) => {
      return deps.store.searchMessages(query, channelId);
    },
  );

  ipcMain.handle("raftlocal:stopProc", async (_ev, procId: string) => {
    deps.procManager.stop(procId);
    await broadcastSnapshot();
  });

  ipcMain.handle(
    "raftlocal:setPreferences",
    async (_ev, patch: Partial<WorkspacePreferences>) => {
      preferences = savePreferences(deps.preferencesPath, {
        ...preferences,
        ...(typeof patch.desktopNotifications === "boolean"
          ? { desktopNotifications: patch.desktopNotifications }
          : {}),
        ...(patch.language === "en" || patch.language === "zh"
          ? { language: patch.language }
          : {}),
        ...(typeof patch.replyInThread === "boolean"
          ? { replyInThread: patch.replyInThread }
          : {}),
        ...(typeof patch.userName === "string"
          ? { userName: patch.userName.slice(0, 48) }
          : {}),
        ...("userAvatarSeed" in patch
          ? {
              userAvatarSeed:
                typeof patch.userAvatarSeed === "string" && patch.userAvatarSeed.trim()
                  ? patch.userAvatarSeed.trim()
                  : null,
            }
          : {}),
        ...("userAvatarImageUrl" in patch
          ? {
              userAvatarImageUrl:
                typeof patch.userAvatarImageUrl === "string" &&
                patch.userAvatarImageUrl.trim()
                  ? patch.userAvatarImageUrl.trim()
                  : null,
            }
          : {}),
        ...(typeof patch.fontFamily === "string" && patch.fontFamily.trim()
          ? { fontFamily: patch.fontFamily.trim().slice(0, 64) }
          : {}),
        ...(typeof patch.fontSize === "number"
          ? { fontSize: clampFontSize(patch.fontSize) }
          : {}),
      });
      await broadcastSnapshot();
      return preferences;
    },
  );

  ipcMain.handle("raftlocal:pickUserAvatar", async (ev) => {
    const win = BrowserWindow.fromWebContents(ev.sender);
    const opts: Electron.OpenDialogOptions = {
      properties: ["openFile"],
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"],
        },
      ],
    };
    const res = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0 || !res.filePaths[0]) {
      return null;
    }
    const saved = deps.store.saveAttachmentFromPath(res.filePaths[0]);
    preferences = savePreferences(deps.preferencesPath, {
      ...preferences,
      userAvatarImageUrl: saved.mediaUrl,
    });
    await broadcastSnapshot();
    return saved.mediaUrl;
  });

  return { getPreferences: () => preferences, broadcastSnapshot, notifyBackgroundEvent };
}
