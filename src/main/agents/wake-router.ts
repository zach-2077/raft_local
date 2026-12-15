import { randomUUID } from "node:crypto";
import {
  resolveAgentSessionScopeKey,
  type AgentProfile,
  type ArtifactDetail,
  type ChatMessage,
  type LiveAgentStream,
  type LoopBreakerCard,
  type TaskItem,
  type UiLanguage,
} from "@shared/models";
import type { WorkspaceStore } from "../db/store";
import type { AgentTurnRunner } from "./host";

export const MAX_CONSECUTIVE_AGENT_TURNS = 4;

export interface WakeRouterCallbacks {
  onMessageAdded(message: ChatMessage): void;
  onMessageUpdated(message: ChatMessage): void;
  onWorkingChanged(workingByChannel: Record<string, string[]>): void;
  onLiveStreamsChanged?(liveStreams: LiveAgentStream[]): void;
  onAgentNotification?(payload: {
    title: string;
    titleEn?: string;
    body: string;
    bodyEn?: string;
    channelId: string;
    threadRootId?: string | null;
    artifactId?: string | null;
  }): void;
}

interface WakeJob {
  agentId: string;
  channelId: string;
  threadRootId: string | null;
  taskId: string | null;
  artifactId: string | null;
  reason: "mention" | "dm" | "task_assigned" | "artifact_comment";
}

export class WakeRouter {
  readonly #store: WorkspaceStore;
  readonly #runner: AgentTurnRunner;
  readonly #callbacks: WakeRouterCallbacks;
  readonly #getLanguage: () => UiLanguage;
  readonly #getReplyInThread: () => boolean;
  readonly #agentQueues = new Map<string, Promise<void>>();
  readonly #workingByChannel = new Map<string, Map<string, number>>();
  readonly #liveStreams = new Map<string, LiveAgentStream>();
  readonly #repliedTurnIds = new Set<string>();
  #streamFlushTimer: ReturnType<typeof setTimeout> | null = null;

  #bridgeUrl = "";
  #bridgeToken = "";
  #cliBinDir = "";
  #cliBinPath = "";

  constructor(params: {
    store: WorkspaceStore;
    runner: AgentTurnRunner;
    callbacks: WakeRouterCallbacks;
    getLanguage?: () => UiLanguage;
    getReplyInThread?: () => boolean;
  }) {
    this.#store = params.store;
    this.#runner = params.runner;
    this.#callbacks = params.callbacks;
    this.#getLanguage = params.getLanguage ?? (() => "zh");
    this.#getReplyInThread = params.getReplyInThread ?? (() => true);
  }

  configureBridge(params: {
    bridgeUrl: string;
    bridgeToken: string;
    cliBinDir: string;
    cliBinPath: string;
  }): void {
    this.#bridgeUrl = params.bridgeUrl;
    this.#bridgeToken = params.bridgeToken;
    this.#cliBinDir = params.cliBinDir;
    this.#cliBinPath = params.cliBinPath;
  }

  markTurnRepliedViaCli(turnId: string | null | undefined): void {
    if (turnId) {
      this.#repliedTurnIds.add(turnId);
      const stream = this.#liveStreams.get(turnId);
      if (stream && !stream.repliedViaCli) {
        stream.repliedViaCli = true;
        stream.updatedAt = Date.now();
        this.#emitLiveStreamsNow();
      }
    }
  }

  getLiveStreams(): LiveAgentStream[] {
    return [...this.#liveStreams.values()];
  }

  getTurnThreadContext(turnId: string | null | undefined): {
    channelId: string;
    threadRootId: string | null;
    taskId: string | null;
  } | null {
    if (!turnId) return null;
    const stream = this.#liveStreams.get(turnId);
    if (!stream) return null;
    return {
      channelId: stream.channelId,
      threadRootId: stream.threadRootId,
      taskId: stream.taskId,
    };
  }

  #scheduleLiveStreamsEmit(): void {
    if (this.#streamFlushTimer) return;
    this.#streamFlushTimer = setTimeout(() => {
      this.#streamFlushTimer = null;
      this.#callbacks.onLiveStreamsChanged?.(this.getLiveStreams());
    }, 65);
  }

  #emitLiveStreamsNow(): void {
    if (this.#streamFlushTimer) {
      clearTimeout(this.#streamFlushTimer);
      this.#streamFlushTimer = null;
    }
    this.#callbacks.onLiveStreamsChanged?.(this.getLiveStreams());
  }

  getWorkingByChannel(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const [chId, counts] of this.#workingByChannel.entries()) {
      if (counts.size > 0) {
        out[chId] = [...counts.keys()];
      }
    }
    return out;
  }

  /**
   * Called after any message (from human "me" or an agent) is persisted in SQLite.
   */
  handleMessagePosted(message: ChatMessage): void {
    const channel = this.#store.getChannel(message.channelId);
    if (!channel) return;

    if (message.authorId === "me") {
      this.#store.resetConsecutiveAgentTurns(channel.id);
    }

    const candidateRootId = message.threadRootId ?? message.id;
    const linkedTasks = this.#store.getTasksForThreadRoot(channel.id, candidateRootId);

    // Determine target agents to wake (strictly restricted to members of this channel)
    const targetAgents = new Map<string, WakeJob["reason"]>();
    const memberSet = new Set(channel.memberIds);

    if (channel.kind === "dm" && channel.dmAgentId && message.authorId === "me") {
      const dmAgent = this.#store.getAgent(channel.dmAgentId);
      if (dmAgent && !dmAgent.archivedAt) {
        targetAgents.set(dmAgent.id, "dm");
      }
    }

    for (const handle of message.mentions) {
      if (handle === "me") continue;
      const agent = this.#store.getAgent(handle);
      if (
        agent &&
        !agent.archivedAt &&
        agent.id !== message.authorId &&
        memberSet.has(agent.id)
      ) {
        targetAgents.set(agent.id, "mention");
      }
    }

    if (message.authorId === "me" && targetAgents.size === 0 && linkedTasks.length > 0) {
      for (const task of linkedTasks) {
        for (const assigneeId of task.assigneeIds) {
          if (assigneeId === "me") continue;
          const assignee = this.#store.getAgent(assigneeId);
          if (assignee && !assignee.archivedAt && memberSet.has(assignee.id)) {
            targetAgents.set(assignee.id, "task_assigned");
          }
        }
      }
    }

    if (targetAgents.size === 0) return;

    const effectiveThreadRootId =
      message.threadRootId ??
      (linkedTasks.length > 0 || (channel.kind === "channel" && this.#getReplyInThread())
        ? message.id
        : null);
    const primaryTaskId = message.taskId ?? linkedTasks[0]?.id ?? null;

    // Loop-breaker check when an agent tries to wake another agent
    if (message.authorId !== "me") {
      const count = this.#store.incrementConsecutiveAgentTurns(channel.id);
      if (count >= MAX_CONSECUTIVE_AGENT_TURNS) {
        const pausedHandles = [...targetAgents.keys()]
          .map((id) => this.#store.getAgent(id)?.handle)
          .filter((h): h is string => Boolean(h));
        const card: LoopBreakerCard = {
          kind: "loop_breaker",
          pausedMentions: pausedHandles,
          sourceMessageId: message.id,
          threadRootId: effectiveThreadRootId,
          resolved: null,
        };
        const pausedList = pausedHandles.map((h) => `@${h}`).join(" ");
        const isEn = this.#getLanguage() === "en";
        const noticeMsg = this.#store.appendMessage({
          channelId: channel.id,
          authorId: message.authorId,
          threadRootId: effectiveThreadRootId,
          bodyMd: isEn
            ? `Agents have exchanged ${String(MAX_CONSECUTIVE_AGENT_TURNS)} consecutive automated turns. Paused waking ${pausedList}.`
            : `Agent 之间已连续自动对话 ${String(MAX_CONSECUTIVE_AGENT_TURNS)} 轮，已自动暂停唤醒 ${pausedList}。`,
          actionCard: card,
        });
        this.#callbacks.onMessageAdded(noticeMsg);
        return;
      }
    }

    for (const [agentId, reason] of targetAgents.entries()) {
      this.#enqueue({
        agentId,
        channelId: channel.id,
        threadRootId: effectiveThreadRootId,
        taskId: primaryTaskId,
        artifactId: null,
        reason,
      });
    }
  }

  handleTaskAssigned(
    task: TaskItem,
    actorId: string,
    targetAssigneeIds?: readonly string[],
  ): void {
    const candidates = targetAssigneeIds ?? task.assigneeIds;
    if (candidates.length === 0) return;
    const channel = this.#store.getChannel(task.channelId);
    if (!channel) return;

    let resetDone = false;
    for (const assigneeId of candidates) {
      if (!assigneeId || assigneeId === "me" || assigneeId === actorId) {
        continue;
      }
      const agent = this.#store.getAgent(assigneeId);
      if (!agent || agent.archivedAt || !channel.memberIds.includes(agent.id)) {
        continue;
      }

      if (actorId === "me" && !resetDone) {
        this.#store.resetConsecutiveAgentTurns(task.channelId);
        resetDone = true;
      }

      this.#enqueue({
        agentId: agent.id,
        channelId: task.channelId,
        threadRootId: task.sourceMessageId,
        taskId: task.id,
        artifactId: null,
        reason: "task_assigned",
      });
    }
  }

  handleArtifactCommented(artifact: ArtifactDetail, commentAuthorId: string): void {
    if (artifact.createdBy === "me" || artifact.createdBy === commentAuthorId) {
      return;
    }
    const channel = this.#store.getChannel(artifact.channelId);
    const agent = this.#store.getAgent(artifact.createdBy);
    if (!agent || agent.archivedAt || !channel || !channel.memberIds.includes(agent.id)) {
      return;
    }

    if (commentAuthorId === "me") {
      this.#store.resetConsecutiveAgentTurns(artifact.channelId);
    }

    this.#enqueue({
      agentId: agent.id,
      channelId: artifact.channelId,
      threadRootId: null,
      taskId: null,
      artifactId: artifact.id,
      reason: "artifact_comment",
    });
  }

  resolveLoopBreaker(messageId: string, decision: "continue" | "stop"): void {
    const msg = this.#store.getMessage(messageId);
    if (!msg || msg.actionCard?.kind !== "loop_breaker") return;
    if (msg.actionCard.resolved !== null) return;

    const updatedCard: LoopBreakerCard = {
      ...msg.actionCard,
      resolved: decision === "continue" ? "continued" : "stopped",
    };
    const updated = this.#store.updateMessageActionCard(msg.id, updatedCard);
    this.#callbacks.onMessageUpdated(updated);

    if (decision === "continue") {
      const channel = this.#store.getChannel(msg.channelId);
      this.#store.resetConsecutiveAgentTurns(msg.channelId);
      for (const handle of msg.actionCard.pausedMentions) {
        const agent = this.#store.getAgent(handle);
        if (agent && !agent.archivedAt && channel?.memberIds.includes(agent.id)) {
          this.#enqueue({
            agentId: agent.id,
            channelId: msg.channelId,
            threadRootId: msg.actionCard.threadRootId,
            taskId: msg.taskId,
            artifactId: null,
            reason: "mention",
          });
        }
      }
    }
  }

  /** Wait for all currently queued agent turns (helpful in tests and clean shutdown). */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.#agentQueues.values()]);
  }

  #enqueue(job: WakeJob): void {
    const agent = this.#store.getAgent(job.agentId);
    const scopeKey = resolveAgentSessionScopeKey(
      agent?.sessionIsolation ?? "channel",
      {
        channelId: job.channelId,
        threadRootId: job.threadRootId,
        taskId: job.taskId,
      },
    );
    const queueKey = `${job.agentId}::${scopeKey}`;
    const prev = this.#agentQueues.get(queueKey) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        await this.#executeWake(job);
      })
      .finally(() => {
        if (this.#agentQueues.get(queueKey) === next) {
          this.#agentQueues.delete(queueKey);
        }
      });
    this.#agentQueues.set(queueKey, next);
  }

  async #executeWake(job: WakeJob): Promise<void> {
    const agent = this.#store.getAgent(job.agentId);
    const channel = this.#store.getChannel(job.channelId);
    if (
      !agent ||
      agent.archivedAt ||
      !channel ||
      (channel.kind === "channel" && !channel.memberIds.includes(agent.id))
    ) {
      return;
    }

    const scopeKey = resolveAgentSessionScopeKey(agent.sessionIsolation, {
      channelId: channel.id,
      threadRootId: job.threadRootId,
      taskId: job.taskId,
    });

    const turnId = `turn_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const bridgeFilePath = this.#runner.writeAgentBridgeFile({
      agentId: agent.id,
      scopeKey,
      channelId: channel.id,
      threadRootId: job.threadRootId,
      taskId: job.taskId,
      turnId,
      bridgeUrl: this.#bridgeUrl,
      bridgeToken: this.#bridgeToken,
    });

    const unread = this.#store.getUnreadMessagesForActor(channel.id, agent.id, {
      threadRootId: job.threadRootId,
      taskId: job.taskId,
    });
    const maxSeqBeforeTurn =
      unread.length > 0 ? Math.max(...unread.map((m) => m.seq)) : undefined;

    const images = unread
      .flatMap((m) => m.attachments ?? [])
      .filter((att) => att.isImage)
      .map((att) => ({
        path: att.filePath,
        mediaType: att.mimeType,
      }));

    const prompt = this.#buildWakePrompt({
      agent,
      channelSlug: channel.slug,
      channelKind: channel.kind,
      channelDescription: channel.description,
      channelMemberIds: channel.memberIds,
      threadRootId: job.threadRootId,
      taskId: job.taskId,
      artifactId: job.artifactId,
      reason: job.reason,
      unread,
      bridgeFilePath,
    });

    const now = Date.now();
    const liveStream: LiveAgentStream = {
      turnId,
      agentId: agent.id,
      channelId: channel.id,
      threadRootId: job.threadRootId,
      taskId: job.taskId,
      sessionScopeKey: scopeKey,
      streamingText: "",
      activeToolTitle: "Starting turn…",
      activeToolDetail: null,
      repliedViaCli: false,
      startedAt: now,
      updatedAt: now,
    };
    this.#liveStreams.set(turnId, liveStream);
    this.#emitLiveStreamsNow();

    this.#setWorking(channel.id, agent.id, true);
    try {
      const result = await this.#runner.runTurn({
        agent,
        scopeKey,
        channelId: channel.id,
        threadRootId: job.threadRootId,
        taskId: job.taskId,
        prompt,
        ...(images.length > 0 ? { images } : {}),
        turnId,
        bridgeUrl: this.#bridgeUrl,
        bridgeToken: this.#bridgeToken,
        cliBinDir: this.#cliBinDir,
        cliBinPath: this.#cliBinPath,
        onStreamDelta: (delta) => {
          const current = this.#liveStreams.get(turnId);
          if (!current) return;
          if (delta.textDelta) {
            current.streamingText += delta.textDelta;
          }
          if (delta.toolTitle !== undefined) {
            current.activeToolTitle = delta.toolTitle;
          }
          if (delta.toolDetail !== undefined) {
            current.activeToolDetail = delta.toolDetail;
          }
          current.updatedAt = Date.now();
          this.#scheduleLiveStreamsEmit();
        },
      });

      if (maxSeqBeforeTurn !== undefined) {
        this.#store.markChannelSeen(channel.id, agent.id, maxSeqBeforeTurn);
      }

      const usedCli = this.#repliedTurnIds.has(turnId);
      this.#repliedTurnIds.delete(turnId);

      // Fallback: if the agent answered directly in assistant output without calling lraft message send
      if (!usedCli && !result.aborted && result.text.trim() !== "") {
        const posted = this.#store.appendMessage({
          channelId: channel.id,
          authorId: agent.id,
          threadRootId: job.threadRootId,
          bodyMd: result.text.trim(),
        });
        this.#callbacks.onMessageAdded(posted);
        this.#callbacks.onAgentNotification?.({
          title: `@${agent.handle} 在 ${channel.kind === "dm" ? "私信" : `#${channel.slug}`} 回复了你`,
          titleEn: `@${agent.handle} replied in ${channel.kind === "dm" ? "direct message" : `#${channel.slug}`}`,
          body: posted.bodyMd.slice(0, 140),
          channelId: channel.id,
          threadRootId: job.threadRootId,
        });
        this.handleMessagePosted(posted);
      } else if (result.error) {
        this.#callbacks.onAgentNotification?.({
          title: `@${agent.handle} 运行出错`,
          titleEn: `@${agent.handle} encountered an error`,
          body: result.error.slice(0, 140),
          channelId: channel.id,
          threadRootId: job.threadRootId,
        });
      }
    } finally {
      this.#liveStreams.delete(turnId);
      this.#emitLiveStreamsNow();
      this.#setWorking(channel.id, agent.id, false);
    }
  }

  #setWorking(channelId: string, agentId: string, working: boolean): void {
    let counts = this.#workingByChannel.get(channelId);
    if (!counts) {
      counts = new Map<string, number>();
      this.#workingByChannel.set(channelId, counts);
    }
    const prev = counts.get(agentId) ?? 0;
    if (working) {
      counts.set(agentId, prev + 1);
    } else if (prev <= 1) {
      counts.delete(agentId);
      if (counts.size === 0) {
        this.#workingByChannel.delete(channelId);
      }
    } else {
      counts.set(agentId, prev - 1);
    }
    this.#callbacks.onWorkingChanged(this.getWorkingByChannel());
  }

  #authorLabel(authorId: string): string {
    if (authorId === "me") return "@me (Owner)";
    const ag = this.#store.getAgent(authorId);
    return ag ? `@${ag.handle} (${ag.name})` : authorId;
  }

  #buildWakePrompt(params: {
    agent: AgentProfile;
    channelSlug: string;
    channelKind: "channel" | "dm";
    channelDescription: string;
    channelMemberIds: string[];
    threadRootId: string | null;
    taskId: string | null;
    artifactId: string | null;
    reason: WakeJob["reason"];
    unread: ChatMessage[];
    bridgeFilePath: string;
  }): string {
    const cliCmd = `"${this.#cliBinPath}" --bridge "${params.bridgeFilePath}"`;
    const baseTarget =
      params.channelKind === "dm"
        ? params.threadRootId
          ? `dm:@${params.agent.handle}:${params.threadRootId}`
          : `dm:@${params.agent.handle}`
        : params.threadRootId
          ? `#${params.channelSlug}:${params.threadRootId}`
          : `#${params.channelSlug}`;

    const memberSet = new Set(params.channelMemberIds);
    const peers = this.#store
      .listAgents()
      .filter((a) => a.id !== params.agent.id && memberSet.has(a.id))
      .map((a) => `@${a.handle} (${a.name}${a.description ? `: ${a.description}` : ""})`);

    const lines: string[] = [
      `[RaftLocal Wake Notification]`,
      `Your identity: @${params.agent.handle} (${params.agent.name})`,
      params.agent.description ? `Your role: ${params.agent.description}` : "",
      params.agent.systemPrompt ? `Custom instructions: ${params.agent.systemPrompt}` : "",
      `Working directory: ${params.agent.cwd}`,
      `Target conversation: ${baseTarget}${params.channelDescription ? ` (${params.channelDescription})` : ""}`,
      peers.length > 0 ? `Peer agents in workspace: ${peers.join(", ")}` : "",
      "",
    ].filter(Boolean);

    if (params.taskId) {
      const task = this.#store.getTask(params.taskId);
      if (task) {
        const assigneeLabels = task.assigneeIds.map((id) => this.#authorLabel(id));
        lines.push(
          `Assigned Task ${task.ref}: ${task.title} [status=${task.status}]`,
          assigneeLabels.length > 0 ? `Task assignees: ${assigneeLabels.join(", ")}` : "",
          task.description ? `Task details: ${task.description}` : "",
          "",
        );
      }
    }

    if (params.artifactId) {
      const art = this.#store.getArtifact(params.artifactId);
      if (art) {
        const recentComments = art.comments.slice(-5);
        lines.push(
          `Artifact feedback on "${art.title}" (id=${art.id}, current=v${String(art.currentVersion)}, kind=${art.kind}):`,
          ...recentComments.map(
            (c) => `  - ${this.#authorLabel(c.authorId)} on v${String(c.version)}: ${c.bodyMd}`,
          ),
          `Publish an updated revision with: ${cliCmd} artifact publish --target "#${params.channelSlug}" --id "${art.id}" --title "${art.title}" --file <path> --note "what changed"`,
          "",
        );
      }
    }

    lines.push("Unread / recent messages:");
    for (const m of params.unread) {
      lines.push(`[msg=${m.id.slice(0, 10)}] ${this.#authorLabel(m.authorId)}:`);
      if (m.bodyMd) {
        lines.push(m.bodyMd);
      }
      if (m.attachments && m.attachments.length > 0) {
        for (const att of m.attachments) {
          lines.push(
            `[Attachment: ${att.fileName} (${att.mimeType}, ${String(att.sizeBytes)} bytes) -> local file path: ${att.filePath}]`,
          );
        }
      }
      lines.push("---");
    }

    lines.push(
      "",
      "How to respond & collaborate via RaftLocal CLI:",
      `- Send your reply to this conversation:`,
      `  ${cliCmd} message send --target "${baseTarget}" <<'RAFTMSG'`,
      `  <your markdown reply; mention a peer like @peer-handle only when handing off work>`,
      `  RAFTMSG`,
      `- Read more context: ${cliCmd} message read --target "${baseTarget}" --limit 30`,
      `- Manage tasks: ${cliCmd} task list --channel "#${params.channelSlug}" | ${cliCmd} task create --target "#${params.channelSlug}" --title "..." | ${cliCmd} task update --ref "#${params.channelSlug}:#1" --status backlog|todo|in_progress|in_review|done|closed`,
      `- Manage artifacts: ${cliCmd} artifact list --channel "#${params.channelSlug}" | ${cliCmd} artifact publish --target "#${params.channelSlug}" --title "..." --file <path> | ${cliCmd} artifact delete --id <artifactId>`,
      `- Manage background dev servers: ${cliCmd} proc start --name dev -- <cmd> | ${cliCmd} proc list | ${cliCmd} proc stop --name dev`,
    );

    return lines.join("\n");
  }
}
