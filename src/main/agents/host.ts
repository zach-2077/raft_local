import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  antigravityRuntime,
  awaitIdle,
  classifyTool,
  claudeRuntime,
  codexRuntime,
  createCursorRuntime,
  createRuntimeRegistry,
  grokRuntime,
  installedSessionCapabilities,
  observeAgent,
  piRuntime,
  promptAndWait,
  runtimeBrands,
  simpleStateOf,
  toolActionLabel,
  toolResultText,
  type AgentObserver,
  type LoginAccount,
  type ProviderLoginEvent,
  type ProviderLoginPrompt,
  type Runtime,
  type RuntimeRegistry,
  type Session,
  type SessionOptions,
  type Unsubscribe,
} from "@botiverse/oar";
import {
  resolveAgentSessionScopeKey,
  SUPPORTED_RUNTIME_IDS,
  type AgentActivityStep,
  type AgentProfile,
  type AgentRunStatus,
  type RuntimeAuthStatusInfo,
  type RuntimeAvailability,
  type RuntimeLoginProgressEvent,
  type RuntimeLoginResultInfo,
  type RuntimeModelCatalog,
  type SessionIsolationLevel,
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
  scopeKey?: string;
  channelId?: string;
  threadRootId?: string | null;
  taskId?: string | null;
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
  getRuntimeAuthStatus?(runtimeId: string): Promise<RuntimeAuthStatusInfo>;
  loginRuntime?(
    runtimeId: string,
    hooks?: {
      onProgress?: (progress: RuntimeLoginProgressEvent) => void;
      onAutoOpenUrl?: (url: string) => void;
    },
  ): Promise<RuntimeLoginResultInfo>;
  submitRuntimeLoginInput?(runtimeId: string, value: string): void;
  cancelRuntimeLogin?(runtimeId: string): void;
  logoutRuntime?(runtimeId: string): Promise<RuntimeAuthStatusInfo>;
  writeAgentBridgeFile(params: {
    agentId: string;
    scopeKey?: string;
    channelId?: string;
    threadRootId?: string | null;
    taskId?: string | null;
    turnId: string | null;
    bridgeUrl: string;
    bridgeToken: string;
  }): string;
  runTurn(req: TurnRunRequest): Promise<TurnRunResult>;
  stopAgent(agentId: string, scopeOrChannelId?: string): Promise<void>;
  reconfigureAgent(agentId: string): Promise<void>;
  removeAgent(agentId: string): Promise<void>;
  resetSession(agentId: string, scopeOrChannelId?: string): Promise<void>;
  disposeAll(): Promise<void>;
}

export interface AgentHostCallbacks {
  onAgentUpdated(agent: AgentProfile): void;
  onAgentStep(step: AgentActivityStep): void;
}

interface LiveSession {
  key: string;
  agentId: string;
  scopeKey: string;
  channelId: string | null;
  session: Session;
  runtimeId: string;
  modelId: string | null;
  effort: string | null;
  serviceTier: string | null;
  sessionIsolation: SessionIsolationLevel;
  cwd: string;
  observer: AgentObserver;
  unsubscribeEvents: Unsubscribe;
  unsubscribeRaw: Unsubscribe;
  activeTurnListener?: (delta: TurnStreamDelta) => void;
}

const STALL_AFTER_MS = 45_000;

function buildSupportedRegistry(): RuntimeRegistry {
  const runtimes: Runtime[] = [claudeRuntime];
  try {
    const sdkModule = import.meta.resolve("@cursor/sdk");
    runtimes.push(
      createCursorRuntime({
        execution: "subprocess",
        sdkModule,
      }),
    );
  } catch {
    // @cursor/sdk is an optional proprietary dependency; skip if omitted (--no-optional)
  }
  runtimes.push(grokRuntime, codexRuntime, antigravityRuntime, piRuntime);
  return createRuntimeRegistry(runtimes);
}

function formatLoginAccount(account?: LoginAccount): string | null {
  if (!account) return null;
  if (account.email && account.plan) return `${account.email} (${account.plan})`;
  if (account.email) return account.email;
  if (account.plan) return account.plan;
  if (account.method) return account.method;
  return account.credential ?? null;
}

interface ActiveRuntimeLogin {
  controller: AbortController;
  promise: Promise<RuntimeLoginResultInfo>;
  progress: RuntimeLoginProgressEvent;
  listeners: Set<(progress: RuntimeLoginProgressEvent) => void>;
  resolvePrompt: ((value: string) => void) | null;
  rejectPrompt: ((reason: Error) => void) | null;
}

export class OarAgentHost implements AgentTurnRunner {
  readonly #store: WorkspaceStore;
  readonly #jsonl: JsonlSessionStore;
  readonly #sessionsDir: string;
  readonly #callbacks: AgentHostCallbacks;
  readonly #registry: RuntimeRegistry;
  readonly #live = new Map<string, LiveSession>();
  readonly #activeTurnsByAgent = new Map<string, number>();
  readonly #activeLogins = new Map<string, ActiveRuntimeLogin>();
  #closing = false;

  constructor(params: {
    store: WorkspaceStore;
    jsonl: JsonlSessionStore;
    sessionsDir: string;
    callbacks: AgentHostCallbacks;
    registry?: RuntimeRegistry;
  }) {
    this.#store = params.store;
    this.#jsonl = params.jsonl;
    this.#sessionsDir = params.sessionsDir;
    this.#callbacks = params.callbacks;
    this.#registry = params.registry ?? buildSupportedRegistry();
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
              canLogin: Boolean(rt.login),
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

  async getRuntimeAuthStatus(runtimeId: string): Promise<RuntimeAuthStatusInfo> {
    let runtime: Runtime;
    try {
      runtime = this.#registry.require(runtimeId);
    } catch {
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unavailable",
        accountLabel: null,
        detail: `Unsupported runtime: ${runtimeId}`,
      };
    }

    const canLogin = Boolean(runtime.login);
    const canLogout = Boolean(runtime.logout);
    if (!runtime.installation) {
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unavailable",
        accountLabel: null,
        detail: "Runtime has no installation probe",
      };
    }

    let inst;
    try {
      inst = await runtime.installation();
    } catch (err) {
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unavailable",
        accountLabel: null,
        detail: err instanceof Error ? err.message : String(err),
      };
    }

    if (inst.kind !== "available") {
      const detail =
        "reason" in inst && inst.reason ? `${inst.kind}: ${String(inst.reason)}` : inst.kind;
      return {
        runtimeId,
        canLogin: false,
        canLogout: false,
        state: "unavailable",
        accountLabel: null,
        detail,
      };
    }

    if (!runtime.authStatus) {
      return {
        runtimeId,
        canLogin,
        canLogout,
        state: "unknown",
        accountLabel: null,
        detail: null,
      };
    }

    try {
      const auth = await runtime.authStatus(inst, { timeoutMs: 6_000 });
      if (auth.kind === "logged_in") {
        return {
          runtimeId,
          canLogin,
          canLogout,
          state: "logged_in",
          accountLabel: formatLoginAccount(auth.account),
          detail: null,
        };
      }
      if (auth.kind === "logged_out") {
        return {
          runtimeId,
          canLogin,
          canLogout,
          state: "logged_out",
          accountLabel: null,
          detail: auth.detail ?? null,
        };
      }
      return {
        runtimeId,
        canLogin,
        canLogout,
        state: "unknown",
        accountLabel: null,
        detail: auth.detail ?? null,
      };
    } catch (err) {
      return {
        runtimeId,
        canLogin,
        canLogout,
        state: "unknown",
        accountLabel: null,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async loginRuntime(
    runtimeId: string,
    hooks?: {
      onProgress?: (progress: RuntimeLoginProgressEvent) => void;
      onAutoOpenUrl?: (url: string) => void;
    },
  ): Promise<RuntimeLoginResultInfo> {
    const existing = this.#activeLogins.get(runtimeId);
    if (existing) {
      if (hooks?.onProgress) {
        existing.listeners.add(hooks.onProgress);
        if (
          existing.progress.authUrl ||
          existing.progress.userCode ||
          existing.progress.instructions ||
          existing.progress.promptMessage
        ) {
          hooks.onProgress({ ...existing.progress });
        }
      }
      return existing.promise;
    }

    let runtime: Runtime;
    try {
      runtime = this.#registry.require(runtimeId);
    } catch {
      return {
        runtimeId,
        status: "unsupported",
        accountLabel: null,
        detail: `Unsupported runtime: ${runtimeId}`,
      };
    }

    if (!runtime.installation || !runtime.login) {
      return {
        runtimeId,
        status: "unsupported",
        accountLabel: null,
        detail: `${runtime.id} does not support interactive sign-in`,
      };
    }

    const controller = new AbortController();
    const listeners = new Set<(progress: RuntimeLoginProgressEvent) => void>();
    if (hooks?.onProgress) {
      listeners.add(hooks.onProgress);
    }
    const active: ActiveRuntimeLogin = {
      controller,
      promise: Promise.resolve({
        runtimeId,
        status: "cancelled",
        accountLabel: null,
        detail: null,
      }),
      progress: {
        runtimeId,
        authUrl: null,
        userCode: null,
        instructions: null,
        promptMessage: null,
        promptPlaceholder: null,
      },
      listeners,
      resolvePrompt: null,
      rejectPrompt: null,
    };

    const emitProgress = () => {
      const snapshot = { ...active.progress };
      for (const fn of active.listeners) {
        try {
          fn(snapshot);
        } catch {
          // Ignore callback error
        }
      }
    };

    let autoOpened = false;
    const installationFn = runtime.installation;
    const loginFn = runtime.login;
    this.#activeLogins.set(runtimeId, active);

    const promise = (async (): Promise<RuntimeLoginResultInfo> => {
      try {
        let inst;
        try {
          inst = await installationFn();
        } catch (err) {
          return {
            runtimeId,
            status: "failed",
            accountLabel: null,
            detail: err instanceof Error ? err.message : String(err),
          };
        }

        if (inst.kind !== "available") {
          const detail =
            "reason" in inst && inst.reason ? `${inst.kind}: ${String(inst.reason)}` : inst.kind;
          return {
            runtimeId,
            status: "failed",
            accountLabel: null,
            detail,
          };
        }

        const res = await loginFn(inst, {
          signal: controller.signal,
          onEvent: (event: ProviderLoginEvent) => {
            if (event.kind === "auth_url") {
              active.progress.authUrl = event.url;
              if (event.instructions) {
                active.progress.instructions = event.instructions;
              }
              emitProgress();
              // Cursor's SDK login disables its own browser launcher and delegates URL opening to the host.
              if (!autoOpened && runtime.id === "cursor") {
                autoOpened = true;
                hooks?.onAutoOpenUrl?.(event.url);
              }
            } else if (event.kind === "device_code") {
              active.progress.authUrl = event.verificationUri;
              active.progress.userCode = event.userCode;
              emitProgress();
            } else if (event.kind === "info") {
              active.progress.instructions = event.message;
              emitProgress();
            }
          },
          prompt: (promptReq: ProviderLoginPrompt) => {
            if (promptReq.kind === "select" && promptReq.options.length > 0) {
              return Promise.resolve(promptReq.options[0]!.id);
            }
            active.progress.promptMessage = promptReq.message;
            active.progress.promptPlaceholder =
              "placeholder" in promptReq ? (promptReq.placeholder ?? null) : null;

            return new Promise<string>((resolve, reject) => {
              const onAbort = () => {
                active.resolvePrompt = null;
                active.rejectPrompt = null;
                active.progress.promptMessage = null;
                active.progress.promptPlaceholder = null;
                reject(new Error("Sign-in prompt cancelled"));
              };
              if (controller.signal.aborted || promptReq.signal?.aborted) {
                onAbort();
                return;
              }
              controller.signal.addEventListener("abort", onAbort, { once: true });
              promptReq.signal?.addEventListener("abort", onAbort, { once: true });
              active.resolvePrompt = (val: string) => {
                controller.signal.removeEventListener("abort", onAbort);
                promptReq.signal?.removeEventListener("abort", onAbort);
                active.resolvePrompt = null;
                active.rejectPrompt = null;
                active.progress.promptMessage = null;
                active.progress.promptPlaceholder = null;
                emitProgress();
                resolve(val);
              };
              active.rejectPrompt = (err: Error) => {
                controller.signal.removeEventListener("abort", onAbort);
                promptReq.signal?.removeEventListener("abort", onAbort);
                active.resolvePrompt = null;
                active.rejectPrompt = null;
                active.progress.promptMessage = null;
                active.progress.promptPlaceholder = null;
                reject(err);
              };
              emitProgress();
            });
          },
        });

        if (res.kind === "logged_in") {
          return {
            runtimeId,
            status: "logged_in",
            accountLabel: formatLoginAccount(res.account),
            detail: null,
          };
        }
        if (res.kind === "cancelled") {
          return {
            runtimeId,
            status: "cancelled",
            accountLabel: null,
            detail: null,
          };
        }
        if (res.kind === "unsupported") {
          return {
            runtimeId,
            status: "unsupported",
            accountLabel: null,
            detail: res.detail ?? res.reason,
          };
        }
        return {
          runtimeId,
          status: "failed",
          accountLabel: null,
          detail: res.detail ?? res.reason,
        };
      } catch (err) {
        if (controller.signal.aborted) {
          return {
            runtimeId,
            status: "cancelled",
            accountLabel: null,
            detail: null,
          };
        }
        return {
          runtimeId,
          status: "failed",
          accountLabel: null,
          detail: err instanceof Error ? err.message : String(err),
        };
      } finally {
        if (this.#activeLogins.get(runtimeId) === active) {
          this.#activeLogins.delete(runtimeId);
        }
      }
    })();

    active.promise = promise;
    return promise;
  }

  submitRuntimeLoginInput(runtimeId: string, value: string): void {
    const active = this.#activeLogins.get(runtimeId);
    if (active?.resolvePrompt) {
      active.resolvePrompt(value);
    }
  }

  cancelRuntimeLogin(runtimeId: string): void {
    const active = this.#activeLogins.get(runtimeId);
    if (!active) return;
    active.controller.abort();
  }

  async logoutRuntime(runtimeId: string): Promise<RuntimeAuthStatusInfo> {
    this.cancelRuntimeLogin(runtimeId);
    let runtime: Runtime;
    try {
      runtime = this.#registry.require(runtimeId);
    } catch {
      return this.getRuntimeAuthStatus(runtimeId);
    }
    if (!runtime.installation || !runtime.logout) {
      return this.getRuntimeAuthStatus(runtimeId);
    }
    try {
      const inst = await runtime.installation();
      if (inst.kind === "available") {
        await runtime.logout(inst, { timeoutMs: 10_000 });
      }
    } catch {
      // Fall through to authoritative authStatus check
    }
    return this.getRuntimeAuthStatus(runtimeId);
  }

  #sessionKey(agentId: string, scopeKey: string): string {
    return `${agentId}::${scopeKey}`;
  }

  #resolveScopeKey(
    agent: AgentProfile,
    params: {
      scopeKey?: string;
      channelId?: string | null;
      threadRootId?: string | null;
      taskId?: string | null;
    },
  ): string {
    if (params.scopeKey) return params.scopeKey;
    return resolveAgentSessionScopeKey(agent.sessionIsolation, {
      channelId: params.channelId,
      threadRootId: params.threadRootId,
      taskId: params.taskId,
    });
  }

  #liveEntriesForAgent(agentId: string): LiveSession[] {
    const out: LiveSession[] = [];
    const prefix = `${agentId}::`;
    for (const [key, live] of this.#live.entries()) {
      if (key === agentId || key.startsWith(prefix)) {
        out.push(live);
      }
    }
    return out;
  }

  #matchingLiveSessions(agentId: string, scopeOrChannelId?: string): LiveSession[] {
    const all = this.#liveEntriesForAgent(agentId);
    if (!scopeOrChannelId) return all;
    return all.filter(
      (live) =>
        live.scopeKey === scopeOrChannelId ||
        live.channelId === scopeOrChannelId ||
        live.scopeKey === `channel:${scopeOrChannelId}`,
    );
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
    const effectiveScope =
      params.scopeKey ??
      (params.channelId ? `channel:${params.channelId}` : "global");
    const safeScope = effectiveScope.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const fileName = `${params.agentId}__${safeScope}.bridge.json`;
    const bridgePath = join(this.#sessionsDir, fileName);
    writeFileSync(
      bridgePath,
      JSON.stringify(
        {
          url: params.bridgeUrl,
          token: params.bridgeToken,
          agentId: params.agentId,
          scopeKey: effectiveScope,
          channelId: params.channelId ?? null,
          threadRootId: params.threadRootId ?? null,
          taskId: params.taskId ?? null,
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

    const freshAgent = this.#store.getAgent(req.agent.id) ?? req.agent;
    const scopeKey = this.#resolveScopeKey(freshAgent, req);

    const bridgePath = this.writeAgentBridgeFile({
      agentId: freshAgent.id,
      scopeKey,
      ...(req.channelId ? { channelId: req.channelId } : {}),
      threadRootId: req.threadRootId ?? null,
      taskId: req.taskId ?? null,
      turnId: req.turnId,
      bridgeUrl: req.bridgeUrl,
      bridgeToken: req.bridgeToken,
    });

    this.#activeTurnsByAgent.set(
      freshAgent.id,
      (this.#activeTurnsByAgent.get(freshAgent.id) ?? 0) + 1,
    );
    this.#updateStatus(freshAgent.id, "working", null);
    this.#recordStep({
      agentId: freshAgent.id,
      kind: "turn_start",
      title: "Turn started",
      detail: `turn=${req.turnId.slice(0, 8)} scope=${scopeKey} runtime=${freshAgent.runtimeId}`,
    });

    let attachedLive: LiveSession | null = null;
    let turnError: string | null = null;
    try {
      const live = await this.#ensureSession(req, freshAgent, scopeKey, bridgePath);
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
        turnError = msg;
        this.#recordStep({
          agentId: req.agent.id,
          kind: "error",
          title: "Prompt rejected",
          detail: msg,
        });
        return { text: "", aborted: false, error: msg };
      }

      if (run.kind === "interrupted") {
        this.#recordStep({
          agentId: req.agent.id,
          kind: "turn_end",
          title: "Turn interrupted",
          detail: run.by,
        });
        return { text: run.text, aborted: true, error: null };
      }

      if (run.kind === "handled") {
        return { text: "", aborted: false, error: null };
      }

      const isAborted = run.outcome.kind === "aborted";
      const isFailed = run.outcome.kind === "failed";
      if (isFailed) {
        const errText =
          "message" in run.outcome && run.outcome.message
            ? String(run.outcome.message)
            : "Turn failed";
        turnError = errText;
        this.#recordStep({
          agentId: req.agent.id,
          kind: "error",
          title: "Turn failed",
          detail: errText,
        });
        return { text: run.text, aborted: false, error: errText };
      }

      this.#recordStep({
        agentId: req.agent.id,
        kind: "turn_end",
        title: isAborted ? "Turn aborted" : "Turn completed",
        detail: run.text ? `${String(run.text.length)} chars` : "done",
      });
      return { text: run.text, aborted: isAborted, error: null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      turnError = msg;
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
      const rem = Math.max(0, (this.#activeTurnsByAgent.get(req.agent.id) ?? 1) - 1);
      if (rem === 0) {
        this.#activeTurnsByAgent.delete(req.agent.id);
        if (turnError) {
          this.#updateStatus(req.agent.id, "error", turnError);
        } else {
          this.#updateStatus(req.agent.id, "idle", null);
        }
      } else {
        this.#activeTurnsByAgent.set(req.agent.id, rem);
        this.#updateStatus(req.agent.id, "working", null);
      }
      // Clear turnId after completion while keeping agent CLI access valid
      this.writeAgentBridgeFile({
        agentId: freshAgent.id,
        scopeKey,
        ...(req.channelId ? { channelId: req.channelId } : {}),
        threadRootId: req.threadRootId ?? null,
        taskId: req.taskId ?? null,
        turnId: null,
        bridgeUrl: req.bridgeUrl,
        bridgeToken: req.bridgeToken,
      });
    }
  }

  async stopAgent(agentId: string, scopeOrChannelId?: string): Promise<void> {
    const targets = this.#matchingLiveSessions(agentId, scopeOrChannelId);

    for (const live of targets) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(live);
    }

    if (!scopeOrChannelId || (this.#activeTurnsByAgent.get(agentId) ?? 0) === 0) {
      this.#activeTurnsByAgent.delete(agentId);
      this.#updateStatus(agentId, "stopped", null);
    }
  }

  async reconfigureAgent(agentId: string): Promise<void> {
    for (const live of this.#liveEntriesForAgent(agentId)) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(live);
    }
    this.#activeTurnsByAgent.delete(agentId);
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
    for (const live of this.#liveEntriesForAgent(agentId)) {
      try {
        await live.session.abort();
      } catch {
        // Ignore abort race
      }
      await this.#disposeLive(live);
    }
    this.#activeTurnsByAgent.delete(agentId);
    rmSync(join(this.#sessionsDir, `${agentId}.bridge.json`), { force: true });
    if (existsSync(this.#sessionsDir)) {
      for (const f of readdirSync(this.#sessionsDir)) {
        if (f.startsWith(`${agentId}__`) && f.endsWith(".bridge.json")) {
          rmSync(join(this.#sessionsDir, f), { force: true });
        }
      }
    }
  }

  async resetSession(agentId: string, scopeOrChannelId?: string): Promise<void> {
    if (scopeOrChannelId) {
      for (const live of this.#matchingLiveSessions(agentId, scopeOrChannelId)) {
        await this.#disposeLive(live);
      }
      this.#store.clearAgentSessions(agentId, scopeOrChannelId);
      const updated = this.#store.getAgent(agentId);
      if (updated) {
        this.#callbacks.onAgentUpdated(updated);
      }
      this.#recordStep({
        agentId,
        kind: "turn_end",
        title: "Scoped session reset",
        detail: `Cleared session binding for scope=${scopeOrChannelId}`,
      });
      return;
    }

    for (const live of this.#liveEntriesForAgent(agentId)) {
      await this.#disposeLive(live);
    }
    this.#store.clearAgentSessions(agentId);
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
      detail: "Cleared all runtime session bindings",
    });
  }

  async disposeAll(): Promise<void> {
    this.#closing = true;
    for (const active of this.#activeLogins.values()) {
      active.controller.abort();
    }
    this.#activeLogins.clear();
    await Promise.allSettled(
      [...this.#live.values()].map((live) => this.#disposeLive(live)),
    );
  }

  async #ensureSession(
    req: TurnRunRequest,
    freshAgent: AgentProfile,
    scopeKey: string,
    bridgePath: string,
  ): Promise<LiveSession> {
    const channelId = scopeKey === "global" ? null : (req.channelId ?? null);
    const sessionKey = this.#sessionKey(freshAgent.id, scopeKey);
    const existing = this.#live.get(sessionKey);
    if (
      existing &&
      existing.runtimeId === freshAgent.runtimeId &&
      existing.modelId === freshAgent.modelId &&
      existing.effort === freshAgent.effort &&
      existing.serviceTier === freshAgent.serviceTier &&
      existing.sessionIsolation === freshAgent.sessionIsolation &&
      existing.cwd === freshAgent.cwd
    ) {
      return existing;
    }
    if (existing) {
      await this.#disposeLive(existing);
    }

    const runtime = this.#registry.require(freshAgent.runtimeId);
    const installation = await this.#requireInstallation(runtime);
    const caps = installedSessionCapabilities(runtime, installation);
    const refused = caps.refusedSessionOptions ?? {};

    const currentPath = process.env["PATH"] ?? "/usr/bin:/bin";
    if (!existsSync(freshAgent.cwd) && freshAgent.cwd.includes("/.raft_local/")) {
      mkdirSync(freshAgent.cwd, { recursive: true });
    }
    const channelObj = channelId ? this.#store.getChannel(channelId) : null;
    const channelPrefix = channelObj
      ? channelObj.kind === "dm"
        ? "DM"
        : `#${channelObj.slug}`
      : "";
    let sessionLabel = `RaftLocal @${freshAgent.handle}`;
    if (scopeKey === "global") {
      sessionLabel = `RaftLocal @${freshAgent.handle} (Global)`;
    } else if (scopeKey.startsWith("thread:") && req.threadRootId) {
      sessionLabel = `RaftLocal @${freshAgent.handle} (${channelPrefix} thread ${req.threadRootId.slice(0, 8)})`;
    } else if (scopeKey.startsWith("task:") && req.taskId) {
      const task = this.#store.getTask(req.taskId);
      sessionLabel = `RaftLocal @${freshAgent.handle} (${task ? task.ref : `${channelPrefix} task`})`;
    } else if (channelPrefix) {
      sessionLabel = `RaftLocal @${freshAgent.handle} (${channelPrefix})`;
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
      ...(!refused.name ? { name: sessionLabel } : {}),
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

    const resumeId =
      this.#store.getAgentSessionId(freshAgent.id, scopeKey) ??
      (scopeKey === "global" ? freshAgent.nativeSessionId : null);

    let session: Session;
    if (resumeId) {
      try {
        const resumeOpts: SessionOptions =
          runtime.id === "grok"
            ? (() => {
                // Grok retains the saved appendSystemPrompt on resume and rejects passing it alone.
                const { appendSystemPrompt: _omit, ...rest } = baseOpts;
                return { ...rest, resume: resumeId };
              })()
            : { ...baseOpts, resume: resumeId };
        session = await runtime.session(installation, resumeOpts);
      } catch {
        // Native session missing or cwd changed: start fresh cleanly
        session = await runtime.session(installation, baseOpts);
      }
    } else {
      session = await runtime.session(installation, baseOpts);
    }

    this.#store.setAgentSessionId({
      agentId: freshAgent.id,
      scopeKey,
      nativeSessionId: session.id,
      channelId,
      threadRootId: scopeKey.startsWith("thread:") ? (req.threadRootId ?? null) : null,
      taskId: scopeKey.startsWith("task:") ? (req.taskId ?? null) : null,
    });
    const updated = this.#store.setAgentRuntimeState(freshAgent.id, {
      nativeSessionId: session.id,
      status: "working",
      statusDetail: null,
    });
    this.#callbacks.onAgentUpdated(updated);

    const live = this.#attachSession(freshAgent, scopeKey, channelId, sessionKey, session);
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

  #attachSession(
    agent: AgentProfile,
    scopeKey: string,
    channelId: string | null,
    sessionKey: string,
    session: Session,
  ): LiveSession {
    const agentId = agent.id;
    const runtimeId = agent.runtimeId;
    const unsubscribeRaw = session.rawEvents((record) => {
      this.#jsonl.appendRawEvent(agentId, record);
      if (record.kind === "response" && record.body.kind === "exited") {
        const current = this.#live.get(sessionKey);
        if (current?.session === session) {
          this.#releaseLive(current);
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
      if (mapped === "idle" && (this.#activeTurnsByAgent.get(agentId) ?? 0) > 0) {
        return;
      }
      this.#updateStatus(agentId, mapped, null);
    });

    const live: LiveSession = {
      key: sessionKey,
      agentId,
      scopeKey,
      channelId,
      session,
      runtimeId,
      modelId: agent.modelId,
      effort: agent.effort,
      serviceTier: agent.serviceTier,
      sessionIsolation: agent.sessionIsolation,
      cwd: agent.cwd,
      observer,
      unsubscribeEvents,
      unsubscribeRaw,
    };
    liveRef = live;
    this.#live.set(sessionKey, live);
    return live;
  }

  async #disposeLive(live: LiveSession): Promise<void> {
    this.#releaseLive(live);
    try {
      await live.session.dispose();
    } catch {
      // Ignore dispose error on exited child
    }
  }

  #releaseLive(live: LiveSession): void {
    if (this.#live.get(live.key) === live) {
      this.#live.delete(live.key);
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
