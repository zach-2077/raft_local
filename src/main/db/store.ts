import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  CreateAgentInput,
  CreateChannelInput,
  CreateTaskInput,
  PublishArtifactInput,
  SaveAttachmentInput,
  UpdateAgentInput,
  UpdateChannelInput,
  UpdateMessageInput,
  UpdateTaskInput,
} from "@shared/ipc";
import {
  normalizeSessionIsolation,
  normalizeTaskStatus,
  type ActivityFeedEntry,
  type ActorId,
  type AgentProfile,
  type AgentRunStatus,
  type AgentSessionBinding,
  type AgentSessionScopeKind,
  type ArtifactComment,
  type ArtifactDetail,
  type ArtifactItem,
  type ArtifactKind,
  type ArtifactVersionInfo,
  type ChannelInfo,
  type ChannelKind,
  type ChatMessage,
  type MessageActionCardData,
  type MessageAttachmentItem,
  type SearchHit,
  type TaskBadgeSummary,
  type TaskItem,
  type TaskStatus,
} from "@shared/models";
import { applyMigrations } from "./schema";
import { resolveAgentCwd } from "../data-dir";

export function extractMentions(text: string): string[] {
  const withoutFences = text.replace(/```[\s\S]*?```/g, " ");
  const matches = withoutFences.matchAll(/(?:^|[^a-zA-Z0-9_/-])@([a-zA-Z0-9_-]{1,32})/g);
  const handles = new Set<string>();
  for (const m of matches) {
    const h = m[1]?.toLowerCase();
    if (h) handles.add(h);
  }
  return [...handles];
}

export function sanitizeHandle(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned || cleaned === "me" || cleaned === "all") {
    throw new Error(`Invalid agent handle: "${raw}"`);
  }
  return cleaned;
}

export function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) {
    throw new Error(`Invalid channel slug: "${raw}"`);
  }
  return cleaned;
}

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".json": "application/json",
  ".html": "text/html",
  ".csv": "text/csv",
  ".ts": "text/plain",
  ".tsx": "text/plain",
  ".js": "text/plain",
  ".py": "text/plain",
  ".log": "text/plain",
};

export function guessMimeType(fileName: string, fallback = "application/octet-stream"): string {
  const ext = extname(fileName).toLowerCase();
  return MIME_BY_EXT[ext] ?? fallback;
}

export class WorkspaceStore {
  readonly #db: DatabaseSync;
  readonly #artifactsDir: string;
  readonly #attachmentsDir: string;
  readonly #agentWorkspacesDir: string | undefined;

  constructor(
    dbPath: string,
    artifactsDir: string,
    agentWorkspacesDir?: string,
    attachmentsDir?: string,
  ) {
    mkdirSync(dirname(dbPath), { recursive: true });
    mkdirSync(artifactsDir, { recursive: true });
    const resolvedAttachmentsDir = attachmentsDir ?? join(dirname(dbPath), "attachments");
    mkdirSync(resolvedAttachmentsDir, { recursive: true });
    this.#artifactsDir = artifactsDir;
    this.#attachmentsDir = resolvedAttachmentsDir;
    this.#agentWorkspacesDir = agentWorkspacesDir;
    this.#db = new DatabaseSync(dbPath);
    applyMigrations(this.#db);
    this.#ensureDefaultChannel();
    this.#purgeArchivedAgents();
  }

  close(): void {
    this.#db.close();
  }

  #tx<T>(fn: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const res = fn();
      this.#db.exec("COMMIT");
      return res;
    } catch (err) {
      this.#db.exec("ROLLBACK");
      throw err;
    }
  }

  #ensureDefaultChannel(): void {
    const existing = this.#db
      .prepare("SELECT id FROM channels WHERE kind = 'channel' LIMIT 1")
      .get();
    if (existing) return;

    const now = Date.now();
    const channelId = "ch_general";
    this.#tx(() => {
      this.#db
        .prepare(
          `INSERT INTO channels (id, kind, slug, name, description, created_at)
           VALUES (?, 'channel', 'general', 'general', '你与本地 Agent 团队的默认协作频道', ?)`,
        )
        .run(channelId, now);
      this.#db
        .prepare(
          `INSERT INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
           VALUES (?, 'me', 0, 0)`,
        )
        .run(channelId);
    });
  }

  // ---- Agents ----

  listAgents(includeArchived = false): AgentProfile[] {
    const rows = this.#db
      .prepare(
        includeArchived
          ? "SELECT * FROM agents ORDER BY created_at ASC"
          : "SELECT * FROM agents WHERE archived_at IS NULL ORDER BY created_at ASC",
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.#mapAgent(r));
  }

  getAgent(idOrHandle: string, includeArchived = false): AgentProfile | null {
    const clean = idOrHandle.replace(/^@/, "").toLowerCase();
    const row = this.#db
      .prepare(
        includeArchived
          ? "SELECT * FROM agents WHERE id = ? OR lower(handle) = ? LIMIT 1"
          : "SELECT * FROM agents WHERE archived_at IS NULL AND (id = ? OR lower(handle) = ?) LIMIT 1",
      )
      .get(idOrHandle, clean) as Record<string, unknown> | undefined;
    return row ? this.#mapAgent(row) : null;
  }

  createAgent(input: CreateAgentInput): AgentProfile {
    const handle = sanitizeHandle(input.handle);
    if (this.getAgent(handle)) {
      throw new Error(`Agent @${handle} already exists`);
    }
    const id = `ag_${randomUUID().slice(0, 12)}`;
    const resolvedCwd = resolveAgentCwd(input.cwd, id, this.#agentWorkspacesDir);
    if (resolvedCwd.ensureExists) {
      mkdirSync(resolvedCwd.cwd, { recursive: true });
    }
    const now = Date.now();
    const avatarSeed = input.avatarSeed?.trim() || handle;
    const sessionIsolation = normalizeSessionIsolation(input.sessionIsolation);
    this.#tx(() => {
      this.#db
        .prepare(
          `INSERT INTO agents (
            id, handle, name, avatar_seed, description, runtime_id, model_id,
            effort, service_tier, session_isolation, cwd, system_prompt, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?)`,
        )
        .run(
          id,
          handle,
          input.name.trim() || handle,
          avatarSeed,
          (input.description ?? "").trim(),
          input.runtimeId,
          input.modelId?.trim() || null,
          input.effort?.trim() || null,
          input.serviceTier?.trim() || null,
          sessionIsolation,
          resolvedCwd.cwd,
          (input.systemPrompt ?? "").trim(),
          now,
        );

      // Join default #general automatically and pre-create DM channel
      const general = this.#db
        .prepare("SELECT id FROM channels WHERE slug = 'general' LIMIT 1")
        .get() as { id?: string } | undefined;
      if (general?.id) {
        const maxSeq = this.#maxChannelSeq(general.id);
        this.#db
          .prepare(
            `INSERT OR IGNORE INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
             VALUES (?, ?, ?, 0)`,
          )
          .run(general.id, id, maxSeq);
      }
      this.#ensureDmChannelInTx(id, handle, input.name.trim() || handle, now);
    });
    return this.getAgent(id)!;
  }

  updateAgent(input: UpdateAgentInput): AgentProfile {
    const current = this.getAgent(input.id);
    if (!current) throw new Error(`Unknown agent: ${input.id}`);

    const nextHandle =
      input.handle !== undefined ? sanitizeHandle(input.handle) : current.handle;
    if (nextHandle !== current.handle) {
      const conflict = this.getAgent(nextHandle, true);
      if (conflict && conflict.id !== current.id) {
        throw new Error(`Agent @${nextHandle} already exists`);
      }
    }

    const nextName =
      input.name !== undefined ? input.name.trim() || nextHandle : current.name;
    let nextCwd = current.cwd;
    if (input.cwd !== undefined) {
      const resolvedCwd = resolveAgentCwd(input.cwd, current.id, this.#agentWorkspacesDir);
      if (resolvedCwd.ensureExists) {
        mkdirSync(resolvedCwd.cwd, { recursive: true });
      }
      nextCwd = resolvedCwd.cwd;
    }
    const nextRuntimeId = input.runtimeId ?? current.runtimeId;
    const nextSessionIsolation =
      input.sessionIsolation !== undefined
        ? normalizeSessionIsolation(input.sessionIsolation)
        : current.sessionIsolation;
    const resetBinding =
      nextRuntimeId !== current.runtimeId ||
      nextCwd !== current.cwd ||
      nextSessionIsolation !== current.sessionIsolation;
    const nextNativeSession = resetBinding ? null : current.nativeSessionId;
    const nextAvatarSeed =
      input.avatarSeed !== undefined
        ? input.avatarSeed.trim() || nextHandle
        : current.avatarSeed === current.handle
          ? nextHandle
          : current.avatarSeed;

    this.#tx(() => {
      this.#db
        .prepare(
          `UPDATE agents SET
            handle = ?,
            name = ?,
            avatar_seed = ?,
            description = ?,
            runtime_id = ?,
            model_id = ?,
            effort = ?,
            service_tier = ?,
            session_isolation = ?,
            cwd = ?,
            system_prompt = ?,
            native_session_id = ?
           WHERE id = ?`,
        )
        .run(
          nextHandle,
          nextName,
          nextAvatarSeed,
          input.description !== undefined ? input.description.trim() : current.description,
          nextRuntimeId,
          input.modelId !== undefined ? (input.modelId?.trim() || null) : current.modelId,
          input.effort !== undefined ? (input.effort?.trim() || null) : current.effort,
          input.serviceTier !== undefined
            ? (input.serviceTier?.trim() || null)
            : current.serviceTier,
          nextSessionIsolation,
          nextCwd,
          input.systemPrompt !== undefined ? input.systemPrompt.trim() : current.systemPrompt,
          nextNativeSession,
          current.id,
        );

      if (resetBinding) {
        this.#db
          .prepare("DELETE FROM agent_sessions WHERE agent_id = ?")
          .run(current.id);
      }

      this.#db
        .prepare(
          `UPDATE channels SET
            slug = ?,
            name = ?,
            description = ?
           WHERE kind = 'dm' AND dm_agent_id = ?`,
        )
        .run(`dm-${nextHandle}`, nextName, `与 @${nextHandle} 的私聊`, current.id);
    });

    return this.getAgent(current.id)!;
  }

  setAgentRuntimeState(
    agentId: string,
    patch: {
      status?: AgentRunStatus;
      statusDetail?: string | null;
      nativeSessionId?: string | null;
    },
  ): AgentProfile {
    const current = this.getAgent(agentId);
    if (!current) throw new Error(`Unknown agent: ${agentId}`);
    this.#db
      .prepare(
        `UPDATE agents SET
          status = ?,
          status_detail = ?,
          native_session_id = ?
         WHERE id = ?`,
      )
      .run(
        patch.status ?? current.status,
        patch.statusDetail !== undefined ? patch.statusDetail : current.statusDetail,
        patch.nativeSessionId !== undefined ? patch.nativeSessionId : current.nativeSessionId,
        current.id,
      );
    return this.getAgent(current.id)!;
  }

  getAgentSessionId(agentId: string, scopeKey: string): string | null {
    const row = this.#db
      .prepare(
        "SELECT native_session_id FROM agent_sessions WHERE agent_id = ? AND scope_key = ? LIMIT 1",
      )
      .get(agentId, scopeKey) as { native_session_id?: string } | undefined;
    return row?.native_session_id ?? null;
  }

  setAgentSessionId(params: {
    agentId: string;
    scopeKey: string;
    nativeSessionId: string | null;
    channelId?: string | null;
    threadRootId?: string | null;
    taskId?: string | null;
  }): void {
    if (!params.nativeSessionId) {
      this.#db
        .prepare("DELETE FROM agent_sessions WHERE agent_id = ? AND scope_key = ?")
        .run(params.agentId, params.scopeKey);
      return;
    }
    this.#db
      .prepare(
        `INSERT INTO agent_sessions (
          agent_id, scope_key, channel_id, thread_root_id, task_id, native_session_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(agent_id, scope_key) DO UPDATE SET
          channel_id = excluded.channel_id,
          thread_root_id = excluded.thread_root_id,
          task_id = excluded.task_id,
          native_session_id = excluded.native_session_id,
          updated_at = excluded.updated_at`,
      )
      .run(
        params.agentId,
        params.scopeKey,
        params.channelId ?? null,
        params.threadRootId ?? null,
        params.taskId ?? null,
        params.nativeSessionId,
        Date.now(),
      );
  }

  listAgentSessions(agentId: string): AgentSessionBinding[] {
    const rows = this.#db
      .prepare(
        `SELECT
          s.scope_key,
          s.channel_id,
          c.slug AS channel_slug,
          c.kind AS channel_kind,
          s.thread_root_id,
          m.body_md AS thread_body_md,
          s.task_id,
          t.number AS task_number,
          s.native_session_id,
          s.updated_at
         FROM agent_sessions s
         LEFT JOIN channels c ON c.id = s.channel_id
         LEFT JOIN messages m ON m.id = s.thread_root_id
         LEFT JOIN tasks t ON t.id = s.task_id
         WHERE s.agent_id = ?
         ORDER BY s.updated_at DESC`,
      )
      .all(agentId) as Array<{
      scope_key: string;
      channel_id: string | null;
      channel_slug: string | null;
      channel_kind: ChannelKind | null;
      thread_root_id: string | null;
      thread_body_md: string | null;
      task_id: string | null;
      task_number: number | null;
      native_session_id: string;
      updated_at: number;
    }>;
    return rows.map((r) => {
      const scopeKey = String(r.scope_key);
      const scopeKind: AgentSessionScopeKind =
        scopeKey === "global"
          ? "global"
          : scopeKey.startsWith("thread:")
            ? "thread"
            : scopeKey.startsWith("task:")
              ? "task"
              : "channel";
      const channelSlug = r.channel_slug != null ? String(r.channel_slug) : null;
      const rawPreview =
        r.thread_body_md != null
          ? String(r.thread_body_md).replace(/\s+/g, " ").trim()
          : "";
      const threadPreview = rawPreview
        ? rawPreview.length > 26
          ? `${rawPreview.slice(0, 26)}…`
          : rawPreview
        : null;
      const taskRef =
        r.task_number != null && channelSlug
          ? `#${channelSlug}:#${String(r.task_number)}`
          : null;
      return {
        scopeKey,
        scopeKind,
        channelId: r.channel_id != null ? String(r.channel_id) : null,
        channelSlug,
        channelKind: r.channel_kind ?? null,
        threadRootId: r.thread_root_id != null ? String(r.thread_root_id) : null,
        threadPreview,
        taskId: r.task_id != null ? String(r.task_id) : null,
        taskRef,
        nativeSessionId: String(r.native_session_id),
        updatedAt: Number(r.updated_at),
      };
    });
  }

  clearAgentSessions(agentId: string, scopeOrChannelId?: string): void {
    if (scopeOrChannelId) {
      this.#tx(() => {
        this.#db
          .prepare(
            "DELETE FROM agent_sessions WHERE agent_id = ? AND (scope_key = ? OR channel_id = ?)",
          )
          .run(agentId, scopeOrChannelId, scopeOrChannelId);
        if (scopeOrChannelId === "global") {
          this.#db
            .prepare("UPDATE agents SET native_session_id = NULL WHERE id = ?")
            .run(agentId);
        }
      });
    } else {
      this.#tx(() => {
        this.#db.prepare("DELETE FROM agent_sessions WHERE agent_id = ?").run(agentId);
        this.#db
          .prepare("UPDATE agents SET native_session_id = NULL WHERE id = ?")
          .run(agentId);
      });
    }
  }

  getAgentChannelSessionId(agentId: string, channelId: string): string | null {
    return this.getAgentSessionId(agentId, `channel:${channelId}`);
  }

  setAgentChannelSessionId(
    agentId: string,
    channelId: string,
    nativeSessionId: string | null,
  ): void {
    this.setAgentSessionId({
      agentId,
      scopeKey: `channel:${channelId}`,
      channelId,
      nativeSessionId,
    });
  }

  clearAgentChannelSessions(agentId: string, channelId?: string): void {
    this.clearAgentSessions(
      agentId,
      channelId ? `channel:${channelId}` : undefined,
    );
  }

  deleteAgent(agentId: string): void {
    const agent = this.getAgent(agentId, true);
    if (!agent) return;

    const legacyLabel = `@${agent.handle}`;
    this.#tx(() => {
      this.#db
        .prepare("DELETE FROM channels WHERE kind = 'dm' AND dm_agent_id = ?")
        .run(agent.id);
      this.#db
        .prepare("DELETE FROM channel_members WHERE actor_id = ?")
        .run(agent.id);
      const taskRowsWithAgent = this.#db
        .prepare(
          "SELECT id, assignee_id, assignees_json FROM tasks WHERE assignee_id = ? OR assignees_json LIKE ?",
        )
        .all(agent.id, `%${agent.id}%`) as Array<{
        id: string;
        assignee_id: string | null;
        assignees_json: string | null;
      }>;
      const updateTaskAssignees = this.#db.prepare(
        "UPDATE tasks SET assignee_id = ?, assignees_json = ? WHERE id = ?",
      );
      for (const tRow of taskRowsWithAgent) {
        const parsed = this.#parseStoredAssignees(
          tRow.assignees_json,
          tRow.assignee_id,
        ).filter((aid) => aid !== agent.id);
        updateTaskAssignees.run(parsed[0] ?? null, JSON.stringify(parsed), tRow.id);
      }
      this.#db
        .prepare("UPDATE tasks SET creator_id = ? WHERE creator_id = ?")
        .run(legacyLabel, agent.id);
      this.#db
        .prepare("UPDATE messages SET author_id = ? WHERE author_id = ?")
        .run(legacyLabel, agent.id);
      this.#db
        .prepare("UPDATE artifacts SET created_by = ? WHERE created_by = ?")
        .run(legacyLabel, agent.id);
      this.#db
        .prepare("UPDATE artifact_versions SET author_id = ? WHERE author_id = ?")
        .run(legacyLabel, agent.id);
      this.#db
        .prepare("UPDATE artifact_comments SET author_id = ? WHERE author_id = ?")
        .run(legacyLabel, agent.id);
      this.#db
        .prepare("DELETE FROM agents WHERE id = ?")
        .run(agent.id);
    });
  }

  archiveAgent(agentId: string): void {
    this.deleteAgent(agentId);
  }

  #purgeArchivedAgents(): void {
    const rows = this.#db
      .prepare("SELECT id FROM agents WHERE archived_at IS NOT NULL")
      .all() as { id: string }[];
    for (const row of rows) {
      this.deleteAgent(row.id);
    }
  }

  #mapAgent(row: Record<string, unknown>): AgentProfile {
    return {
      id: String(row["id"]),
      handle: String(row["handle"]),
      name: String(row["name"]),
      avatarSeed: String(row["avatar_seed"]),
      description: String(row["description"] ?? ""),
      runtimeId: String(row["runtime_id"]),
      modelId: row["model_id"] != null ? String(row["model_id"]) : null,
      effort: row["effort"] != null ? String(row["effort"]) : null,
      serviceTier: row["service_tier"] != null ? String(row["service_tier"]) : null,
      sessionIsolation: normalizeSessionIsolation(row["session_isolation"]),
      cwd: String(row["cwd"]),
      systemPrompt: String(row["system_prompt"] ?? ""),
      nativeSessionId:
        row["native_session_id"] != null ? String(row["native_session_id"]) : null,
      status: String(row["status"] ?? "idle") as AgentRunStatus,
      statusDetail: row["status_detail"] != null ? String(row["status_detail"]) : null,
      archivedAt: row["archived_at"] != null ? Number(row["archived_at"]) : null,
      createdAt: Number(row["created_at"]),
    };
  }

  // ---- Channels & DMs ----

  #ensureDmChannelInTx(agentId: string, handle: string, name: string, now: number): string {
    const existing = this.#db
      .prepare("SELECT id FROM channels WHERE kind = 'dm' AND dm_agent_id = ? LIMIT 1")
      .get(agentId) as { id?: string } | undefined;
    if (existing?.id) return existing.id;

    const channelId = `dm_${agentId}`;
    const slug = `dm-${handle}`;
    this.#db
      .prepare(
        `INSERT INTO channels (id, kind, slug, name, description, dm_agent_id, created_at)
         VALUES (?, 'dm', ?, ?, ?, ?, ?)`,
      )
      .run(channelId, slug, name, `与 @${handle} 的私聊`, agentId, now);
    this.#db
      .prepare(
        `INSERT OR IGNORE INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
         VALUES (?, 'me', 0, 0), (?, ?, 0, 0)`,
      )
      .run(channelId, channelId, agentId);
    return channelId;
  }

  openDm(agentIdOrHandle: string): ChannelInfo {
    const agent = this.getAgent(agentIdOrHandle);
    if (!agent) throw new Error(`Unknown agent: ${agentIdOrHandle}`);
    const id = this.#tx(() =>
      this.#ensureDmChannelInTx(agent.id, agent.handle, agent.name, Date.now()),
    );
    return this.getChannel(id)!;
  }

  createChannel(input: CreateChannelInput): ChannelInfo {
    const slug = sanitizeSlug(input.slug);
    if (this.getChannelBySlug(slug)) {
      throw new Error(`Channel #${slug} already exists`);
    }
    const id = `ch_${randomUUID().slice(0, 12)}`;
    const now = Date.now();
    const memberIds = new Set<string>(["me", ...(input.memberAgentIds ?? [])]);
    this.#tx(() => {
      this.#db
        .prepare(
          `INSERT INTO channels (id, kind, slug, name, description, created_at)
           VALUES (?, 'channel', ?, ?, ?, ?)`,
        )
        .run(
          id,
          slug,
          input.name.trim() || slug,
          (input.description ?? "").trim(),
          now,
        );
      const insertMember = this.#db.prepare(
        `INSERT OR IGNORE INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
         VALUES (?, ?, 0, 0)`,
      );
      for (const actorId of memberIds) {
        insertMember.run(id, actorId);
      }
    });
    return this.getChannel(id)!;
  }

  updateChannel(input: UpdateChannelInput): ChannelInfo {
    const current = this.getChannel(input.channelId);
    if (!current) throw new Error(`Unknown channel: ${input.channelId}`);
    if (current.kind === "dm") {
      throw new Error("Cannot rename a direct message channel directly");
    }

    const isGeneral = current.id === "ch_general" || current.slug === "general";
    const nextSlug =
      !isGeneral && input.slug !== undefined ? sanitizeSlug(input.slug) : current.slug;
    if (nextSlug !== current.slug) {
      const conflict = this.getChannelBySlug(nextSlug);
      if (conflict && conflict.id !== current.id) {
        throw new Error(`Channel #${nextSlug} already exists`);
      }
    }

    const nextName =
      input.name !== undefined ? input.name.trim() || nextSlug : nextSlug;
    const nextDesc =
      input.description !== undefined ? input.description.trim() : current.description;

    this.#db
      .prepare("UPDATE channels SET slug = ?, name = ?, description = ? WHERE id = ?")
      .run(nextSlug, nextName, nextDesc, current.id);

    return this.getChannel(current.id)!;
  }

  deleteChannel(channelId: string): void {
    const current = this.getChannel(channelId);
    if (!current) return;
    if (current.kind === "dm") {
      throw new Error("Direct message channels are removed by deleting the agent");
    }
    if (current.id === "ch_general" || current.slug === "general") {
      throw new Error("Default channel #general cannot be deleted");
    }

    const arts = this.listArtifacts(current.id);
    this.#tx(() => {
      this.#db.prepare("DELETE FROM channels WHERE id = ?").run(current.id);
    });
    for (const art of arts) {
      rmSync(join(this.#artifactsDir, art.id), { recursive: true, force: true });
    }
  }

  setChannelMembers(channelId: string, agentIds: string[]): ChannelInfo {
    const channel = this.getChannel(channelId);
    if (!channel) throw new Error(`Unknown channel: ${channelId}`);
    if (channel.kind === "dm") return channel;

    const maxSeq = this.#maxChannelSeq(channelId);
    const keep = new Set<string>(["me", ...agentIds]);
    this.#tx(() => {
      const current = this.#db
        .prepare("SELECT actor_id FROM channel_members WHERE channel_id = ?")
        .all(channelId) as { actor_id: string }[];
      for (const row of current) {
        if (!keep.has(row.actor_id)) {
          this.#db
            .prepare("DELETE FROM channel_members WHERE channel_id = ? AND actor_id = ?")
            .run(channelId, row.actor_id);
        }
      }
      const insert = this.#db.prepare(
        `INSERT OR IGNORE INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
         VALUES (?, ?, ?, 0)`,
      );
      for (const actorId of keep) {
        insert.run(channelId, actorId, maxSeq);
      }
    });
    return this.getChannel(channelId)!;
  }

  listChannels(): ChannelInfo[] {
    const rows = this.#db
      .prepare(
        "SELECT * FROM channels WHERE archived_at IS NULL ORDER BY kind ASC, created_at ASC",
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.#mapChannel(r));
  }

  getChannel(channelId: string): ChannelInfo | null {
    const row = this.#db
      .prepare("SELECT * FROM channels WHERE id = ? LIMIT 1")
      .get(channelId) as Record<string, unknown> | undefined;
    return row ? this.#mapChannel(row) : null;
  }

  getChannelBySlug(slugOrTarget: string): ChannelInfo | null {
    const trimmed = slugOrTarget.trim();
    if (trimmed.startsWith("dm:@") || trimmed.startsWith("dm:")) {
      const handle = trimmed.replace(/^dm:@?/, "");
      const agent = this.getAgent(handle);
      if (!agent) return null;
      return this.openDm(agent.id);
    }
    const clean = trimmed.replace(/^#/, "").split(":")[0] ?? "";
    const row = this.#db
      .prepare("SELECT * FROM channels WHERE slug = ? OR id = ? LIMIT 1")
      .get(clean, clean) as Record<string, unknown> | undefined;
    return row ? this.#mapChannel(row) : null;
  }

  /**
   * Parse targets like "#general", "#general:<threadMsgId>", "dm:@coder"
   */
  resolveTarget(target: string): { channel: ChannelInfo; threadRootId: string | null } {
    const raw = target.trim();
    if (raw.startsWith("dm:")) {
      const parts = raw.slice(3).split(":");
      const handle = (parts[0] ?? "").replace(/^@/, "");
      const threadPart = parts[1] ?? null;
      const channel = this.openDm(handle);
      const threadRootId = threadPart ? this.#resolveMessageId(channel.id, threadPart) : null;
      return { channel, threadRootId };
    }
    const withoutHash = raw.replace(/^#/, "");
    const [slugPart, threadPart] = withoutHash.split(":");
    const channel = this.getChannelBySlug(slugPart ?? "");
    if (!channel) {
      throw new Error(`Unknown channel target: ${target}`);
    }
    const threadRootId = threadPart ? this.#resolveMessageId(channel.id, threadPart) : null;
    return { channel, threadRootId };
  }

  #resolveMessageId(channelId: string, fullOrShortId: string): string {
    const row = this.#db
      .prepare(
        "SELECT id, thread_root_id FROM messages WHERE channel_id = ? AND (id = ? OR id LIKE ?) ORDER BY seq ASC LIMIT 1",
      )
      .get(channelId, fullOrShortId, `${fullOrShortId}%`) as
      | { id: string; thread_root_id: string | null }
      | undefined;
    if (!row) throw new Error(`Message ${fullOrShortId} not found in channel`);
    return row.thread_root_id ?? row.id;
  }

  #maxChannelSeq(channelId: string): number {
    const row = this.#db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE channel_id = ?")
      .get(channelId) as { max_seq?: number } | undefined;
    return Number(row?.max_seq ?? 0);
  }

  markChannelSeen(channelId: string, actorId: ActorId, upToSeq?: number): void {
    const targetSeq = upToSeq ?? this.#maxChannelSeq(channelId);
    this.#db
      .prepare(
        `INSERT INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
         VALUES (?, ?, ?, 0)
         ON CONFLICT(channel_id, actor_id) DO UPDATE SET
           last_seen_seq = MAX(channel_members.last_seen_seq, excluded.last_seen_seq)`,
      )
      .run(channelId, actorId, targetSeq);
  }

  getActorLastSeenSeq(channelId: string, actorId: ActorId): number {
    const row = this.#db
      .prepare(
        "SELECT last_seen_seq FROM channel_members WHERE channel_id = ? AND actor_id = ?",
      )
      .get(channelId, actorId) as { last_seen_seq?: number } | undefined;
    return Number(row?.last_seen_seq ?? 0);
  }

  resetConsecutiveAgentTurns(channelId: string): void {
    this.#db
      .prepare("UPDATE channels SET consecutive_agent_turns = 0 WHERE id = ?")
      .run(channelId);
  }

  incrementConsecutiveAgentTurns(channelId: string): number {
    this.#db
      .prepare(
        "UPDATE channels SET consecutive_agent_turns = consecutive_agent_turns + 1 WHERE id = ?",
      )
      .run(channelId);
    const row = this.#db
      .prepare("SELECT consecutive_agent_turns FROM channels WHERE id = ?")
      .get(channelId) as { consecutive_agent_turns?: number } | undefined;
    return Number(row?.consecutive_agent_turns ?? 0);
  }

  #mapChannel(row: Record<string, unknown>): ChannelInfo {
    const id = String(row["id"]);
    const seenSeq = this.getActorLastSeenSeq(id, "me");

    const unreadRow = this.#db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages
         WHERE channel_id = ? AND seq > ? AND author_id != 'me' AND task_id IS NULL`,
      )
      .get(id, seenSeq) as { cnt?: number } | undefined;

    const mentionRow = this.#db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages
         WHERE channel_id = ? AND seq > ? AND author_id != 'me'
           AND mentions_json LIKE '%"me"%'`,
      )
      .get(id, seenSeq) as { cnt?: number } | undefined;

    const lastMsg = this.#db
      .prepare(
        `SELECT body_md, created_at FROM messages
         WHERE channel_id = ? AND thread_root_id IS NULL AND task_id IS NULL
         ORDER BY seq DESC LIMIT 1`,
      )
      .get(id) as { body_md?: string; created_at?: number } | undefined;

    const memberRows = this.#db
      .prepare("SELECT actor_id FROM channel_members WHERE channel_id = ? ORDER BY actor_id ASC")
      .all(id) as { actor_id: string }[];

    let displayName = String(row["name"]);
    const dmAgentId = row["dm_agent_id"] != null ? String(row["dm_agent_id"]) : null;
    if (dmAgentId) {
      const ag = this.getAgent(dmAgentId);
      if (ag) displayName = ag.name;
    }

    return {
      id,
      kind: String(row["kind"]) as "channel" | "dm",
      slug: String(row["slug"]),
      name: displayName,
      description: String(row["description"] ?? ""),
      dmAgentId,
      announcementArtifactId:
        row["announcement_artifact_id"] != null
          ? String(row["announcement_artifact_id"])
          : null,
      consecutiveAgentTurns: Number(row["consecutive_agent_turns"] ?? 0),
      unreadCount: Number(unreadRow?.cnt ?? 0),
      mentionCount: Number(mentionRow?.cnt ?? 0),
      lastMessagePreview: lastMsg?.body_md ? lastMsg.body_md.slice(0, 120) : null,
      lastMessageAt: lastMsg?.created_at != null ? Number(lastMsg.created_at) : null,
      memberIds: memberRows.map((m) => m.actor_id),
      archivedAt: row["archived_at"] != null ? Number(row["archived_at"]) : null,
      createdAt: Number(row["created_at"]),
    };
  }

  // ---- Attachments ----

  saveAttachment(input: SaveAttachmentInput): MessageAttachmentItem {
    const id = `att_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
    const cleanName =
      basename(input.fileName || "attachment")
        .replace(/[^\w.\-\u4e00-\u9fff]+/g, "_")
        .slice(0, 100) || "attachment";
    const mimeType =
      input.mimeType && input.mimeType.trim()
        ? input.mimeType.trim()
        : guessMimeType(cleanName);
    const filePath = join(this.#attachmentsDir, `${id}-${cleanName}`);
    const buf = Buffer.from(input.bytes);
    writeFileSync(filePath, buf);

    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO attachments (id, file_name, mime_type, size_bytes, file_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, cleanName, mimeType, buf.byteLength, filePath, now);

    return {
      id,
      fileName: cleanName,
      mimeType,
      sizeBytes: buf.byteLength,
      filePath,
      mediaUrl: `raftlocal-media://attachment/${id}`,
      isImage: mimeType.startsWith("image/"),
    };
  }

  saveAttachmentFromPath(srcPath: string): MessageAttachmentItem {
    const id = `att_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
    const rawBase = basename(srcPath);
    const cleanName =
      rawBase.replace(/[^\w.\-\u4e00-\u9fff]+/g, "_").slice(0, 100) || "attachment";
    const mimeType = guessMimeType(cleanName);
    const destPath = join(this.#attachmentsDir, `${id}-${cleanName}`);
    copyFileSync(srcPath, destPath);
    const sizeBytes = statSync(destPath).size;

    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO attachments (id, file_name, mime_type, size_bytes, file_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, cleanName, mimeType, sizeBytes, destPath, now);

    return {
      id,
      fileName: cleanName,
      mimeType,
      sizeBytes,
      filePath: destPath,
      mediaUrl: `raftlocal-media://attachment/${id}`,
      isImage: mimeType.startsWith("image/"),
    };
  }

  getAttachment(attachmentId: string): MessageAttachmentItem | null {
    const row = this.#db
      .prepare("SELECT * FROM attachments WHERE id = ? LIMIT 1")
      .get(attachmentId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const id = String(row["id"]);
    const mimeType = String(row["mime_type"]);
    return {
      id,
      fileName: String(row["file_name"]),
      mimeType,
      sizeBytes: Number(row["size_bytes"]),
      filePath: String(row["file_path"]),
      mediaUrl: `raftlocal-media://attachment/${id}`,
      isImage: mimeType.startsWith("image/"),
    };
  }

  // ---- Messages ----

  #insertMessageRowInTx(params: {
    id: string;
    channelId: string;
    authorId: ActorId;
    bodyMd: string;
    attachments: MessageAttachmentItem[];
    threadRootId: string | null;
    allMentions: string[];
    actionCard: MessageActionCardData | null;
    now: number;
  }): number {
    this.#db
      .prepare(
        `INSERT OR IGNORE INTO channel_members (channel_id, actor_id, last_seen_seq, muted)
         VALUES (?, ?, 0, 0)`,
      )
      .run(params.channelId, params.authorId);

    const res = this.#db
      .prepare(
        `INSERT INTO messages (
          id, channel_id, thread_root_id, task_id, author_id,
          body_md, mentions_json, attachments_json, action_card_json, created_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.id,
        params.channelId,
        params.threadRootId,
        params.authorId,
        params.bodyMd,
        JSON.stringify(params.allMentions),
        JSON.stringify(params.attachments),
        params.actionCard ? JSON.stringify(params.actionCard) : null,
        params.now,
      );

    const insertedSeq = Number(res.lastInsertRowid);
    this.markChannelSeen(params.channelId, params.authorId, insertedSeq);
    return insertedSeq;
  }

  appendMessage(params: {
    channelId: string;
    authorId: ActorId;
    bodyMd: string;
    attachments?: MessageAttachmentItem[];
    threadRootId?: string | null;
    taskId?: string | null;
    extraMentions?: string[];
    actionCard?: MessageActionCardData | null;
  }): ChatMessage {
    const channel = this.getChannel(params.channelId);
    if (!channel) throw new Error(`Unknown channel: ${params.channelId}`);

    let resolvedThreadRootId = params.threadRootId ?? null;
    if (!resolvedThreadRootId && params.taskId) {
      const linkedTask = this.getTask(params.taskId);
      resolvedThreadRootId = linkedTask?.sourceMessageId ?? null;
    }

    const parsedMentions = extractMentions(params.bodyMd);
    const allMentions = [
      ...new Set([
        ...parsedMentions,
        ...(params.extraMentions ?? []).map((m) => m.replace(/^@/, "").toLowerCase()),
      ]),
    ];
    const attachments = params.attachments ?? [];

    const id = `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const now = Date.now();

    const seq = this.#tx(() =>
      this.#insertMessageRowInTx({
        id,
        channelId: channel.id,
        authorId: params.authorId,
        bodyMd: params.bodyMd,
        attachments,
        threadRootId: resolvedThreadRootId,
        allMentions,
        actionCard: params.actionCard ?? null,
        now,
      }),
    );

    return this.getMessageBySeq(seq)!;
  }

  updateMessage(input: UpdateMessageInput): ChatMessage {
    const existing = this.getMessage(input.messageId);
    if (!existing) throw new Error(`Unknown message: ${input.messageId}`);
    const nextBody = input.bodyMd.trim();
    if (!nextBody && existing.attachments.length === 0) {
      throw new Error("Message body cannot be empty");
    }
    const mentions = extractMentions(nextBody);
    const now = Date.now();
    this.#db
      .prepare(
        "UPDATE messages SET body_md = ?, mentions_json = ?, edited_at = ? WHERE id = ?",
      )
      .run(nextBody, JSON.stringify(mentions), now, existing.id);
    return this.getMessage(existing.id)!;
  }

  deleteMessage(messageId: string): {
    channelId: string;
    threadRootId: string | null;
    taskId: string | null;
  } | null {
    const existing = this.getMessage(messageId);
    if (!existing) return null;
    this.#tx(() => {
      this.#db
        .prepare("DELETE FROM tasks WHERE source_message_id = ?")
        .run(existing.id);
      this.#db
        .prepare("DELETE FROM agent_sessions WHERE thread_root_id = ?")
        .run(existing.id);
      this.#db
        .prepare("DELETE FROM messages WHERE id = ? OR thread_root_id = ?")
        .run(existing.id, existing.id);
    });
    return {
      channelId: existing.channelId,
      threadRootId: existing.threadRootId,
      taskId: existing.taskId,
    };
  }

  updateMessageActionCard(messageId: string, actionCard: MessageActionCardData): ChatMessage {
    this.#db
      .prepare("UPDATE messages SET action_card_json = ? WHERE id = ?")
      .run(JSON.stringify(actionCard), messageId);
    const msg = this.getMessage(messageId);
    if (!msg) throw new Error(`Unknown message: ${messageId}`);
    return msg;
  }

  getMessage(messageId: string): ChatMessage | null {
    const row = this.#db
      .prepare("SELECT * FROM messages WHERE id = ? LIMIT 1")
      .get(messageId) as Record<string, unknown> | undefined;
    return row ? this.#mapMessage(row) : null;
  }

  getMessageBySeq(seq: number): ChatMessage | null {
    const row = this.#db
      .prepare("SELECT * FROM messages WHERE seq = ? LIMIT 1")
      .get(seq) as Record<string, unknown> | undefined;
    return row ? this.#mapMessage(row) : null;
  }

  listMessages(
    channelId: string,
    opts?: {
      threadRootId?: string | null;
      taskId?: string | null;
      afterSeq?: number;
      limit?: number;
    },
  ): ChatMessage[] {
    const limit = opts?.limit ?? 200;
    const afterSeq = opts?.afterSeq ?? 0;

    const effectiveThreadRootId =
      opts?.threadRootId ??
      (opts?.taskId ? (this.getTask(opts.taskId)?.sourceMessageId ?? null) : null);

    if (effectiveThreadRootId) {
      const rows = this.#db
        .prepare(
          `SELECT * FROM messages
           WHERE channel_id = ? AND (id = ? OR thread_root_id = ?) AND seq > ?
           ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END ASC, seq ASC LIMIT ?`,
        )
        .all(
          channelId,
          effectiveThreadRootId,
          effectiveThreadRootId,
          afterSeq,
          effectiveThreadRootId,
          limit,
        ) as Record<string, unknown>[];
      return rows.map((r) => this.#mapMessage(r));
    }

    const rows = this.#db
      .prepare(
        `SELECT * FROM messages
         WHERE channel_id = ? AND thread_root_id IS NULL AND task_id IS NULL AND seq > ?
         ORDER BY seq ASC LIMIT ?`,
      )
      .all(channelId, afterSeq, limit) as Record<string, unknown>[];
    return rows.map((r) => this.#mapMessage(r));
  }

  getUnreadMessagesForActor(
    channelId: string,
    actorId: ActorId,
    opts?: { threadRootId?: string | null; taskId?: string | null; limit?: number },
  ): ChatMessage[] {
    const seen = this.getActorLastSeenSeq(channelId, actorId);
    const limit = opts?.limit ?? 40;

    const effectiveThreadRootId =
      opts?.threadRootId ??
      (opts?.taskId ? (this.getTask(opts.taskId)?.sourceMessageId ?? null) : null);

    if (effectiveThreadRootId) {
      const rows = this.#db
        .prepare(
          `SELECT * FROM messages
           WHERE channel_id = ? AND (id = ? OR thread_root_id = ?)
           ORDER BY CASE WHEN id = ? THEN 1 ELSE 0 END ASC, seq DESC LIMIT ?`,
        )
        .all(
          channelId,
          effectiveThreadRootId,
          effectiveThreadRootId,
          effectiveThreadRootId,
          limit,
        ) as Record<string, unknown>[];
      return rows.reverse().map((r) => this.#mapMessage(r));
    }

    const rows = this.#db
      .prepare(
        `SELECT * FROM messages
         WHERE channel_id = ? AND task_id IS NULL AND seq > ?
         ORDER BY seq ASC LIMIT ?`,
      )
      .all(channelId, seen, limit) as Record<string, unknown>[];

    if (rows.length > 0) {
      return rows.map((r) => this.#mapMessage(r));
    }
    // Fallback to recent context if cursor already caught up
    const recent = this.#db
      .prepare(
        `SELECT * FROM messages
         WHERE channel_id = ? AND thread_root_id IS NULL AND task_id IS NULL
         ORDER BY seq DESC LIMIT 10`,
      )
      .all(channelId) as Record<string, unknown>[];
    return recent.reverse().map((r) => this.#mapMessage(r));
  }

  #mapMessage(row: Record<string, unknown>): ChatMessage {
    const id = String(row["id"]);
    const channelId = String(row["channel_id"]);
    const channelRow = this.#db
      .prepare("SELECT slug FROM channels WHERE id = ?")
      .get(channelId) as { slug?: string } | undefined;
    const channelSlug = channelRow?.slug ?? channelId;

    const replyRows = this.#db
      .prepare(
        "SELECT id, author_id, body_md, created_at FROM messages WHERE thread_root_id = ? ORDER BY seq ASC",
      )
      .all(id) as {
      id: string;
      author_id: string;
      body_md: string;
      created_at: number;
    }[];
    const replyAuthors = [...new Set(replyRows.map((r) => r.author_id))];
    const lastReplyAt =
      replyRows.length > 0 ? Number(replyRows[replyRows.length - 1]!.created_at) : null;
    const recentReplies = replyRows.slice(-2).map((r) => ({
      id: String(r.id),
      authorId: String(r.author_id),
      preview: String(r.body_md).replace(/\s+/g, " ").trim().slice(0, 140),
      createdAt: Number(r.created_at),
    }));

    const taskRows = this.#db
      .prepare(
        "SELECT id, number, title, status, assignee_id, assignees_json FROM tasks WHERE source_message_id = ? ORDER BY number ASC",
      )
      .all(id) as Record<string, unknown>[];
    const linkedTasks: TaskBadgeSummary[] = taskRows.map((t) => {
      const assigneeIds = this.#parseStoredAssignees(
        t["assignees_json"],
        t["assignee_id"],
      );
      return {
        id: String(t["id"]),
        number: Number(t["number"]),
        ref: `#${channelSlug}:#${String(t["number"])}`,
        title: String(t["title"]),
        status: String(t["status"]) as TaskStatus,
        assigneeId: assigneeIds[0] ?? null,
        assigneeIds,
      };
    });

    return {
      seq: Number(row["seq"]),
      id,
      channelId,
      threadRootId: row["thread_root_id"] != null ? String(row["thread_root_id"]) : null,
      taskId: row["task_id"] != null ? String(row["task_id"]) : null,
      authorId: String(row["author_id"]),
      bodyMd: String(row["body_md"]),
      mentions: JSON.parse(String(row["mentions_json"] ?? "[]")) as string[],
      attachments: JSON.parse(
        String(row["attachments_json"] ?? "[]"),
      ) as MessageAttachmentItem[],
      actionCard: row["action_card_json"]
        ? (JSON.parse(String(row["action_card_json"])) as MessageActionCardData)
        : null,
      replyCount: replyRows.length,
      replyAuthorIds: replyAuthors,
      lastReplyAt,
      recentReplies,
      linkedTasks,
      editedAt: row["edited_at"] != null ? Number(row["edited_at"]) : null,
      createdAt: Number(row["created_at"]),
    };
  }

  // ---- Tasks ----

  #parseStoredAssignees(rawJson: unknown, fallbackSingle: unknown): ActorId[] {
    if (typeof rawJson === "string" && rawJson.trim()) {
      try {
        const parsed = JSON.parse(rawJson) as unknown;
        if (Array.isArray(parsed)) {
          const out: ActorId[] = [];
          for (const item of parsed) {
            if (typeof item === "string" && item.trim() && !out.includes(item.trim())) {
              out.push(item.trim());
            }
          }
          if (out.length > 0 || !fallbackSingle) {
            return out;
          }
        }
      } catch {
        // Fallback below
      }
    }
    if (typeof fallbackSingle === "string" && fallbackSingle.trim()) {
      return [fallbackSingle.trim()];
    }
    return [];
  }

  #resolveTaskAssignees(
    channel: ChannelInfo | null,
    rawInput: readonly (string | null | undefined)[],
  ): ActorId[] {
    const resolved: ActorId[] = [];
    for (const rawEntry of rawInput) {
      if (!rawEntry) continue;
      for (const piece of rawEntry.split(",")) {
        const token = piece.trim();
        if (!token) continue;
        const lower = token.replace(/^@+/, "").toLowerCase();
        if (lower === "none" || lower === "unassigned" || lower === "null") {
          continue;
        }
        if (lower === "me") {
          if (!resolved.includes("me")) resolved.push("me");
          continue;
        }
        const ag = this.getAgent(token);
        if (ag && !ag.archivedAt && channel?.memberIds.includes(ag.id)) {
          if (!resolved.includes(ag.id)) {
            resolved.push(ag.id);
          }
        }
      }
    }
    return resolved;
  }

  createTask(input: CreateTaskInput & { creatorId?: ActorId }): TaskItem {
    const channel = this.getChannel(input.channelId);
    if (!channel) throw new Error(`Unknown channel: ${input.channelId}`);

    const rawAssignees =
      input.assigneeIds !== undefined
        ? input.assigneeIds
        : input.assigneeId
          ? [input.assigneeId]
          : [];
    const assigneeIds = this.#resolveTaskAssignees(channel, rawAssignees);
    const primaryAssigneeId = assigneeIds[0] ?? null;
    const creatorId = input.creatorId ?? "me";
    const cleanTitle = input.title.trim();
    const cleanDesc = (input.description ?? "").trim();

    const id = `tsk_${randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.#tx(() => {
      let rootMessageId: string;
      if (input.sourceMessageId && input.sourceMessageId.trim()) {
        rootMessageId = this.#resolveMessageId(channel.id, input.sourceMessageId.trim());
      } else {
        rootMessageId = `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const rootBodyMd = cleanDesc ? `**${cleanTitle}**\n\n${cleanDesc}` : `**${cleanTitle}**`;
        this.#insertMessageRowInTx({
          id: rootMessageId,
          channelId: channel.id,
          authorId: creatorId,
          bodyMd: rootBodyMd,
          attachments: [],
          threadRootId: null,
          allMentions: extractMentions(rootBodyMd),
          actionCard: null,
          now,
        });
      }

      const numRow = this.#db
        .prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next_num FROM tasks WHERE channel_id = ?")
        .get(channel.id) as { next_num?: number } | undefined;
      const number = Number(numRow?.next_num ?? 1);

      this.#db
        .prepare(
          `INSERT INTO tasks (
            id, channel_id, number, source_message_id, title, description,
            status, creator_id, assignee_id, assignees_json, updated_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          channel.id,
          number,
          rootMessageId,
          cleanTitle,
          cleanDesc,
          creatorId,
          primaryAssigneeId,
          JSON.stringify(assigneeIds),
          now,
          now,
        );
    });
    return this.getTask(id)!;
  }

  updateTask(input: UpdateTaskInput): TaskItem {
    const current = this.getTask(input.taskId);
    if (!current) throw new Error(`Unknown task: ${input.taskId}`);
    const channel = this.getChannel(current.channelId);

    const nextStatus =
      input.status !== undefined ? normalizeTaskStatus(input.status) : current.status;

    let nextAssigneeIds = current.assigneeIds;
    if (input.assigneeIds !== undefined) {
      nextAssigneeIds = this.#resolveTaskAssignees(channel, input.assigneeIds);
    } else if (input.assigneeId !== undefined) {
      nextAssigneeIds = input.assigneeId
        ? this.#resolveTaskAssignees(channel, [input.assigneeId])
        : [];
    }
    const nextPrimaryAssignee = nextAssigneeIds[0] ?? null;

    this.#db
      .prepare(
        `UPDATE tasks SET
          title = ?,
          description = ?,
          status = ?,
          assignee_id = ?,
          assignees_json = ?,
          updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.title !== undefined ? input.title.trim() || current.title : current.title,
        input.description !== undefined ? input.description.trim() : current.description,
        nextStatus,
        nextPrimaryAssignee,
        JSON.stringify(nextAssigneeIds),
        Date.now(),
        current.id,
      );
    return this.getTask(current.id)!;
  }

  deleteTask(idOrRef: string): TaskItem | null {
    const current = this.getTask(idOrRef);
    if (!current) return null;
    this.#tx(() => {
      this.#db.prepare("DELETE FROM agent_sessions WHERE task_id = ?").run(current.id);
      this.#db.prepare("DELETE FROM tasks WHERE id = ?").run(current.id);
    });
    return current;
  }

  getTasksForThreadRoot(channelId: string, threadRootId: string): TaskItem[] {
    const rows = this.#db
      .prepare(
        "SELECT * FROM tasks WHERE channel_id = ? AND source_message_id = ? ORDER BY number ASC",
      )
      .all(channelId, threadRootId) as Record<string, unknown>[];
    return rows.map((r) => this.#mapTask(r));
  }

  getTask(idOrRef: string): TaskItem | null {
    const trimmed = idOrRef.trim();
    const refMatch = /^#?([a-zA-Z0-9_-]+):#(\d+)$/.exec(trimmed);
    if (refMatch) {
      const ch = this.getChannelBySlug(refMatch[1]!);
      if (!ch) return null;
      const row = this.#db
        .prepare("SELECT * FROM tasks WHERE channel_id = ? AND number = ? LIMIT 1")
        .get(ch.id, Number(refMatch[2])) as Record<string, unknown> | undefined;
      return row ? this.#mapTask(row) : null;
    }
    const row = this.#db
      .prepare("SELECT * FROM tasks WHERE id = ? LIMIT 1")
      .get(trimmed) as Record<string, unknown> | undefined;
    return row ? this.#mapTask(row) : null;
  }

  listTasks(channelId?: string | null): TaskItem[] {
    const rows = (
      channelId
        ? this.#db
            .prepare("SELECT * FROM tasks WHERE channel_id = ? ORDER BY updated_at DESC")
            .all(channelId)
        : this.#db.prepare("SELECT * FROM tasks ORDER BY updated_at DESC").all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.#mapTask(r));
  }

  #mapTask(row: Record<string, unknown>): TaskItem {
    const id = String(row["id"]);
    const channelId = String(row["channel_id"]);
    const number = Number(row["number"]);
    const ch = this.#db
      .prepare("SELECT slug FROM channels WHERE id = ?")
      .get(channelId) as { slug?: string } | undefined;
    const channelSlug = ch?.slug ?? channelId;
    const sourceMessageId = String(row["source_message_id"] ?? "");
    const replyCnt = sourceMessageId
      ? (this.#db
          .prepare("SELECT COUNT(*) AS cnt FROM messages WHERE thread_root_id = ?")
          .get(sourceMessageId) as { cnt?: number } | undefined)
      : undefined;

    const assigneeIds = this.#parseStoredAssignees(
      row["assignees_json"],
      row["assignee_id"],
    );

    return {
      id,
      channelId,
      channelSlug,
      number,
      ref: `#${channelSlug}:#${String(number)}`,
      sourceMessageId,
      title: String(row["title"]),
      description: String(row["description"] ?? ""),
      status: String(row["status"]) as TaskStatus,
      creatorId: String(row["creator_id"]),
      assigneeId: assigneeIds[0] ?? null,
      assigneeIds,
      replyCount: Number(replyCnt?.cnt ?? 0),
      updatedAt: Number(row["updated_at"]),
      createdAt: Number(row["created_at"]),
    };
  }

  // ---- Artifacts ----

  publishArtifact(
    input: PublishArtifactInput & { authorId?: ActorId },
  ): ArtifactDetail {
    const channel = this.getChannel(input.channelId);
    if (!channel) throw new Error(`Unknown channel: ${input.channelId}`);
    const authorId = input.authorId ?? "me";
    const now = Date.now();

    const artifactId = this.#tx(() => {
      let id = input.artifactId ?? null;
      let nextVersion = 1;

      if (id) {
        const existing = this.#db
          .prepare("SELECT current_version FROM artifacts WHERE id = ?")
          .get(id) as { current_version?: number } | undefined;
        if (!existing) throw new Error(`Unknown artifact: ${id}`);
        nextVersion = Number(existing.current_version ?? 1) + 1;
        this.#db
          .prepare(
            "UPDATE artifacts SET title = ?, current_version = ?, updated_at = ? WHERE id = ?",
          )
          .run(input.title.trim(), nextVersion, now, id);
      } else {
        id = `art_${randomUUID().slice(0, 12)}`;
        this.#db
          .prepare(
            `INSERT INTO artifacts (
              id, channel_id, title, kind, current_version, created_by, settled, updated_at, created_at
            ) VALUES (?, ?, ?, ?, 1, ?, 0, ?, ?)`,
          )
          .run(id, channel.id, input.title.trim(), input.kind, authorId, now, now);
      }

      const ext = input.kind === "html" ? "html" : "md";
      const versionDir = join(this.#artifactsDir, id, `v${String(nextVersion)}`);
      mkdirSync(versionDir, { recursive: true });
      const filePath = join(versionDir, `index.${ext}`);
      writeFileSync(filePath, input.contentText, "utf8");

      this.#db
        .prepare(
          `INSERT INTO artifact_versions (
            artifact_id, version, file_path, content_text, note, author_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          nextVersion,
          filePath,
          input.contentText,
          input.note?.trim() || null,
          authorId,
          now,
        );

      return id;
    });

    return this.getArtifact(artifactId)!;
  }

  addArtifactComment(params: {
    artifactId: string;
    authorId: ActorId;
    bodyMd: string;
  }): ArtifactDetail {
    const art = this.getArtifact(params.artifactId);
    if (!art) throw new Error(`Unknown artifact: ${params.artifactId}`);
    const id = `ac_${randomUUID().slice(0, 12)}`;
    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO artifact_comments (id, artifact_id, version, author_id, body_md, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, art.id, art.currentVersion, params.authorId, params.bodyMd.trim(), now);
    this.#db
      .prepare("UPDATE artifacts SET updated_at = ? WHERE id = ?")
      .run(now, art.id);
    return this.getArtifact(art.id)!;
  }

  deleteArtifact(artifactId: string): ArtifactItem | null {
    const existing = this.getArtifact(artifactId);
    if (!existing) return null;
    this.#tx(() => {
      this.#db
        .prepare(
          "UPDATE channels SET announcement_artifact_id = NULL WHERE announcement_artifact_id = ?",
        )
        .run(existing.id);
      this.#db.prepare("DELETE FROM artifacts WHERE id = ?").run(existing.id);
    });
    rmSync(join(this.#artifactsDir, existing.id), { recursive: true, force: true });
    return existing;
  }

  listArtifacts(channelId?: string | null): ArtifactItem[] {
    const rows = (
      channelId
        ? this.#db
            .prepare("SELECT * FROM artifacts WHERE channel_id = ? ORDER BY updated_at DESC")
            .all(channelId)
        : this.#db.prepare("SELECT * FROM artifacts ORDER BY updated_at DESC").all()
    ) as Record<string, unknown>[];
    return rows.map((r) => this.#mapArtifact(r));
  }

  getArtifact(artifactId: string): ArtifactDetail | null {
    const row = this.#db
      .prepare("SELECT * FROM artifacts WHERE id = ? LIMIT 1")
      .get(artifactId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const base = this.#mapArtifact(row);
    const verRows = this.#db
      .prepare(
        "SELECT * FROM artifact_versions WHERE artifact_id = ? ORDER BY version ASC",
      )
      .all(artifactId) as Record<string, unknown>[];
    const commentRows = this.#db
      .prepare(
        "SELECT * FROM artifact_comments WHERE artifact_id = ? ORDER BY created_at ASC",
      )
      .all(artifactId) as Record<string, unknown>[];

    const versions: ArtifactVersionInfo[] = verRows.map((v) => ({
      artifactId,
      version: Number(v["version"]),
      filePath: String(v["file_path"]),
      contentText: String(v["content_text"]),
      note: v["note"] != null ? String(v["note"]) : null,
      authorId: String(v["author_id"]),
      createdAt: Number(v["created_at"]),
    }));
    const comments: ArtifactComment[] = commentRows.map((c) => ({
      id: String(c["id"]),
      artifactId,
      version: Number(c["version"]),
      authorId: String(c["author_id"]),
      bodyMd: String(c["body_md"]),
      createdAt: Number(c["created_at"]),
    }));
    return { ...base, versions, comments };
  }

  #mapArtifact(row: Record<string, unknown>): ArtifactItem {
    const channelId = String(row["channel_id"]);
    const ch = this.#db
      .prepare("SELECT slug FROM channels WHERE id = ?")
      .get(channelId) as { slug?: string } | undefined;
    return {
      id: String(row["id"]),
      channelId,
      channelSlug: ch?.slug ?? channelId,
      title: String(row["title"]),
      kind: String(row["kind"]) as ArtifactKind,
      currentVersion: Number(row["current_version"]),
      createdBy: String(row["created_by"]),
      settled: Number(row["settled"] ?? 0) === 1,
      updatedAt: Number(row["updated_at"]),
      createdAt: Number(row["created_at"]),
    };
  }

  // ---- Activity Feed & FTS5 Search ----

  getActivityFeed(): ActivityFeedEntry[] {
    const entries: ActivityFeedEntry[] = [];
    const channels = new Map(this.listChannels().map((c) => [c.id, c]));
    const existingArtifactIds = new Set(
      (
        this.#db.prepare("SELECT id FROM artifacts").all() as Array<{ id: string }>
      ).map((row) => String(row.id)),
    );

    const msgRows = this.#db
      .prepare(
        `SELECT * FROM messages
         WHERE author_id != 'me'
         ORDER BY seq DESC LIMIT 80`,
      )
      .all() as Record<string, unknown>[];

    for (const r of msgRows) {
      const chId = String(r["channel_id"]);
      const ch = channels.get(chId);
      if (!ch) continue;
      const seenSeq = this.getActorLastSeenSeq(chId, "me");
      const seq = Number(r["seq"]);
      const mentions = JSON.parse(String(r["mentions_json"] ?? "[]")) as string[];
      const card = r["action_card_json"]
        ? (JSON.parse(String(r["action_card_json"])) as MessageActionCardData)
        : null;
      const threadRootId =
        r["thread_root_id"] != null ? String(r["thread_root_id"]) : null;
      const taskId = r["task_id"] != null ? String(r["task_id"]) : null;

      let kind: ActivityFeedEntry["kind"] | null = null;
      let title = `#${ch.slug}`;
      let artifactId: string | null = null;

      if (card?.kind === "loop_breaker") {
        kind = "loop_paused";
        title = `#${ch.slug} · Agent 连续讨论已暂停`;
      } else if (card?.kind === "artifact_published") {
        kind = "artifact_update";
        artifactId = existingArtifactIds.has(card.artifactId) ? card.artifactId : null;
        title = `${card.title} (v${String(card.version)})`;
      } else if (mentions.includes("me")) {
        kind = "mention";
        title = ch.kind === "dm" ? ch.name : `#${ch.slug} · 提及了你`;
      } else if (ch.kind === "dm") {
        kind = "dm";
        title = ch.name;
      } else if (threadRootId) {
        kind = "thread_reply";
        title = `#${ch.slug} · 线程回复`;
      }

      if (!kind) continue;

      entries.push({
        id: `act_${String(r["id"])}`,
        kind,
        channelId: ch.id,
        channelSlug: ch.slug,
        channelName: ch.name,
        threadRootId,
        taskId,
        artifactId,
        messageId: String(r["id"]),
        authorId: String(r["author_id"]),
        title,
        preview: String(r["body_md"]).slice(0, 140),
        unread: seq > seenSeq,
        createdAt: Number(r["created_at"]),
      });
    }

    return entries.sort((a, b) => b.createdAt - a.createdAt);
  }

  markAllActivityRead(): void {
    for (const ch of this.listChannels()) {
      this.markChannelSeen(ch.id, "me");
    }
  }

  searchMessages(query: string, channelId?: string | null): SearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const channels = new Map(this.listChannels().map((c) => [c.id, c]));
    const tokens = trimmed
      .replace(/["'*^():-]/g, " ")
      .split(/\s+/)
      .filter(Boolean);

    let rows: Record<string, unknown>[] = [];
    if (tokens.length > 0) {
      const ftsExpr = tokens.map((t) => `"${t}"*`).join(" AND ");
      try {
        rows = (
          channelId
            ? this.#db
                .prepare(
                  `SELECT m.* FROM messages_fts f
                   JOIN messages m ON m.seq = f.rowid
                   WHERE messages_fts MATCH ? AND m.channel_id = ?
                   ORDER BY m.seq DESC LIMIT 40`,
                )
                .all(ftsExpr, channelId)
            : this.#db
                .prepare(
                  `SELECT m.* FROM messages_fts f
                   JOIN messages m ON m.seq = f.rowid
                   WHERE messages_fts MATCH ?
                   ORDER BY m.seq DESC LIMIT 40`,
                )
                .all(ftsExpr)
        ) as Record<string, unknown>[];
      } catch {
        rows = [];
      }
    }

    if (rows.length === 0) {
      const likePattern = `%${trimmed}%`;
      rows = (
        channelId
          ? this.#db
              .prepare(
                `SELECT * FROM messages WHERE channel_id = ? AND body_md LIKE ?
                 ORDER BY seq DESC LIMIT 40`,
              )
              .all(channelId, likePattern)
          : this.#db
              .prepare(
                `SELECT * FROM messages WHERE body_md LIKE ? ORDER BY seq DESC LIMIT 40`,
              )
              .all(likePattern)
      ) as Record<string, unknown>[];
    }

    return rows.map((r) => {
      const chId = String(r["channel_id"]);
      const ch = channels.get(chId);
      const bodyMd = String(r["body_md"]);
      return {
        messageId: String(r["id"]),
        seq: Number(r["seq"]),
        channelId: chId,
        channelSlug: ch?.slug ?? chId,
        channelName: ch?.name ?? chId,
        threadRootId:
          r["thread_root_id"] != null ? String(r["thread_root_id"]) : null,
        authorId: String(r["author_id"]),
        snippet: bodyMd.slice(0, 180),
        bodyMd,
        createdAt: Number(r["created_at"]),
      };
    });
  }
}
