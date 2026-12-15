import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { app, BrowserWindow, nativeImage, protocol } from "electron";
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

protocol.registerSchemesAsPrivileged([
  {
    scheme: "raftlocal-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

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
  app.setName("RaftLocal");
  const customUserData = process.env["RAFTLOCAL_USER_DATA"];
  if (customUserData && customUserData.trim() !== "") {
    app.setPath("userData", resolve(customUserData));
  }
  if (process.env["RAFTLOCAL_SMOKE_EXIT"] !== "1") {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }
  }

  await inheritShellEnvironment();
  const paths = resolveDataPaths();
  const store = new WorkspaceStore(
    paths.dbPath,
    paths.artifactsDir,
    paths.agentWorkspacesDir,
    paths.attachmentsDir,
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

  let getLanguageFn: () => "zh" | "en" = () => "zh";
  let getReplyInThreadFn: () => boolean = () => true;
  let broadcastSnapshotFn: (() => Promise<void>) | null = null;
  let notifyFn:
    | ((payload: {
        title: string;
        titleEn?: string;
        body: string;
        bodyEn?: string;
        channelId: string;
        threadRootId?: string | null;
        artifactId?: string | null;
      }) => void)
    | null = null;

  const wakeRouter = new WakeRouter({
    store,
    runner: host,
    getLanguage: () => getLanguageFn(),
    getReplyInThread: () => getReplyInThreadFn(),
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
      onLiveStreamsChanged: (liveStreams) => {
        broadcastPushEvent({ type: "live_streams_updated", liveStreams });
      },
      onAgentNotification: (payload) => {
        notifyFn?.(payload);
      },
    },
  });

  const bridge = new LoopbackBridge({
    store,
    wakeRouter,
    procManager,
    getLanguage: () => getLanguageFn(),
    callbacks: {
      onMessageAdded: (message) => {
        broadcastPushEvent({ type: "message_added", message });
        void broadcastSnapshotFn?.();
      },
      onMessageUpdated: (message) => {
        broadcastPushEvent({ type: "message_updated", message });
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
      onArtifactDeleted: (artifactId) => {
        broadcastPushEvent({ type: "artifact_deleted", artifactId });
        void broadcastSnapshotFn?.();
      },
      onSnapshotChanged: () => {
        void broadcastSnapshotFn?.();
      },
      onAgentNotification: (payload) => {
        notifyFn?.(payload);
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

  const { getPreferences, broadcastSnapshot, notifyBackgroundEvent } = registerIpcHandlers({
    dataDir: paths.rootDir,
    preferencesPath: paths.preferencesPath,
    store,
    jsonl,
    host,
    wakeRouter,
    procManager,
  });
  getLanguageFn = () => getPreferences().language;
  getReplyInThreadFn = () => getPreferences().replyInThread;
  broadcastSnapshotFn = broadcastSnapshot;
  notifyFn = notifyBackgroundEvent;

  await app.whenReady();

  if (process.platform === "darwin" && !app.isPackaged && app.dock) {
    const devIconPath = resolve("build/icon.png");
    if (existsSync(devIconPath)) {
      try {
        const img = nativeImage.createFromPath(devIconPath);
        if (!img.isEmpty()) {
          app.dock.setIcon(img);
        }
      } catch {
        // Ignore dock icon error in headless environments
      }
    }
  }

  protocol.handle("raftlocal-media", (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== "attachment") {
        return new Response("Not Found", { status: 404 });
      }
      const id = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
      const att = store.getAttachment(id);
      if (!att || !existsSync(att.filePath)) {
        return new Response("Not Found", { status: 404 });
      }
      const bytes = new Uint8Array(readFileSync(att.filePath));
      return new Response(bytes, {
        status: 200,
        headers: {
          "content-type": att.mimeType,
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
  });

  createMainWindow(store);

  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(store);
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
