import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { AgentActivityStep } from "@shared/models";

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

  deleteAgentFiles(agentId: string): void {
    rmSync(this.#stepsPath(agentId), { force: true });
    rmSync(join(this.#dir, `${agentId}.raw.jsonl`), { force: true });
  }

  #stepsPath(agentId: string): string {
    return join(this.#dir, `${agentId}.steps.jsonl`);
  }
}
