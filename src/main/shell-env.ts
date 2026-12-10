import { execFile } from "node:child_process";

const MARKER = "__raftlocal_shell_env__";
const SCRIPT = `printf '%s\\0' ${MARKER}; env -0; printf '%s\\0' ${MARKER}`;
const DEFAULT_TIMEOUT_MS = 5_000;
const IGNORED = new Set(["PWD", "OLDPWD", "SHLVL", "_", "TERM_SESSION_ID"]);

export function parseShellEnvironment(output: string): Record<string, string> {
  const start = output.indexOf(MARKER);
  const end = output.indexOf(MARKER, start + MARKER.length);
  if (start < 0 || end < 0) {
    return {};
  }
  const entries: Record<string, string> = {};
  for (const entry of output.slice(start + MARKER.length, end).split("\0")) {
    const separator = entry.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    entries[entry.slice(0, separator)] = entry.slice(separator + 1);
  }
  return entries;
}

function mergePath(current: string | undefined, fromShell: string | undefined): string | undefined {
  if (!fromShell) {
    return current;
  }
  const seen = new Set<string>();
  const entries = [...fromShell.split(":"), ...(current ?? "").split(":")].filter((entry) => {
    if (entry === "" || seen.has(entry)) {
      return false;
    }
    seen.add(entry);
    return true;
  });
  return entries.join(":");
}

export function mergeShellEnvironment(
  target: NodeJS.ProcessEnv,
  entries: Record<string, string>,
): void {
  const currentPath = target["PATH"];
  for (const [key, value] of Object.entries(entries)) {
    if (
      IGNORED.has(key) ||
      key === "PATH" ||
      key.startsWith("ELECTRON_") ||
      key.startsWith("RAFTLOCAL_")
    ) {
      continue;
    }
    target[key] = value;
  }
  const path = mergePath(currentPath, entries["PATH"]);
  if (path !== undefined) {
    target["PATH"] = path;
  }
}

function runShell(shell: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      shell,
      ["-ilc", SCRIPT],
      { timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
      (_error, stdout) => resolve(stdout ?? ""),
    );
  });
}

export async function inheritShellEnvironment(
  target: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (process.platform === "win32" || target["RAFTLOCAL_SHELL_ENV"] === "0") {
    return;
  }
  const shell = target["SHELL"];
  if (!shell) {
    return;
  }
  try {
    mergeShellEnvironment(target, parseShellEnvironment(await runShell(shell, DEFAULT_TIMEOUT_MS)));
  } catch (error) {
    console.error("Failed to inherit login shell environment:", error);
  }
}
