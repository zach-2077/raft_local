import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_AGENT_CWD_TEMPLATE } from "@shared/models";

export interface DataPaths {
  rootDir: string;
  dbPath: string;
  sessionsDir: string;
  artifactsDir: string;
  attachmentsDir: string;
  preferencesPath: string;
  agentWorkspacesDir: string;
}

export function expandTildePath(rawPath: string, home = homedir()): string {
  if (rawPath === "~") return home;
  if (rawPath.startsWith("~/")) return join(home, rawPath.slice(2));
  return rawPath;
}

export function resolveAgentCwd(
  rawCwd: string | undefined | null,
  agentId: string,
  agentWorkspacesDir?: string,
): { cwd: string; ensureExists: boolean } {
  const home = homedir();
  const defaultRoot = agentWorkspacesDir ?? join(home, ".raft_local", "agent");
  const trimmed = (rawCwd ?? "").trim();

  if (!trimmed || trimmed === DEFAULT_AGENT_CWD_TEMPLATE) {
    return {
      cwd: join(defaultRoot, agentId),
      ensureExists: true,
    };
  }

  const withId = trimmed.replaceAll("{agent_id}", agentId);
  const expanded = expandTildePath(withId, home);
  const raftLocalHome = join(home, ".raft_local");
  const ensureExists =
    expanded.startsWith(`${defaultRoot}/`) ||
    expanded === defaultRoot ||
    expanded.startsWith(`${raftLocalHome}/`) ||
    expanded === raftLocalHome;

  return {
    cwd: expanded,
    ensureExists,
  };
}

export function resolveDataPaths(overrideDir?: string): DataPaths {
  const envDir = process.env["RAFTLOCAL_USER_DATA"];
  const isCustomRoot = Boolean(overrideDir || (envDir && envDir.trim() !== ""));
  const rootDir = overrideDir
    ? resolve(overrideDir)
    : envDir && envDir.trim() !== ""
      ? resolve(envDir)
      : process.platform === "darwin"
        ? join(homedir(), "Library", "Application Support", "RaftLocal")
        : join(homedir(), ".raft-local");

  const sessionsDir = join(rootDir, "sessions");
  const artifactsDir = join(rootDir, "artifacts");
  const attachmentsDir = join(rootDir, "attachments");
  const preferencesPath = join(rootDir, "preferences.json");
  const agentWorkspacesDir = isCustomRoot
    ? join(rootDir, "agent")
    : join(homedir(), ".raft_local", "agent");

  mkdirSync(rootDir, { recursive: true });
  mkdirSync(sessionsDir, { recursive: true });
  mkdirSync(artifactsDir, { recursive: true });
  mkdirSync(attachmentsDir, { recursive: true });
  mkdirSync(agentWorkspacesDir, { recursive: true });

  return {
    rootDir,
    dbPath: join(rootDir, "workspace.sqlite"),
    sessionsDir,
    artifactsDir,
    attachmentsDir,
    preferencesPath,
    agentWorkspacesDir,
  };
}
