import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  antigravityRuntime,
  awaitIdle,
  classifyTool,
  claudeRuntime,
  codexRuntime,
  createCursorRuntime,
  createRuntimeRegistry,
  installedSessionCapabilities,
  observeAgent,
  piRuntime,
  promptAndWait,
  runtimeBrands,
  simpleStateOf,
  toolActionLabel,
  toolResultText,
  type AgentObserver,
  type Runtime,
  type RuntimeRegistry,
  type Session,
  type SessionOptions,
  type Unsubscribe,
} from "@botiverse/oar";
import {
  SUPPORTED_RUNTIME_IDS,
  type AgentActivityStep,
  type AgentProfile,
  type AgentRunStatus,
  type RuntimeAvailability,
  type RuntimeModelCatalog,
} from "@shared/models";
import type { WorkspaceStore } from "../db/store";
import { expandTildePath } from "../data-dir";
import type { JsonlSessionStore } from "../sessions/jsonl-store";

export interface TurnStreamDelta {
  textDelta?: string;
  toolTitle?: string | null;
  toolDetail?: string | null;
}

export interface TurnRunRequest {
  agent: AgentProfile;
  prompt: string;
  images?: Array<{ path: string; mediaType?: string }>;
  turnId: string;
  bridgeUrl: string;
  bridgeToken: string;
  cliBinDir: string;
  cliBinPath: string;
  onStreamDelta?: (delta: TurnStreamDelta) => void;
}

export interface TurnRunResult {
  text: string;
  aborted: boolean;
  error: string | null;
}

export interface AgentTurnRunner {
  listRuntimes(): Promise<RuntimeAvailability[]>;
  listModels(runtimeId: string, cwd?: string): Promise<RuntimeModelCatalog>;
  writeAgentBridgeFile(params: {
    agentId: string;
    turnId: string | null;
    bridgeUrl: string;
    bridgeToken: string;
  }): string;
  runTurn(req: TurnRunRequest): Promise<TurnRunResult>;
  stopAgent(agentId: string): Promise<void>;
  reconfigureAgent(agentId: string): Promise<void>;
  removeAgent(agentId: string): Promise<void>;
  resetSession(agentId: string): Promise<void>;
  disposeAll(): Promise<void>;
}

export interface AgentHostCallbacks {
  onAgentUpdated(agent: AgentProfile): void;
  onAgentStep(step: AgentActivityStep): void;
}

interface LiveSession {
  session: Session;
  runtimeId: string;
  modelId: string | null;
  effort: string | null;
  serviceTier: string | null;
  cwd: string;
  observer: AgentObserver;
  unsubscribeEvents: Unsubscribe;
  unsubscribeRaw: Unsubscribe;
  activeTurnListener?: (delta: TurnStreamDelta) => void;
}

const STALL_AFTER_MS = 45_000;

function buildSupportedRegistry(): RuntimeRegistry {
  const cursor = createCursorRuntime({
    execution: "subprocess",
    sdkModule: import.meta.resolve("@cursor/sdk"),
  });
  return createRuntimeRegistry([
    claudeRuntime,
    cursor,
    codexRuntime,
    antigravityRuntime,
    piRuntime,
  ]);
}

export class OarAgentHost implements AgentTurnRunner {
  readonly #store: WorkspaceStore;
  readonly #jsonl: JsonlSessionStore;
  readonly #sessionsDir: string;
  readonly #callbacks: AgentHostCallbacks;
  readonly #registry: RuntimeRegistry;
  readonly #live = new Map<string, LiveSession>();
  #closing = false;

  constructor(params: {
    store: WorkspaceStore;
    jsonl: JsonlSessionStore;
    sessionsDir: string;
    callbacks: AgentHostCallbacks;
  }) {
    this.#store = params.store;
    this.#jsonl = params.jsonl;
    this.#sessionsDir = params.sessionsDir;
    this.#callbacks = params.callbacks;
    this.#registry = buildSupportedRegistry();
    mkdirSync(this.#sessionsDir, { recursive: true });
  }

  async listRuntimes(): Promise<RuntimeAvailability[]> {
    const orderMap = new Map<string, number>(
      SUPPORTED_RUNTIME_IDS.map((id, idx) => [id, idx]),
    );
    const list = this.#registry
      .list()
      .filter((rt) => orderMap.has(rt.id))
      .sort((a, b) => (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99));

    const results = await Promise.all(
      list.map(async (rt): Promise<RuntimeAvailability> => {
        const brand = runtimeBrands[rt.id as keyof typeof runtimeBrands];
        const label = brand?.name ?? rt.id;
        const icons = brand
          ? "icons" in brand
            ? { iconLight: brand.icons.light, iconDark: brand.icons.dark }
            : { iconLight: brand.icon, iconDark: brand.icon }
          : {};
        if (!rt.installation) {
          return { id: rt.id, label, available: false, detail: "No installation probe", ...icons };
        }
        try {
          const snap = await rt.installation();
          if (snap.kind === "available") {
            return {
              id: rt.id,
              label,
              available: true,
              detail: "version" in snap && snap.version ? String(snap.version) : "Ready",
              ...icons,
            };
          }
          const reason =
            "reason" in snap && snap.reason ? `${snap.kind}: ${String(snap.reason)}` : snap.kind;
          return { id: rt.id, label, available: false, detail: reason, ...icons };
        } catch (err) {
          return {
            id: rt.id,
            label,
            available: false,
            detail: err instanceof Error ? err.message : String(err),
            ...icons,
          };
        }
      }),
    );

    return results;
  }

  async listModels(runtimeId: string, cwd?: string): Promise<RuntimeModelCatalog> {
    let runtime: Runtime;
    try {
      runtime = this.#registry.require(runtimeId);
    } catch {
      return {
        runtimeId,
        status: "unsupported",
        detail: `Unsupported runtime: ${runtimeId}`,
        models: [],
      };
    }

    if (!runtime.installation) {
      return {
        runtimeId,
        status: "unavailable",
        detail: "Runtime has no installation probe",
        models: [],
      };
    }

    let inst;
    try {
      inst = await runtime.installation();
    } catch (err) {
      return {
        runtimeId,
        status: "unavailable",
        detail: err instanceof Error ? err.message : String(err),
        models: [],
      };
    }

    if (inst.kind !== "available") {
      const detail =
        "reason" in inst && inst.reason ? `${inst.kind}: ${String(inst.reason)}` : inst.kind;
      return {
        runtimeId,
        status: "unavailable",
        detail,
        models: [],
      };
    }

    if (!runtime.listModels) {
      return {
        runtimeId,
        status: "unsupported",
        detail: "This runtime does not expose a model list",
        models: [],
      };
    }

    try {
      const candidateCwd = cwd && cwd.trim() ? expandTildePath(cwd.trim()) : "";
      const usableCwd =
        candidateCwd && !candidateCwd.includes("{agent_id}") && existsSync(candidateCwd)
          ? candidateCwd
          : undefined;
      const res = await runtime.listModels(inst, {
        ...(usableCwd ? { cwd: usableCwd } : {}),
        timeoutMs: 12_000,
      });

      if (res.kind === "unauthenticated") {
        return {
          runtimeId,
          status: "unauthenticated",
          detail: res.detail ?? "Sign in to this CLI first to list live models",
          models: [],
        };
      }
      if (res.kind === "unsupported") {
        return {
          runtimeId,
          status: "unsupported",
          detail: res.reason,
          models: [],
        };
      }

      return {
        runtimeId,
        status: "ok",
        detail: null,
        models: res.models.map((m) => ({
          id: m.id,
          displayName: m.displayName ?? m.id,
          providerName: m.provider?.displayName ?? m.provider?.id ?? null,
          resolvedId: m.resolvedId ?? null,
          isDefault: m.default === true,
          effortLevels: m.effortLevels ? [...m.effortLevels] : [],
          defaultEffort: m.defaultEffort ?? null,
          serviceTiers: m.serviceTiers ? [...m.serviceTiers] : [],
          defaultServiceTier: m.defaultServiceTier ?? null,
          disabledReason: m.disabled?.reason ?? null,
        })),
      };
    } catch (err) {
      return {
        runtimeId,
        status: "unavailable",
        detail: err instanceof Error ? err.message : String(err),
        models: [],
      };
    }
  }

  writeAgentBridgeFile(params: {
    agentId: string;
    turnId: string | null;
    bridgeUrl: string;
    bridgeToken: string;
  }): string {
    const bridgePath = join(this.#sessionsDir, `${params.agentId}.bridge.json`);
    writeFileSync(
      bridgePath,
      JSON.stringify(
        {
          url: params.bridgeUrl,
          token: params.bridgeToken,
          agentId: params.agentId,
          turnId: params.turnId,
        },
        null,
        2,
      ),
      { encoding: "utf8", mode: 0o600 },
    );
    return bridgePath;
  }

  async runTurn(req: TurnRunRequest): Promise<TurnRunResult> {
    if (this.#closing) {
      return { text: "", aborted: true, error: "Host is shutting down" };
    }

    const bridgePath = this.writeAgentBridgeFile({
      agentId: req.agent.id,
      turnId: req.turnId,
      bridgeUrl: req.bridgeUrl,
      bridgeToken: req.bridgeToken,
    });

    this.#updateStatus(req.agent.id, "working", null);
    this.#recordStep({
      agentId: req.agent.id,
      kind: "turn_start",
      title: "Turn started",
      detail: `turn=${req.turnId.slice(0, 8)} runtime=${req.agent.runtimeId}`,
    });

    let attachedLive: LiveSession | null = null;
    try {
      const live = await this.#ensureSession(req, bridgePath);
      attachedLive = live;
      await awaitIdle(live.session);
      live.activeTurnListener = req.onStreamDelta;
      const images =
        req.images && req.images.length > 0 && live.session.capabilities.images
          ? req.images
          : undefined;
      const run = await promptAndWait(
        live.session,
        req.prompt,
        images ? { images } : undefined,
      );

      if (run.kind === "rejected") {
        const msg = `Prompt rejected (${run.code}): ${run.reason}`;
        this.#updateStatus(req.agent.id, "error", msg);
        this.#recordStep({
          agentId: req.agent.id,
          kind: "error",
          title: "Prompt rejected",
          detail: msg,
        });
        return { text: "", aborted: false, error: msg };
      }

      if (run.kind === "interrupted") {
        this.#updateStatus(req.agent.id, "idle", null);
        this.#recordStep({
          agentId: req.agent.id,
          kind: "turn_end",
          title: "Turn interrupted",
          detail: run.by,
        });
        return { text: run.text, aborted: true, error: null };
      }

      if (run.kind === "handled") {
        this.#updateStatus(req.agent.id, "idle", null);
        return { text: "", aborted: false, error: null };
      }

      const isAborted = run.outcome.kind === "aborted";
      const isFailed = run.outcome.kind === "failed";
      if (isFailed) {
        const errText =
          "message" in run.outcome && run.outcome.message
            ? String(run.outcome.message)
            : "Turn failed";
        this.#updateStatus(req.agent.id, "error", errText);
        this.#recordStep({
          agentId: req.agent.id,
          kind: "error",
          title: "Turn failed",
          detail: errText,
        });
        return { text: run.text, aborted: false, error: errText };
      }

      this.#updateStatus(req.agent.id, "idle", null);
      this.#recordStep({
        agentId: req.agent.id,
        kind: "turn_end",
        title: isAborted ? "Turn aborted" : "Turn completed",
        detail: run.text ? `${String(run.text.length)} chars` : "done",
      });
      return { text: run.text, aborted: isAborted, error: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.#updateStatus(req.agent.id, "error", msg);
      this.#recordStep({
        agentId: req.agent.id,
        kind: "error",
        title: "Runtime error",
        detail: msg,
      });
      return { text: "", aborted: false, error: msg };
    } finally {
      if (attachedLive) {
        attachedLive.activeTurnListener = undefined;
      }
      // Clear turnId after completion while keeping agent CLI access valid
      this.writeAgentBridgeFile({
        agentId: req.agent.id,
        turnId: null,
        bridgeUrl: req.bridgeUrl,
        bridgeToken: req.bridgeToken,
      });
    }
  }

  async stopAgent(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    if (live) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(agentId, live);
    }
    this.#updateStatus(agentId, "stopped", null);
  }

  async reconfigureAgent(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    if (live) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(agentId, live);
    }
    const existing = this.#store.getAgent(agentId);
    if (existing) {
      const updated = this.#store.setAgentRuntimeState(agentId, {
        status: "idle",
        statusDetail: null,
      });
      this.#callbacks.onAgentUpdated(updated);
    }
  }

  async removeAgent(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    if (live) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(agentId, live);
    }
    rmSync(join(this.#sessionsDir, `${agentId}.bridge.json`), { force: true });
  }

  async resetSession(agentId: string): Promise<void> {
    const live = this.#live.get(agentId);
    if (live) {
      await this.#disposeLive(agentId, live);
    }
    const updated = this.#store.setAgentRuntimeState(agentId, {
      nativeSessionId: null,
      status: "idle",
      statusDetail: null,
    });
    this.#callbacks.onAgentUpdated(updated);
    this.#recordStep({
      agentId,
      kind: "turn_end",
      title: "Session reset",
      detail: "Cleared native runtime session binding",
    });
  }

  async disposeAll(): Promise<void> {
    this.#closing = true;
    await Promise.allSettled(
      [...this.#live.entries()].map(([agentId, live]) => this.#disposeLive(agentId, live)),
    );
  }

  async #ensureSession(req: TurnRunRequest, bridgePath: string): Promise<LiveSession> {
    const freshAgent = this.#store.getAgent(req.agent.id) ?? req.agent;
    const existing = this.#live.get(freshAgent.id);
    if (
      existing &&
      existing.runtimeId === freshAgent.runtimeId &&
      existing.modelId === freshAgent.modelId &&
      existing.effort === freshAgent.effort &&
      existing.serviceTier === freshAgent.serviceTier &&
      existing.cwd === freshAgent.cwd
    ) {
      return existing;
    }
    if (existing) {
      await this.#disposeLive(freshAgent.id, existing);
    }

    const runtime = this.#registry.require(freshAgent.runtimeId);
    const installation = await this.#requireInstallation(runtime);
    const caps = installedSessionCapabilities(runtime, installation);
    const refused = caps.refusedSessionOptions ?? {};

    const currentPath = process.env["PATH"] ?? "/usr/bin:/bin";
    if (!existsSync(freshAgent.cwd) && freshAgent.cwd.includes("/.raft_local/")) {
      mkdirSync(freshAgent.cwd, { recursive: true });
    }
    const baseOpts: SessionOptions = {
      cwd: freshAgent.cwd,
      ...(freshAgent.modelId && freshAgent.modelId !== "default"
        ? { model: freshAgent.modelId }
        : {}),
      ...(freshAgent.effort
        ? {
            effort: freshAgent.effort,
            ...(!refused.effortFallback ? { effortFallback: "lower" as const } : {}),
          }
        : {}),
      ...(freshAgent.serviceTier && !refused.serviceTier
        ? {
            serviceTier: freshAgent.serviceTier,
            ...(!refused.serviceTierFallback
              ? { serviceTierFallback: "default" as const }
              : {}),
          }
        : {}),
      ...(!refused.name ? { name: `RaftLocal @${freshAgent.handle}` } : {}),
      ...(!refused.env
        ? {
            env: {
              RAFTLOCAL_BRIDGE_CONFIG: bridgePath,
              RAFTLOCAL_URL: req.bridgeUrl,
              RAFTLOCAL_TOKEN: req.bridgeToken,
              RAFTLOCAL_AGENT_ID: freshAgent.id,
              PATH: `${req.cliBinDir}:${currentPath}`,
            },
          }
        : {}),
      ...(freshAgent.systemPrompt && !refused.appendSystemPrompt
        ? { appendSystemPrompt: freshAgent.systemPrompt }
        : {}),
    };

    let session: Session;
    if (freshAgent.nativeSessionId) {
      try {
        session = await runtime.session(installation, {
          ...baseOpts,
          resume: freshAgent.nativeSessionId,
        });
      } catch {
        // Native session missing or cwd changed: start fresh cleanly
        session = await runtime.session(installation, baseOpts);
      }
    } else {
      session = await runtime.session(installation, baseOpts);
    }

    const updated = this.#store.setAgentRuntimeState(freshAgent.id, {
      nativeSessionId: session.id,
      status: "working",
      statusDetail: null,
    });
    this.#callbacks.onAgentUpdated(updated);

    const live = this.#attachSession(freshAgent, session);
    return live;
  }

  async #requireInstallation(runtime: Runtime) {
    if (!runtime.installation) {
      throw new Error(`Runtime "${runtime.id}" does not support installation probing`);
    }
    const snap = await runtime.installation();
    if (snap.kind !== "available") {
      const reason =
        "reason" in snap && snap.reason ? `${snap.kind} (${String(snap.reason)})` : snap.kind;
      throw new Error(`Runtime "${runtime.id}" is unavailable: ${reason}`);
    }
    return snap;
  }

  #attachSession(agent: AgentProfile, session: Session): LiveSession {
    const agentId = agent.id;
    const runtimeId = agent.runtimeId;
    const unsubscribeRaw = session.rawEvents((record) => {
      this.#jsonl.appendRawEvent(agentId, record);
      if (record.kind === "response" && record.body.kind === "exited") {
        const current = this.#live.get(agentId);
        if (current?.session === session) {
          this.#releaseLive(agentId, current);
        }
      }
    });

    let liveRef: LiveSession | null = null;
    const activeTools = new Map<string, string>();
    const unsubscribeEvents = session.events(
      (event) => {
        if (event.kind === "text_delta") {
          if (event.agentPath.length === 0 && event.text) {
            liveRef?.activeTurnListener?.({ textDelta: event.text });
          }
        } else if (event.kind === "tool_call_started") {
          const classified = classifyTool(runtimeId, event.tool, event.input);
          const label =
            classified.kind === "other"
              ? (event.toolName ?? event.tool)
              : toolActionLabel(classified.kind, "running");
          const detail = (classified.detail ?? event.input ?? "").slice(0, 240);
          activeTools.set(event.callId, label);
          this.#recordStep({
            agentId,
            kind: "tool_start",
            title: label,
            detail,
          });
          liveRef?.activeTurnListener?.({
            toolTitle: label,
            toolDetail: detail || null,
          });
        } else if (event.kind === "tool_call_input") {
          const prevLabel = activeTools.get(event.callId);
          if (prevLabel) {
            liveRef?.activeTurnListener?.({
              toolTitle: prevLabel,
              toolDetail: event.input.slice(0, 240) || null,
            });
          }
        } else if (event.kind === "tool_call_ended") {
          activeTools.delete(event.callId);
          const out = event.content ? (toolResultText(event.content) ?? "") : "";
          this.#recordStep({
            agentId,
            kind: event.result === "failed" ? "error" : "tool_end",
            title: event.result === "failed" ? "Tool failed" : "Tool finished",
            detail: out.slice(0, 240),
          });
          liveRef?.activeTurnListener?.({
            toolTitle: null,
            toolDetail: null,
          });
        } else if (event.kind === "reasoning" && event.content.kind === "text") {
          const snippet = event.content.text.trim().slice(0, 200);
          if (snippet) {
            this.#recordStep({
              agentId,
              kind: "thinking",
              title: "Thinking",
              detail: snippet,
            });
            if (activeTools.size === 0) {
              liveRef?.activeTurnListener?.({
                toolTitle: "Thinking",
                toolDetail: snippet.slice(0, 120),
              });
            }
          }
        }
      },
      { coalesceText: { maxHoldMs: 80 } },
    );

    const observer = observeAgent(session, { stallAfterMs: STALL_AFTER_MS });
    observer.subscribe((view) => {
      const simple = simpleStateOf(view);
      const mapped: AgentRunStatus =
        simple === "busy"
          ? "working"
          : simple === "stuck"
            ? "stuck"
            : simple === "error"
              ? "error"
              : "idle";
      this.#updateStatus(agentId, mapped, null);
    });

    const live: LiveSession = {
      session,
      runtimeId,
      modelId: agent.modelId,
      effort: agent.effort,
      serviceTier: agent.serviceTier,
      cwd: agent.cwd,
      observer,
      unsubscribeEvents,
      unsubscribeRaw,
    };
    liveRef = live;
    this.#live.set(agentId, live);
    return live;
  }

  async #disposeLive(agentId: string, live: LiveSession): Promise<void> {
    this.#releaseLive(agentId, live);
    try {
      await live.session.dispose();
    } catch {
      // Ignore dispose error on exited child
    }
  }

  #releaseLive(agentId: string, live: LiveSession): void {
    if (this.#live.get(agentId) === live) {
      this.#live.delete(agentId);
    }
    live.observer.dispose();
    live.unsubscribeEvents();
    live.unsubscribeRaw();
  }

  #updateStatus(agentId: string, status: AgentRunStatus, detail: string | null): void {
    const existing = this.#store.getAgent(agentId);
    if (!existing) return;
    if (existing.status === status && existing.statusDetail === detail) return;
    const updated = this.#store.setAgentRuntimeState(agentId, {
      status,
      statusDetail: detail,
    });
    this.#callbacks.onAgentUpdated(updated);
  }

  #recordStep(params: {
    agentId: string;
    kind: AgentActivityStep["kind"];
    title: string;
    detail: string;
  }): void {
    const step: AgentActivityStep = {
      id: `stp_${randomUUID().slice(0, 12)}`,
      agentId: params.agentId,
      kind: params.kind,
      title: params.title,
      detail: params.detail,
      createdAt: Date.now(),
    };
    this.#jsonl.appendStep(step);
    this.#callbacks.onAgentStep(step);
  }
}
