import { BrowserWindow, dialog, ipcMain } from "electron";
import type {
  CommentArtifactInput,
  CreateAgentInput,
  CreateChannelInput,
  CreateTaskInput,
  PublishArtifactInput,
  SendMessageInput,
  UpdateAgentInput,
  UpdateTaskInput,
  WorkspacePushEvent,
} from "@shared/ipc";
import type { RuntimeAvailability, WorkspaceSnapshot } from "@shared/models";
import type { AgentTurnRunner } from "../agents/host";
import type { ProcManager } from "../agents/proc-manager";
import type { WakeRouter } from "../agents/wake-router";
import type { WorkspaceStore } from "../db/store";
import type { JsonlSessionStore } from "../sessions/jsonl-store";

export const PUSH_CHANNEL = "raftlocal:push";

export function broadcastPushEvent(event: WorkspacePushEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(PUSH_CHANNEL, event);
    }
  }
}

export function registerIpcHandlers(deps: {
  dataDir: string;
  store: WorkspaceStore;
  jsonl: JsonlSessionStore;
  host: AgentTurnRunner;
  wakeRouter: WakeRouter;
  procManager: ProcManager;
}): { broadcastSnapshot: () => Promise<void> } {
  let cachedRuntimes: RuntimeAvailability[] | null = null;

  const buildSnapshot = async (): Promise<WorkspaceSnapshot> => {
    if (!cachedRuntimes) {
      cachedRuntimes = await deps.host.listRuntimes();
    }
    return {
      dataDir: deps.dataDir,
      agents: deps.store.listAgents(),
      channels: deps.store.listChannels(),
      tasks: deps.store.listTasks(),
      artifacts: deps.store.listArtifacts(),
      runtimes: cachedRuntimes,
      workingByChannel: deps.wakeRouter.getWorkingByChannel(),
      procs: deps.procManager.list(),
    };
  };

  const broadcastSnapshot = async (): Promise<void> => {
    const snapshot = await buildSnapshot();
    broadcastPushEvent({ type: "snapshot", snapshot });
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

  ipcMain.handle("raftlocal:pickDirectory", async (ev) => {
    const win = BrowserWindow.fromWebContents(ev.sender);
    const res = win
      ? await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"] })
      : await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0] ?? null;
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
        prev.systemPrompt !== updated.systemPrompt)
    ) {
      await deps.host.reconfigureAgent(updated.id);
    }
    await broadcastSnapshot();
    return deps.store.getAgent(updated.id)!;
  });

  ipcMain.handle("raftlocal:stopAgent", async (_ev, agentId: string) => {
    await deps.host.stopAgent(agentId);
    deps.procManager.stopAllForAgent(agentId);
    await broadcastSnapshot();
  });

  ipcMain.handle("raftlocal:resetAgentSession", async (_ev, agentId: string) => {
    await deps.host.resetSession(agentId);
    await broadcastSnapshot();
    return deps.store.getAgent(agentId)!;
  });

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

  ipcMain.handle("raftlocal:createChannel", async (_ev, input: CreateChannelInput) => {
    const channel = deps.store.createChannel(input);
    await broadcastSnapshot();
    return channel;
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
      threadRootId: input.threadRootId ?? null,
      taskId: input.taskId ?? null,
    });

    if (input.createTask) {
      const firstMention = msg.mentions.find((m) => m !== "me");
      const task = deps.store.createTask({
        channelId: input.channelId,
        title: input.bodyMd.split("\n")[0]?.slice(0, 120) || "New Task",
        description: input.bodyMd,
        sourceMessageId: msg.id,
        assigneeId: firstMention ?? null,
        creatorId: "me",
      });
      broadcastPushEvent({ type: "task_updated", task });
      deps.wakeRouter.handleTaskAssigned(task, "me");
    }

    const freshMsg = deps.store.getMessage(msg.id) ?? msg;
    broadcastPushEvent({ type: "message_added", message: freshMsg });
    deps.wakeRouter.handleMessagePosted(freshMsg);
    await broadcastSnapshot();
    return freshMsg;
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
    const task = deps.store.createTask({ ...input, creatorId: "me" });
    broadcastPushEvent({ type: "task_updated", task });
    deps.wakeRouter.handleTaskAssigned(task, "me");
    await broadcastSnapshot();
    return task;
  });

  ipcMain.handle("raftlocal:updateTask", async (_ev, input: UpdateTaskInput) => {
    const prev = deps.store.getTask(input.taskId);
    const task = deps.store.updateTask(input);
    broadcastPushEvent({ type: "task_updated", task });
    if (task.assigneeId && task.assigneeId !== prev?.assigneeId) {
      deps.wakeRouter.handleTaskAssigned(task, "me");
    }
    await broadcastSnapshot();
    return task;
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
    const msg = deps.store.appendMessage({
      channelId: input.channelId,
      authorId: "me",
      bodyMd: input.note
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

  return { broadcastSnapshot };
}
