import { join } from "node:path";
import { app, BrowserWindow, shell } from "electron";

export function createMainWindow(): BrowserWindow {
  const isSmoke = process.env["RAFTLOCAL_SMOKE_EXIT"] === "1";
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 920,
    minHeight: 600,
    show: !isSmoke,
    title: "RaftLocal",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 16, y: 15 },
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  const devUrl = process.env["ELECTRON_RENDERER_URL"];
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  }

  if (isSmoke) {
    const errors: string[] = [];
    win.webContents.on("console-message", (ev) => {
      if (ev.level === "error") errors.push(ev.message);
    });
    win.webContents.on("render-process-gone", (_ev, details) => {
      errors.push(`render-process-gone: ${details.reason}`);
    });
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void win.webContents
          .executeJavaScript(
            `(async () => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              for (let i = 0; i < 30; i++) {
                if ((document.body?.innerText ?? "").includes("general")) break;
                await sleep(100);
              }

              const text = document.body?.innerText ?? "";
              const topBar = document.querySelector('[data-slot="web-top-bar-root"]');
              const sidebarHdr = document.querySelector('[data-slot="sidebar-header"]');
              const panelHdr = document.querySelector('[data-slot="panel-header"]');
              const footer = document.querySelector('[data-slot="conversation-panel-footer"]');
              const composer = document.querySelector('[data-slot="composer"]');
              const input = document.querySelector('[data-slot="composer-input"]');

              const topBarHeight = topBar ? Math.round(topBar.getBoundingClientRect().height) : 0;
              const sidebarHeaderBottom = sidebarHdr ? Math.round(sidebarHdr.getBoundingClientRect().bottom) : 0;
              const panelHeaderBottom = panelHdr ? Math.round(panelHdr.getBoundingClientRect().bottom) : 0;
              const footerWidth = footer ? Math.round(footer.getBoundingClientRect().width) : 0;
              const composerWidth = composer ? Math.round(composer.getBoundingClientRect().width) : 0;
              const inputWidth = input ? Math.round(input.getBoundingClientRect().width) : 0;

              let mentionPopupOpened = false;
              let mentionAutofilled = "";
              let agentsAfterDelete = -1;
              let mediaProtocolOk = false;
              let threadPanelWidth = 0;
              let profilePanelWidth = 0;
              let newChannelInitialAgents = -1;

              if (input) {
                const savedAtt = await window.raftLocal.saveAttachment({
                  fileName: "smoke.png",
                  mimeType: "image/png",
                  bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
                });
                const mediaRes = await fetch(savedAtt.mediaUrl);
                mediaProtocolOk = mediaRes.status === 200;

                const ag = await window.raftLocal.createAgent({
                  handle: "testbot",
                  name: "Test Bot",
                  runtimeId: "pi",
                });
                await sleep(80);

                // Verify new channel does not auto-add agents unless invited
                const room = await window.raftLocal.createChannel({
                  slug: "fresh-room",
                  name: "fresh-room",
                });
                newChannelInitialAgents = room.memberIds.filter((id) => id !== "me").length;

                // Test @mention autocomplete
                input.focus();
                const setter = Object.getOwnPropertyDescriptor(
                  HTMLTextAreaElement.prototype,
                  "value",
                )?.set;
                setter?.call(input, "hi @te");
                input.setSelectionRange(6, 6);
                input.dispatchEvent(new Event("input", { bubbles: true }));
                await sleep(80);

                const popup = document.querySelector('[data-slot="composer-suggestion-list"]');
                mentionPopupOpened = Boolean(popup && popup.textContent?.includes("@testbot"));

                input.dispatchEvent(
                  new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
                );
                await sleep(80);
                mentionAutofilled = input.value;

                // Send a message without @mention (so no live CLI turn spawns) and test Reply in Thread!
                await window.raftLocal.sendMessage({
                  channelId: "ch_general",
                  bodyMd: "Checking thread panel and profile panel @me",
                });
                await sleep(120);

                const replyBtn = document.querySelector('[aria-label="在线程中回复"]');
                if (replyBtn) {
                  replyBtn.click();
                  await sleep(120);
                  const tp = document.querySelector('[data-slot="thread-panel-root"]');
                  threadPanelWidth = tp ? Math.round(tp.getBoundingClientRect().width) : 0;
                }

                // Switch to DM with @testbot and click Agent Profile button in header
                const dm = await window.raftLocal.openDm(ag.id);
                const sidebarItems = Array.from(document.querySelectorAll('[data-slot="sidebar-item"]'));
                const dmBtn = sidebarItems.find((el) => el.textContent?.includes("@testbot"));
                if (dmBtn) {
                  dmBtn.click();
                  await sleep(120);
                  const profToggle = document.querySelector('[aria-label="Agent 详情"]');
                  if (profToggle) {
                    profToggle.click();
                    await sleep(120);
                    const bodyText = document.body?.innerText ?? "";
                    if (bodyText.includes("Recent activity") && bodyText.includes("Runtime config")) {
                      const panels = document.querySelectorAll('[data-slot="resizable-panel"]');
                      const rightPanel = panels[1];
                      profilePanelWidth = rightPanel
                        ? Math.round(rightPanel.getBoundingClientRect().width)
                        : 0;
                    }
                  }
                }
                void dm;

                await window.raftLocal.deleteChannel(room.id);
                await window.raftLocal.deleteAgent(ag.id);
                const snap = await window.raftLocal.getSnapshot();
                agentsAfterDelete = snap.agents.length;
              }

              return {
                ok:
                  text.includes("general") &&
                  Boolean(topBar) &&
                  mediaProtocolOk &&
                  newChannelInitialAgents === 0 &&
                  mentionPopupOpened &&
                  mentionAutofilled === "hi @testbot " &&
                  threadPanelWidth > 250 &&
                  profilePanelWidth > 250 &&
                  agentsAfterDelete === 0,
                topBarHeight,
                sidebarHeaderBottom,
                panelHeaderBottom,
                footerWidth,
                composerWidth,
                inputWidth,
                mediaProtocolOk,
                newChannelInitialAgents,
                mentionPopupOpened,
                mentionAutofilled,
                threadPanelWidth,
                profilePanelWidth,
                agentsAfterDelete,
              };
            })()`,
          )
          .then((res: {
            ok: boolean;
            footerWidth: number;
            composerWidth: number;
          }) => {
            if (!res.ok || errors.length > 0 || res.composerWidth < res.footerWidth - 64) {
              console.error("Smoke check failed:", { res, errors });
              app.exit(1);
              return;
            }
            console.log("Smoke check passed:", res);
            app.quit();
          })
          .catch((err) => {
            console.error("Smoke check error:", err);
            app.exit(1);
          });
      }, 200);
    });
  }

  return win;
}
