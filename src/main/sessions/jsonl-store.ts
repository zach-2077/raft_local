import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { contextUsageOf, graphOf, usageOf, type RawEvent } from "@botiverse/oar";
import type { AgentActivityStep, AgentInspectInfo } from "@shared/models";

interface LiveClaudeDelta {
  scopedSessionId: string;
  seq: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export class JsonlSessionStore {
  readonly #dir: string;

  constructor(sessionsDir: string) {
    mkdirSync(sessionsDir, { recursive: true });
    this.#dir = sessionsDir;
  }

  appendStep(step: AgentActivityStep): void {
    const path = this.#stepsPath(step.agentId);
    appendFileSync(path, `${JSON.stringify(step)}\n`, "utf8");
  }

  appendRawEvent(agentId: string, payload: unknown): void {
    const path = join(this.#dir, `${agentId}.raw.jsonl`);
    appendFileSync(path, `${JSON.stringify(payload)}\n`, "utf8");
  }

  readSteps(agentId: string, limit = 150): AgentActivityStep[] {
    const path = this.#stepsPath(agentId);
    if (!existsSync(path)) return [];
    const lines = readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "");
    const tail = lines.slice(-limit);
    const out: AgentActivityStep[] = [];
    for (const line of tail) {
      try {
        out.push(JSON.parse(line) as AgentActivityStep);
      } catch {
        // Ignore malformed tail line after hard crash
      }
    }
    return out;
  }

  readRawRecords(agentId: string, limit = 800): unknown[] {
    const path = join(this.#dir, `${agentId}.raw.jsonl`);
    if (!existsSync(path)) return [];
    const lines = readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "");
    const tail = lines.slice(-limit);
    const out: unknown[] = [];
    for (const line of tail) {
      try {
        out.push(JSON.parse(line));
      } catch {
        // Ignore malformed tail line
      }
    }
    return out;
  }

  summarizeAgentUsage(agentId: string): AgentInspectInfo["usage"] {
    const empty: AgentInspectInfo["usage"] = {
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      contextTokens: null,
      contextWindow: null,
      contextPercent: null,
      reportedModel: null,
    };
    const path = join(this.#dir, `${agentId}.raw.jsonl`);
    if (!existsSync(path)) return empty;

    const content = readFileSync(path, "utf8");
    const lines = content.split("\n");

    const epochByRawSession = new Map<string, number>();
    const lastSeqByRawSession = new Map<string, number>();
    const orderedScopedSessions: string[] = [];
    const seenScopedSessions = new Set<string>();
    const lastTokenUsageSeqByScoped = new Map<string, number>();
    const relevantRecords: RawEvent[] = [];
    const liveClaudeDeltas: LiveClaudeDelta[] = [];
    let reportedModel: string | null = null;

    const currentScopedId = (rawId: string): string => {
      const ep = epochByRawSession.get(rawId) ?? 0;
      return ep > 0 ? `${rawId}#${String(ep)}` : rawId;
    };

    for (const line of lines) {
      if (
        !line ||
        (!line.includes('"usage"') &&
          !line.includes('"model"') &&
          !line.includes('"session_linked"'))
      ) {
        continue;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const rawSessionId =
        typeof parsed["sessionId"] === "string" ? parsed["sessionId"] : "";
      const seq = typeof parsed["seq"] === "number" ? parsed["seq"] : 0;
      if (!rawSessionId) continue;

      const prevSeq = lastSeqByRawSession.get(rawSessionId);
      if (prevSeq !== undefined && seq < prevSeq) {
        epochByRawSession.set(
          rawSessionId,
          (epochByRawSession.get(rawSessionId) ?? 0) + 1,
        );
      }
      lastSeqByRawSession.set(rawSessionId, seq);

      const scopedSessionId = currentScopedId(rawSessionId);
      if (!seenScopedSessions.has(scopedSessionId)) {
        seenScopedSessions.add(scopedSessionId);
        orderedScopedSessions.push(scopedSessionId);
      }

      if (parsed["kind"] !== "frame") continue;
      const body = parsed["body"] as Record<string, unknown> | undefined;
      if (!body) continue;

      const agentPath = Array.isArray(parsed["agentPath"]) ? parsed["agentPath"] : [];
      const events = Array.isArray(body["events"])
        ? (body["events"] as Array<Record<string, unknown>>)
        : [];

      let keepFrame = false;
      const mappedEvents: Array<Record<string, unknown>> = [];

      for (const ev of events) {
        const kind = ev["kind"];
        if (kind === "model" && typeof ev["model"] === "string" && ev["model"]) {
          keepFrame = true;
          if (agentPath.length === 0 || !reportedModel) {
            reportedModel = ev["model"];
          }
          mappedEvents.push(ev);
        } else if (kind === "usage") {
          keepFrame = true;
          const usageObj = ev["usage"] as Record<string, unknown> | undefined;
          if (
            usageObj &&
            (usageObj["tokens"] !== undefined || usageObj["total"] !== undefined)
          ) {
            lastTokenUsageSeqByScoped.set(scopedSessionId, seq);
          }
          mappedEvents.push(ev);
        } else if (kind === "session_linked") {
          keepFrame = true;
          const parent =
            typeof ev["parent"] === "string" ? currentScopedId(ev["parent"]) : ev["parent"];
          const child =
            typeof ev["child"] === "string" ? currentScopedId(ev["child"]) : ev["child"];
          mappedEvents.push({ ...ev, parent, child });
        }
      }

      if (keepFrame) {
        relevantRecords.push({
          ...parsed,
          sessionId: scopedSessionId,
          body: { ...body, events: mappedEvents },
        } as unknown as RawEvent);
      }

      const native = body["native"] as Record<string, unknown> | undefined;
      if (native && native["type"] === "stream_event") {
        const streamEv = native["event"] as Record<string, unknown> | undefined;
        if (streamEv?.["type"] === "message_start") {
          const msg = streamEv["message"] as Record<string, unknown> | undefined;
          if (!reportedModel && typeof msg?.["model"] === "string" && msg["model"]) {
            reportedModel = msg["model"];
          }
        } else if (streamEv?.["type"] === "message_delta") {
          const u = streamEv["usage"] as Record<string, unknown> | undefined;
          if (u) {
            const cacheRead = Number(u["cache_read_input_tokens"] ?? 0) || 0;
            const cacheWrite = Number(u["cache_creation_input_tokens"] ?? 0) || 0;
            const rawIn = Number(u["input_tokens"] ?? 0) || 0;
            const out = Number(u["output_tokens"] ?? 0) || 0;
            if (rawIn > 0 || out > 0 || cacheRead > 0 || cacheWrite > 0) {
              liveClaudeDeltas.push({
                scopedSessionId,
                seq,
                input: rawIn + cacheRead + cacheWrite,
                output: out,
                cacheRead,
                cacheWrite,
              });
            }
          }
        }
      }
    }

    if (relevantRecords.length === 0 && liveClaudeDeltas.length === 0) {
      return { ...empty, reportedModel };
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let reasoningTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;

    const graph = graphOf(relevantRecords);
    const childSessions = new Set(graph.edges.map((e) => e.child));

    for (const sid of orderedScopedSessions) {
      if (childSessions.has(sid)) continue;
      try {
        const folded = usageOf(relevantRecords, sid, graph).value;
        const tot = folded.withChildren ?? folded.total;
        if (tot) {
          inputTokens += tot.input ?? 0;
          outputTokens += tot.output ?? 0;
          reasoningTokens += tot.reasoning ?? 0;
          cacheReadTokens += tot.cacheRead ?? 0;
          cacheWriteTokens += tot.cacheWrite ?? 0;
        }
      } catch {
        // Ignore single-session fold error
      }
    }

    for (const d of liveClaudeDeltas) {
      const cutoff = lastTokenUsageSeqByScoped.get(d.scopedSessionId) ?? -1;
      if (d.seq > cutoff) {
        inputTokens += d.input;
        outputTokens += d.output;
        cacheReadTokens += d.cacheRead;
        cacheWriteTokens += d.cacheWrite;
      }
    }

    let contextTokens: number | null = null;
    let contextWindow: number | null = null;
    let contextPercent: number | null = null;
    for (let i = orderedScopedSessions.length - 1; i >= 0; i--) {
      const sid = orderedScopedSessions[i]!;
      try {
        const ctx = contextUsageOf(relevantRecords, sid).value;
        if (ctx && (ctx.tokens !== null || ctx.contextWindow !== null)) {
          contextTokens = ctx.tokens ?? null;
          contextWindow = ctx.contextWindow ?? null;
          contextPercent = ctx.percent ?? null;
          break;
        }
      } catch {
        // Ignore context fold error
      }
    }

    return {
      inputTokens,
      outputTokens,
      reasoningTokens,
      cacheReadTokens,
      cacheWriteTokens,
      contextTokens,
      contextWindow,
      contextPercent,
      reportedModel,
    };
  }

  deleteAgentFiles(agentId: string): void {
    rmSync(this.#stepsPath(agentId), { force: true });
    rmSync(join(this.#dir, `${agentId}.raw.jsonl`), { force: true });
  }

  #stepsPath(agentId: string): string {
    return join(this.#dir, `${agentId}.steps.jsonl`);
  }
}
