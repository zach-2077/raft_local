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
    win.webContents.on("console-message", (_ev, level, message) => {
      if (level >= 3) errors.push(message);
    });
    win.webContents.on("render-process-gone", (_ev, details) => {
      errors.push(`render-process-gone: ${details.reason}`);
    });
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void win.webContents
          .executeJavaScript(
            `new Promise((resolve) => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const check = async (n) => {
                const text = document.body?.innerText ?? "";
                if (text.includes("general") || n > 30) {
                  const topBar = document.querySelector('[data-slot="web-top-bar-root"]');
                  const wsBtn = document.querySelector('[data-slot="workspace-button"]');
                  const sidebarHdr = document.querySelector('[data-slot="sidebar-header"]');
                  const panelHdr = document.querySelector('[data-slot="panel-header"]');
                  const footer = document.querySelector('[data-slot="conversation-panel-footer"]');
                  const composer = document.querySelector('[data-slot="composer"]');
                  const input = document.querySelector('[data-slot="composer-input"]');

                  let mentionPopupOpened = false;
                  let mentionAutofilled = "";
                  let agentsAfterDelete = -1;

                  if (input) {
                    const ag = await window.raftLocal.createAgent({
                      handle: "testbot",
                      name: "Test Bot",
                      runtimeId: "pi",
                    });
                    await sleep(80);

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

                    await window.raftLocal.deleteAgent(ag.id);
                    const snap = await window.raftLocal.getSnapshot();
                    agentsAfterDelete = snap.agents.length;
                  }

                  resolve({
                    ok:
                      text.includes("general") &&
                      Boolean(topBar) &&
                      mentionPopupOpened &&
                      mentionAutofilled === "hi @testbot " &&
                      agentsAfterDelete === 0,
                    topBarHeight: topBar ? Math.round(topBar.getBoundingClientRect().height) : 0,
                    wsBtnWidth: wsBtn ? Math.round(wsBtn.getBoundingClientRect().width) : 0,
                    sidebarHeaderBottom: sidebarHdr ? Math.round(sidebarHdr.getBoundingClientRect().bottom) : 0,
                    panelHeaderBottom: panelHdr ? Math.round(panelHdr.getBoundingClientRect().bottom) : 0,
                    footerWidth: footer ? Math.round(footer.getBoundingClientRect().width) : 0,
                    composerWidth: composer ? Math.round(composer.getBoundingClientRect().width) : 0,
                    inputWidth: input ? Math.round(input.getBoundingClientRect().width) : 0,
                    mentionPopupOpened,
                    mentionAutofilled,
                    agentsAfterDelete,
                  });
                } else {
                  setTimeout(() => void check(n + 1), 100);
                }
              };
              void check(0);
            })`,
          )
          .then((res: {
            ok: boolean;
            topBarHeight: number;
            wsBtnWidth: number;
            sidebarHeaderBottom: number;
            panelHeaderBottom: number;
            footerWidth: number;
            composerWidth: number;
            inputWidth: number;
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
