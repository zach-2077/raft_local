import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  normalizeTaskStatus,
  type ArtifactItem,
  type ArtifactKind,
  type ChatMessage,
  type TaskItem,
  type UiLanguage,
} from "@shared/models";
import type { ProcManager } from "../agents/proc-manager";
import type { WakeRouter } from "../agents/wake-router";
import type { WorkspaceStore } from "../db/store";

export interface LoopbackBridgeCallbacks {
  onMessageAdded(message: ChatMessage): void;
  onMessageUpdated?(message: ChatMessage): void;
  onTaskUpdated(task: TaskItem): void;
  onArtifactUpdated(artifact: ArtifactItem): void;
  onArtifactDeleted?(artifactId: string): void;
  onSnapshotChanged?(): void;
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

export class LoopbackBridge {
  readonly #store: WorkspaceStore;
  readonly #wakeRouter: WakeRouter;
  readonly #procManager: ProcManager;
  readonly #callbacks: LoopbackBridgeCallbacks;
  readonly #getLanguage: () => UiLanguage;
  readonly #token: string;
  #server: Server | null = null;
  #url = "";

  constructor(params: {
    store: WorkspaceStore;
    wakeRouter: WakeRouter;
    procManager: ProcManager;
    callbacks: LoopbackBridgeCallbacks;
    getLanguage?: () => UiLanguage;
    token?: string;
  }) {
    this.#store = params.store;
    this.#wakeRouter = params.wakeRouter;
    this.#procManager = params.procManager;
    this.#callbacks = params.callbacks;
    this.#getLanguage = params.getLanguage ?? (() => "zh");
    this.#token = params.token ?? randomBytes(32).toString("hex");
  }

  get token(): string {
    return this.#token;
  }

  get url(): string {
    return this.#url;
  }

  async start(): Promise<{ url: string; token: string }> {
    if (this.#server) {
      return { url: this.#url, token: this.#token };
    }
    const server = createServer((req, res) => {
      void this.#handle(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });

    const addr = server.address() as AddressInfo;
    this.#server = server;
    this.#url = `http://127.0.0.1:${String(addr.port)}`;
    return { url: this.#url, token: this.#token };
  }

  async stop(): Promise<void> {
    if (!this.#server) return;
    const srv = this.#server;
    this.#server = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  #authorized(req: IncomingMessage): boolean {
    const auth = req.headers["authorization"] ?? "";
    const prefix = "Bearer ";
    if (!auth.startsWith(prefix)) return false;
    const incoming = Buffer.from(auth.slice(prefix.length), "utf8");
    const expected = Buffer.from(this.#token, "utf8");
    if (incoming.length !== expected.length) return false;
    return timingSafeEqual(incoming, expected);
  }

  async #readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, unknown>;
  }

  #send(res: ServerResponse, status: number, payload: unknown): void {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(payload));
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.#authorized(req)) {
      this.#send(res, 401, { ok: false, error: "Unauthorized bridge token" });
      return;
    }

    const agentIdHeader = String(req.headers["x-raftlocal-agent-id"] ?? "").trim();
    const turnIdHeader = String(req.headers["x-raftlocal-turn-id"] ?? "").trim() || null;
    const actorId = agentIdHeader || "me";
    const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    try {
      if (req.method === "GET" && pathname === "/api/server/info") {
        const channels = this.#store.listChannels();
        const agents = this.#store.listAgents();
        this.#send(res, 200, { ok: true, channels, agents });
        return;
      }

      if (req.method === "GET" && pathname === "/api/inbox/check") {
        const channels = this.#store.listChannels();
        const unread = channels
          .map((ch) => {
            const msgs = this.#store.getUnreadMessagesForActor(ch.id, actorId, { limit: 20 });
            const unseen = msgs.filter(
              (m) => m.seq > this.#store.getActorLastSeenSeq(ch.id, actorId) && m.authorId !== actorId,
            );
            return {
              channel: ch.kind === "dm" ? ch.name : `#${ch.slug}`,
              channelId: ch.id,
              unreadCount: unseen.length,
              latest: unseen[unseen.length - 1]?.bodyMd.slice(0, 120) ?? null,
            };
          })
          .filter((item) => item.unreadCount > 0);
        this.#send(res, 200, { ok: true, unread });
        return;
      }

      if (req.method === "GET" && pathname === "/api/channel/members") {
        const target = parsedUrl.searchParams.get("target") ?? "#general";
        const { channel } = this.#store.resolveTarget(target);
        const agents = this.#store.listAgents();
        const members = channel.memberIds.map((id) => {
          if (id === "me") return { id: "me", handle: "me", name: "Owner (Human)", kind: "human" };
          const ag = agents.find((a) => a.id === id);
          return {
            id,
            handle: ag?.handle ?? id,
            name: ag?.name ?? id,
            role: ag?.description ?? "",
            kind: "agent",
          };
        });
        this.#send(res, 200, { ok: true, channel: `#${channel.slug}`, members });
        return;
      }

      if (req.method === "GET" && pathname === "/api/message/read") {
        const target = parsedUrl.searchParams.get("target") ?? "#general";
        const unreadOnly = parsedUrl.searchParams.get("unread") === "1";
        const limit = Number(parsedUrl.searchParams.get("limit") ?? "30");
        const { channel, threadRootId } = this.#store.resolveTarget(target);

        const messages = unreadOnly
          ? this.#store.getUnreadMessagesForActor(channel.id, actorId, { threadRootId, limit })
          : this.#store.listMessages(channel.id, { threadRootId, limit });

        if (messages.length > 0) {
          const maxSeq = Math.max(...messages.map((m) => m.seq));
          this.#store.markChannelSeen(channel.id, actorId, maxSeq);
        }
        this.#send(res, 200, { ok: true, channel: `#${channel.slug}`, threadRootId, messages });
        return;
      }

      if (req.method === "POST" && pathname === "/api/message/send") {
        const body = await this.#readJson(req);
        const target = String(body["target"] ?? "#general");
        const bodyMd = String(body["bodyMd"] ?? "").trim();
        const mentions = Array.isArray(body["mentions"])
          ? (body["mentions"] as unknown[]).map(String)
          : [];
        if (!bodyMd) {
          this.#send(res, 400, { ok: false, error: "Message body cannot be empty" });
          return;
        }
        const { channel, threadRootId: parsedThreadRootId } =
          this.#store.resolveTarget(target);
        const turnCtx = this.#wakeRouter.getTurnThreadContext(turnIdHeader);
        const threadRootId =
          parsedThreadRootId ??
          (turnCtx && turnCtx.channelId === channel.id ? turnCtx.threadRootId : null);
        const msg = this.#store.appendMessage({
          channelId: channel.id,
          authorId: actorId,
          threadRootId,
          bodyMd,
          extraMentions: mentions,
        });
        this.#wakeRouter.markTurnRepliedViaCli(turnIdHeader);
        this.#callbacks.onMessageAdded(msg);
        if (actorId !== "me") {
          const ag = this.#store.getAgent(actorId);
          const label = ag ? `@${ag.handle}` : actorId;
          this.#callbacks.onAgentNotification?.({
            title: `${label} 在 ${channel.kind === "dm" ? "私信" : `#${channel.slug}`} 发送了消息`,
            titleEn: `${label} posted in ${channel.kind === "dm" ? "direct message" : `#${channel.slug}`}`,
            body: msg.bodyMd.slice(0, 140),
            channelId: channel.id,
            threadRootId,
          });
        }
        this.#wakeRouter.handleMessagePosted(msg);
        this.#send(res, 200, { ok: true, message: msg });
        return;
      }

      if (req.method === "GET" && pathname === "/api/message/search") {
        const query = parsedUrl.searchParams.get("q") ?? "";
        const target = parsedUrl.searchParams.get("target");
        const channelId = target ? this.#store.resolveTarget(target).channel.id : null;
        const hits = this.#store.searchMessages(query, channelId);
        this.#send(res, 200, { ok: true, hits });
        return;
      }

      if (req.method === "GET" && pathname === "/api/task/list") {
        const channelParam = parsedUrl.searchParams.get("channel");
        const channelId = channelParam ? this.#store.resolveTarget(channelParam).channel.id : null;
        const tasks = this.#store.listTasks(channelId);
        this.#send(res, 200, { ok: true, tasks });
        return;
      }

      if (req.method === "GET" && pathname === "/api/task/view") {
        const ref = parsedUrl.searchParams.get("ref") ?? "";
        const task = this.#store.getTask(ref);
        if (!task) {
          this.#send(res, 404, { ok: false, error: `Task not found: ${ref}` });
          return;
        }
        const messages = this.#store.listMessages(task.channelId, {
          threadRootId: task.sourceMessageId,
          limit: 50,
        });
        this.#send(res, 200, { ok: true, task, messages });
        return;
      }

      if (req.method === "POST" && pathname === "/api/task/create") {
        const body = await this.#readJson(req);
        const target = String(body["target"] ?? "#general");
        const { channel } = this.#store.resolveTarget(target);
        const title = String(body["title"] ?? "").trim();
        if (!title) {
          this.#send(res, 400, { ok: false, error: "Task title is required" });
          return;
        }
        const hadSourceMessage = Boolean(body["messageId"]);
        const rawAssignees = Array.isArray(body["assignees"])
          ? (body["assignees"] as unknown[]).map(String)
          : body["assignee"]
            ? [String(body["assignee"])]
            : [];
        const task = this.#store.createTask({
          channelId: channel.id,
          title,
          description: body["description"] ? String(body["description"]) : "",
          sourceMessageId: body["messageId"] ? String(body["messageId"]) : null,
          assigneeIds: rawAssignees,
          creatorId: actorId,
        });
        const rootMsg = this.#store.getMessage(task.sourceMessageId);
        if (rootMsg) {
          if (hadSourceMessage) {
            this.#callbacks.onMessageUpdated?.(rootMsg);
          } else {
            this.#callbacks.onMessageAdded(rootMsg);
          }
        }
        this.#callbacks.onTaskUpdated(task);
        this.#wakeRouter.handleTaskAssigned(task, actorId);
        this.#send(res, 200, { ok: true, task });
        return;
      }

      if (req.method === "POST" && pathname === "/api/task/update") {
        const body = await this.#readJson(req);
        const ref = String(body["ref"] ?? "");
        const existing = this.#store.getTask(ref);
        if (!existing) {
          this.#send(res, 404, { ok: false, error: `Task not found: ${ref}` });
          return;
        }
        const prevSet = new Set(existing.assigneeIds);
        const hasAssigneePatch =
          body["assignees"] !== undefined || body["assignee"] !== undefined;
        const rawAssignees = Array.isArray(body["assignees"])
          ? (body["assignees"] as unknown[]).map(String)
          : body["assignee"]
            ? [String(body["assignee"])]
            : [];
        const task = this.#store.updateTask({
          taskId: existing.id,
          ...(body["status"] ? { status: normalizeTaskStatus(body["status"]) } : {}),
          ...(body["title"] ? { title: String(body["title"]) } : {}),
          ...(body["description"] !== undefined ? { description: String(body["description"]) } : {}),
          ...(hasAssigneePatch ? { assigneeIds: rawAssignees } : {}),
        });
        this.#callbacks.onTaskUpdated(task);
        const rootMsg = this.#store.getMessage(task.sourceMessageId);
        if (rootMsg) {
          this.#callbacks.onMessageUpdated?.(rootMsg);
        }
        const newlyAdded = task.assigneeIds.filter((id) => !prevSet.has(id));
        if (newlyAdded.length > 0) {
          this.#wakeRouter.handleTaskAssigned(task, actorId, newlyAdded);
        }
        this.#send(res, 200, { ok: true, task });
        return;
      }

      if (req.method === "POST" && pathname === "/api/task/delete") {
        const body = await this.#readJson(req);
        const ref = String(body["ref"] ?? "");
        const deleted = this.#store.deleteTask(ref);
        if (!deleted) {
          this.#send(res, 404, { ok: false, error: `Task not found: ${ref}` });
          return;
        }
        const rootMsg = this.#store.getMessage(deleted.sourceMessageId);
        if (rootMsg) {
          this.#callbacks.onMessageUpdated?.(rootMsg);
        }
        this.#callbacks.onSnapshotChanged?.();
        this.#send(res, 200, { ok: true, deletedRef: deleted.ref });
        return;
      }

      if (req.method === "POST" && pathname === "/api/task/reply") {
        const body = await this.#readJson(req);
        const ref = String(body["ref"] ?? "");
        const bodyMd = String(body["bodyMd"] ?? "").trim();
        const task = this.#store.getTask(ref);
        if (!task) {
          this.#send(res, 404, { ok: false, error: `Task not found: ${ref}` });
          return;
        }
        const msg = this.#store.appendMessage({
          channelId: task.channelId,
          threadRootId: task.sourceMessageId,
          authorId: actorId,
          bodyMd,
        });
        this.#wakeRouter.markTurnRepliedViaCli(turnIdHeader);
        this.#callbacks.onMessageAdded(msg);
        const refreshedTask = this.#store.getTask(task.id);
        if (refreshedTask) {
          this.#callbacks.onTaskUpdated(refreshedTask);
        }
        if (actorId !== "me") {
          const ag = this.#store.getAgent(actorId);
          const label = ag ? `@${ag.handle}` : actorId;
          this.#callbacks.onAgentNotification?.({
            title: `${label} 在任务 ${task.ref} 中回复`,
            titleEn: `${label} replied on task ${task.ref}`,
            body: msg.bodyMd.slice(0, 140),
            channelId: task.channelId,
            threadRootId: task.sourceMessageId,
          });
        }
        this.#wakeRouter.handleMessagePosted(msg);
        this.#send(res, 200, { ok: true, message: msg });
        return;
      }

      if (req.method === "POST" && pathname === "/api/artifact/publish") {
        const body = await this.#readJson(req);
        const target = String(body["target"] ?? "#general");
        const { channel, threadRootId: parsedThreadRootId } =
          this.#store.resolveTarget(target);
        const turnCtx = this.#wakeRouter.getTurnThreadContext(turnIdHeader);
        const threadRootId =
          parsedThreadRootId ??
          (turnCtx && turnCtx.channelId === channel.id ? turnCtx.threadRootId : null);
        const title = String(body["title"] ?? "").trim() || "Untitled Artifact";
        const kind: ArtifactKind = body["kind"] === "html" ? "html" : "markdown";
        const contentText = String(body["contentText"] ?? "");
        const note = body["note"] ? String(body["note"]) : null;
        const artifactId = body["artifactId"] ? String(body["artifactId"]) : null;

        const detail = this.#store.publishArtifact({
          channelId: channel.id,
          artifactId,
          title,
          kind,
          contentText,
          note,
          authorId: actorId,
        });

        const isEn = this.#getLanguage() === "en";
        const msg = this.#store.appendMessage({
          channelId: channel.id,
          threadRootId,
          authorId: actorId,
          bodyMd: isEn
            ? note
              ? `Published artifact **${detail.title}** (v${String(detail.currentVersion)}): ${note}`
              : `Published artifact **${detail.title}** (v${String(detail.currentVersion)})`
            : note
              ? `发布了产物 **${detail.title}** (v${String(detail.currentVersion)})：${note}`
              : `发布了产物 **${detail.title}** (v${String(detail.currentVersion)})`,
          actionCard: {
            kind: "artifact_published",
            artifactId: detail.id,
            title: detail.title,
            artifactKind: detail.kind,
            version: detail.currentVersion,
            note,
          },
        });

        this.#wakeRouter.markTurnRepliedViaCli(turnIdHeader);
        this.#callbacks.onArtifactUpdated(detail);
        this.#callbacks.onMessageAdded(msg);
        if (actorId !== "me") {
          const ag = this.#store.getAgent(actorId);
          const label = ag ? `@${ag.handle}` : actorId;
          this.#callbacks.onAgentNotification?.({
            title: `${label} 发布了产物 ${detail.title} (v${String(detail.currentVersion)})`,
            titleEn: `${label} published artifact ${detail.title} (v${String(detail.currentVersion)})`,
            body: note ?? `频道 #${channel.slug}`,
            bodyEn: note ?? `Channel #${channel.slug}`,
            channelId: channel.id,
            artifactId: detail.id,
          });
        }
        this.#send(res, 200, { ok: true, artifact: detail, message: msg });
        return;
      }

      if (req.method === "GET" && pathname === "/api/artifact/list") {
        const channelParam = parsedUrl.searchParams.get("channel");
        const channelId = channelParam ? this.#store.resolveTarget(channelParam).channel.id : null;
        const artifacts = this.#store.listArtifacts(channelId);
        this.#send(res, 200, { ok: true, artifacts });
        return;
      }

      if (req.method === "POST" && pathname === "/api/artifact/delete") {
        const body = await this.#readJson(req);
        const id = String(body["id"] ?? "").trim();
        const deleted = id ? this.#store.deleteArtifact(id) : null;
        if (!deleted) {
          this.#send(res, 404, { ok: false, error: `Artifact not found: ${id}` });
          return;
        }
        this.#callbacks.onArtifactDeleted?.(deleted.id);
        this.#callbacks.onSnapshotChanged?.();
        this.#send(res, 200, { ok: true, deletedId: deleted.id, title: deleted.title });
        return;
      }

      if (req.method === "GET" && pathname === "/api/artifact/comments") {
        const id = parsedUrl.searchParams.get("id") ?? "";
        const art = this.#store.getArtifact(id);
        if (!art) {
          this.#send(res, 404, { ok: false, error: `Artifact not found: ${id}` });
          return;
        }
        this.#send(res, 200, { ok: true, artifact: art, comments: art.comments });
        return;
      }

      if (req.method === "POST" && pathname === "/api/proc/start") {
        const body = await this.#readJson(req);
        const name = String(body["name"] ?? "job").trim();
        const command = String(body["command"] ?? "").trim();
        if (!command) {
          this.#send(res, 400, { ok: false, error: "Command is required" });
          return;
        }
        const agent = this.#store.getAgent(actorId);
        const cwd = body["cwd"] ? String(body["cwd"]) : agent?.cwd ?? process.cwd();
        const proc = this.#procManager.start({
          agentId: actorId,
          name,
          command,
          cwd,
        });
        this.#send(res, 200, { ok: true, proc });
        return;
      }

      if (req.method === "GET" && pathname === "/api/proc/list") {
        const procs = this.#procManager.list(actorId === "me" ? undefined : actorId);
        this.#send(res, 200, { ok: true, procs });
        return;
      }

      if (req.method === "POST" && pathname === "/api/proc/stop") {
        const body = await this.#readJson(req);
        const name = String(body["name"] ?? "").trim();
        const stopped = this.#procManager.stop(name, actorId === "me" ? undefined : actorId);
        this.#send(res, 200, { ok: true, stopped });
        return;
      }

      this.#send(res, 404, { ok: false, error: `Unknown endpoint: ${String(req.method)} ${pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#send(res, 400, { ok: false, error: msg });
    }
  }
}
