import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ManagedProcInfo } from "@shared/models";

interface LiveProc {
  info: ManagedProcInfo;
  child: ChildProcess;
  logBuffer: string;
}

const MAX_LOG_CHARS = 8_192;
const MAX_PROCS_PER_AGENT = 8;

export class ProcManager {
  readonly #procs = new Map<string, LiveProc>();
  readonly #onChange: (procs: ManagedProcInfo[]) => void;

  constructor(onChange: (procs: ManagedProcInfo[]) => void) {
    this.#onChange = onChange;
  }

  list(agentId?: string): ManagedProcInfo[] {
    const all = [...this.#procs.values()].map((p) => ({
      ...p.info,
      recentLog: p.logBuffer,
    }));
    return agentId ? all.filter((p) => p.agentId === agentId) : all;
  }

  start(params: {
    agentId: string;
    name: string;
    command: string;
    cwd: string;
    env?: NodeJS.ProcessEnv;
  }): ManagedProcInfo {
    const runningForAgent = [...this.#procs.values()].filter(
      (p) => p.info.agentId === params.agentId && p.info.status === "running",
    );
    if (runningForAgent.length >= MAX_PROCS_PER_AGENT) {
      throw new Error(`Agent already has ${String(MAX_PROCS_PER_AGENT)} running background jobs`);
    }

    // Stop any previous job with same (agentId, name)
    for (const existing of runningForAgent) {
      if (existing.info.name === params.name) {
        this.stop(existing.info.id);
      }
    }

    const id = `proc_${randomUUID().slice(0, 10)}`;
    const shell = process.env["SHELL"] || "/bin/zsh";
    const child = spawn(shell, ["-lc", params.command], {
      cwd: params.cwd,
      env: { ...process.env, ...params.env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });

    const live: LiveProc = {
      info: {
        id,
        agentId: params.agentId,
        name: params.name,
        command: params.command,
        cwd: params.cwd,
        pid: child.pid ?? null,
        status: "running",
        exitCode: null,
        startedAt: Date.now(),
        endedAt: null,
        recentLog: "",
      },
      child,
      logBuffer: "",
    };

    const appendLog = (chunk: Buffer | string) => {
      live.logBuffer = (live.logBuffer + String(chunk)).slice(-MAX_LOG_CHARS);
      live.info.recentLog = live.logBuffer;
    };

    child.stdout?.on("data", appendLog);
    child.stderr?.on("data", appendLog);

    child.on("exit", (code) => {
      if (live.info.status === "running") {
        live.info.status = "exited";
      }
      live.info.exitCode = code;
      live.info.endedAt = Date.now();
      this.#notify();
    });

    this.#procs.set(id, live);
    this.#notify();
    return { ...live.info };
  }

  stop(idOrName: string, agentId?: string): boolean {
    const target = [...this.#procs.values()].find(
      (p) =>
        p.info.id === idOrName ||
        (agentId !== undefined &&
          p.info.agentId === agentId &&
          p.info.name === idOrName &&
          p.info.status === "running"),
    );
    if (!target) return false;
    if (target.info.status !== "running") return true;

    target.info.status = "stopped";
    target.info.endedAt = Date.now();
    const pid = target.child.pid;
    try {
      if (pid && process.platform !== "win32") {
        process.kill(-pid, "SIGTERM");
      } else {
        target.child.kill("SIGTERM");
      }
    } catch {
      try {
        target.child.kill("SIGKILL");
      } catch {
        // Already exited
      }
    }
    this.#notify();
    return true;
  }

  stopAllForAgent(agentId: string): void {
    for (const p of this.#procs.values()) {
      if (p.info.agentId === agentId && p.info.status === "running") {
        this.stop(p.info.id);
      }
    }
  }

  disposeAll(): void {
    for (const p of this.#procs.values()) {
      if (p.info.status === "running") {
        this.stop(p.info.id);
      }
    }
  }

  #notify(): void {
    this.#onChange(this.list());
  }
}
