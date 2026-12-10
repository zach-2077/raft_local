import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { app, BrowserWindow } from "electron";
import { OarAgentHost } from "./agents/host";
import { ProcManager } from "./agents/proc-manager";
import { WakeRouter } from "./agents/wake-router";
import { LoopbackBridge } from "./bridge/server";
import { resolveDataPaths } from "./data-dir";
import { WorkspaceStore } from "./db/store";
import { broadcastPushEvent, registerIpcHandlers } from "./ipc/register";
import { JsonlSessionStore } from "./sessions/jsonl-store";
import { inheritShellEnvironment } from "./shell-env";
import { createMainWindow } from "./window";

function resolveCliPaths(): { cliBinDir: string; cliBinPath: string } {
  const candidates = [
    join(process.resourcesPath, "cli/lraft"),
    join(import.meta.dirname, "../cli/lraft"),
    resolve("out/cli/lraft"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { cliBinDir: dirname(candidate), cliBinPath: candidate };
    }
  }
  const fallback = candidates[0]!;
  return { cliBinDir: dirname(fallback), cliBinPath: fallback };
}

async function bootstrap(): Promise<void> {
  const customUserData = process.env["RAFTLOCAL_USER_DATA"];
  if (customUserData && customUserData.trim() !== "") {
    app.setPath("userData", resolve(customUserData));
  }
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  await inheritShellEnvironment();
  const paths = resolveDataPaths();
  const store = new WorkspaceStore(
    paths.dbPath,
    paths.artifactsDir,
    paths.agentWorkspacesDir,
  );
  const jsonl = new JsonlSessionStore(paths.sessionsDir);

  const procManager = new ProcManager((procs) => {
    broadcastPushEvent({ type: "procs_updated", procs });
  });

  const host = new OarAgentHost({
    store,
    jsonl,
    sessionsDir: paths.sessionsDir,
    callbacks: {
      onAgentUpdated: (agent) => {
        broadcastPushEvent({ type: "agent_updated", agent });
      },
      onAgentStep: (step) => {
        broadcastPushEvent({ type: "agent_step", step });
      },
    },
  });

  let broadcastSnapshotFn: (() => Promise<void>) | null = null;

  const wakeRouter = new WakeRouter({
    store,
    runner: host,
    callbacks: {
      onMessageAdded: (message) => {
        broadcastPushEvent({ type: "message_added", message });
        void broadcastSnapshotFn?.();
      },
      onMessageUpdated: (message) => {
        broadcastPushEvent({ type: "message_updated", message });
        void broadcastSnapshotFn?.();
      },
      onWorkingChanged: (workingByChannel) => {
        broadcastPushEvent({ type: "working_changed", workingByChannel });
      },
    },
  });

  const bridge = new LoopbackBridge({
    store,
    wakeRouter,
    procManager,
    callbacks: {
      onMessageAdded: (message) => {
        broadcastPushEvent({ type: "message_added", message });
        void broadcastSnapshotFn?.();
      },
      onTaskUpdated: (task) => {
        broadcastPushEvent({ type: "task_updated", task });
        void broadcastSnapshotFn?.();
      },
      onArtifactUpdated: (artifact) => {
        broadcastPushEvent({ type: "artifact_updated", artifact });
        void broadcastSnapshotFn?.();
      },
    },
  });

  const { url: bridgeUrl, token: bridgeToken } = await bridge.start();
  const { cliBinDir, cliBinPath } = resolveCliPaths();
  wakeRouter.configureBridge({
    bridgeUrl,
    bridgeToken,
    cliBinDir,
    cliBinPath,
  });

  const { broadcastSnapshot } = registerIpcHandlers({
    dataDir: paths.rootDir,
    store,
    jsonl,
    host,
    wakeRouter,
    procManager,
  });
  broadcastSnapshotFn = broadcastSnapshot;

  await app.whenReady();
  createMainWindow();

  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  let shuttingDown = false;
  app.on("before-quit", (event) => {
    if (shuttingDown) return;
    shuttingDown = true;
    event.preventDefault();
    void (async () => {
      procManager.disposeAll();
      await host.disposeAll();
      await bridge.stop();
      store.close();
      app.exit(0);
    })();
  });
}

void bootstrap();
