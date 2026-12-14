import { join } from "node:path";
import { app, BrowserWindow, shell } from "electron";
import type { WorkspaceStore } from "./db/store";

export function createMainWindow(store?: WorkspaceStore): BrowserWindow {
  const isSmoke = process.env["RAFTLOCAL_SMOKE_EXIT"] === "1";
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 920,
    minHeight: 600,
    show: !isSmoke,
    title: "RaftLocal",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 14, y: 15 },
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

  const syncFullScreenAttr = () => {
    if (win.isDestroyed()) return;
    const fs = win.isFullScreen();
    void win.webContents
      .executeJavaScript(
        `document.documentElement.toggleAttribute("data-macos-fullscreen", ${String(fs)});`,
      )
      .catch(() => {});
  };
  win.on("enter-full-screen", syncFullScreenAttr);
  win.on("leave-full-screen", syncFullScreenAttr);
  win.webContents.on("did-finish-load", syncFullScreenAttr);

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
              let uninvitedMentionBlocked = false;
              let i18nSwitchOk = false;
              let isolationSwitchOk = false;
              let pixelAvatarRendered = false;
              let headerAligned = false;
              let headerCenterDelta = 99;
              let agentsAfterDelete = -1;
              let mediaProtocolOk = false;
              let threadPanelWidth = 0;
              let threadSingleScroller = false;
              let taskThreadUnifiedOk = false;
              let createTaskChannelSelectOk = false;
              let kanbanBoardVisibleOk = false;
              let markdownGfmOk = false;
              let composerToolbarFits = false;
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
                await sleep(80);

                // Test @mention autocomplete in #general (where @testbot IS a member)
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

                // Send a message without @mention (so no live CLI turn spawns) and test Reply in Thread + GFM Markdown rendering!
                await window.raftLocal.sendMessage({
                  channelId: "ch_general",
                  bodyMd: [
                    "Checking thread panel and profile panel @me",
                    "- **[Rembg](https://github.com/danielgatis/rembg)** *italic note*",
                    "",
                    "| Col A | Col B |",
                    "|---|---|",
                    "| **1** | " + String.fromCharCode(96) + "2" + String.fromCharCode(96) + " |",
                  ].join("\\n"),
                });
                await sleep(120);
                markdownGfmOk = Boolean(
                  document.querySelector('[data-slot="markdown-table"]') &&
                    document.querySelector('strong a[data-slot="markdown-link"]') &&
                    document.querySelector("em"),
                );

                const msgHdr = document.querySelector('[data-slot="message-item-header"]');
                if (msgHdr) {
                  const senderBtn = msgHdr.querySelector(
                    '[data-slot="message-item-sender-button"]',
                  );
                  const badgeEl = msgHdr.querySelector('[data-slot="badge"]');
                  if (senderBtn && badgeEl) {
                    const sr = senderBtn.getBoundingClientRect();
                    const br = badgeEl.getBoundingClientRect();
                    headerCenterDelta =
                      Math.round(
                        Math.abs(sr.top + sr.height / 2 - (br.top + br.height / 2)) * 10,
                      ) / 10;
                    headerAligned = headerCenterDelta <= 1.5;
                  }
                }

                const replyBtn = document.querySelector('[data-testid="reply-in-thread"]');
                if (replyBtn) {
                  replyBtn.click();
                  await sleep(120);
                  const tp = document.querySelector('[data-slot="thread-panel-root"]');
                  threadPanelWidth = tp ? Math.round(tp.getBoundingClientRect().width) : 0;
                  const threadViewports = tp
                    ? tp.querySelectorAll('[data-slot="message-list-viewport"]').length
                    : 0;
                  const nestedPanelViewports = tp
                    ? tp.querySelectorAll('[data-slot="panel-scroll-viewport"]').length
                    : 0;
                  threadSingleScroller = threadViewports === 1 && nestedPanelViewports === 0;
                }

                // Verify standalone task auto-posts a channel root message and opens in unified Thread panel
                const smokeTask = await window.raftLocal.createTask({
                  channelId: "ch_general",
                  title: "Smoke Task Thread",
                  description: "Verify unified task thread panel",
                });
                await sleep(120);
                const taskBadge = document.querySelector('[data-testid="message-task-badge"]');
                if (taskBadge) {
                  taskBadge.click();
                  await sleep(120);
                  const tpTask = document.querySelector('[data-slot="thread-panel-root"]');
                  const inReviewBtn = tpTask?.querySelector('[data-testid="task-status-in_review"]');
                  const inProgBtn = tpTask?.querySelector('[data-testid="task-status-in_progress"]');
                  if (inReviewBtn && inProgBtn) {
                    inReviewBtn.click();
                    await sleep(80);
                    const afterReview = (await window.raftLocal.listTasks("ch_general")).find(
                      (t) => t.id === smokeTask.id,
                    );
                    inProgBtn.click();
                    await sleep(80);
                    const afterBackward = (await window.raftLocal.listTasks("ch_general")).find(
                      (t) => t.id === smokeTask.id,
                    );
                    const tpViewports = tpTask.querySelectorAll('[data-slot="message-list-viewport"]').length;
                    const tpNested = tpTask.querySelectorAll('[data-slot="panel-scroll-viewport"]').length;
                    taskThreadUnifiedOk =
                      Boolean(smokeTask.sourceMessageId) &&
                      afterReview?.status === "in_review" &&
                      afterBackward?.status === "in_progress" &&
                      tpViewports === 1 &&
                      tpNested === 0;
                  }
                }
                await window.raftLocal.deleteTask(smokeTask.id);

                // Verify CreateTaskDialog allows selecting a non-active channel (#fresh-room while active is #general)
                const tasksRail = document.querySelector('[data-testid="rail-tasks"]');
                if (tasksRail) {
                  tasksRail.click();
                  await sleep(100);
                  const openTaskDialogBtn = Array.from(document.querySelectorAll("button")).find(
                    (b) =>
                      b.textContent?.includes("新建") ||
                      b.textContent?.includes("Create first task") ||
                      b.textContent?.includes("New task"),
                  );
                  openTaskDialogBtn?.click();
                  await sleep(120);
                  const taskForm = document.querySelector("#create-task-form");
                  const freshChannelPill = taskForm?.querySelector(
                    '[data-testid="create-task-channel-fresh-room"]',
                  );
                  if (taskForm && freshChannelPill) {
                    freshChannelPill.click();
                    await sleep(100);
                    const pillPressed = freshChannelPill.getAttribute("aria-pressed") === "true";
                    const titleInput = taskForm.querySelector("input");
                    const inputSetter = Object.getOwnPropertyDescriptor(
                      HTMLInputElement.prototype,
                      "value",
                    )?.set;
                    if (titleInput && inputSetter) {
                      inputSetter.call(titleInput, "Cross Channel Smoke Task");
                      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
                      await sleep(80);
                      taskForm.requestSubmit();
                      await sleep(140);
                      const pickedTask = (await window.raftLocal.listTasks(room.id)).find(
                        (t) => t.title === "Cross Channel Smoke Task",
                      );
                      createTaskChannelSelectOk =
                        pillPressed && Boolean(pickedTask && pickedTask.channelId === room.id);
                      if (pickedTask) {
                        tasksRail.click();
                        await sleep(120);
                        const boardCols = document.querySelectorAll('[data-slot="task-board-column"]');
                        const todoCol = document.querySelector('[data-testid="task-board-column-todo"]');
                        const cardEl = todoCol?.querySelector(
                          '[data-testid="board-task-card-' + pickedTask.id + '"]',
                        );
                        const cardRect = cardEl ? cardEl.getBoundingClientRect() : null;
                        await window.raftLocal.updateTask({
                          taskId: pickedTask.id,
                          status: "closed",
                        });
                        await sleep(100);
                        const closedCol = document.querySelector('[data-testid="task-board-column-closed"]');
                        const closedCardEl = closedCol?.querySelector(
                          '[data-testid="board-task-card-' + pickedTask.id + '"]',
                        );
                        const closedRect = closedCardEl ? closedCardEl.getBoundingClientRect() : null;
                        // Also test All / Mine / Unassigned / @testbot assignee filtering on the Kanban board (without waking a live CLI turn)
                        const filterMeBtn = document.querySelector('[data-testid="task-filter-me"]');
                        filterMeBtn?.click();
                        await sleep(80);
                        const cardsUnderMineWhenUnassigned =
                          document.querySelectorAll('[data-slot="task-card"]').length;

                        const filterUnassignedBtn = document.querySelector(
                          '[data-testid="task-filter-unassigned"]',
                        );
                        filterUnassignedBtn?.click();
                        await sleep(80);
                        const visibleUnderUnassigned = Boolean(
                          document.querySelector('[data-testid="board-task-card-' + pickedTask.id + '"]'),
                        );

                        const filterBotBtn = document.querySelector(
                          '[data-testid="task-filter-agent-testbot"]',
                        );
                        filterBotBtn?.click();
                        await sleep(80);
                        const cardsUnderBot =
                          document.querySelectorAll('[data-slot="task-card"]').length;

                        await window.raftLocal.updateTask({
                          taskId: pickedTask.id,
                          assigneeIds: ["me"],
                        });
                        await sleep(80);
                        filterMeBtn?.click();
                        await sleep(80);
                        const visibleUnderMineAfterAssign = Boolean(
                          document.querySelector('[data-testid="board-task-card-' + pickedTask.id + '"]'),
                        );

                        const filterAllBtn = document.querySelector('[data-testid="task-filter-all"]');
                        filterAllBtn?.click();
                        await sleep(80);

                        kanbanBoardVisibleOk = Boolean(
                          boardCols.length === 6 &&
                            cardRect &&
                            cardRect.width >= 180 &&
                            cardRect.height >= 44 &&
                            closedRect &&
                            closedRect.height >= 44 &&
                            cardsUnderMineWhenUnassigned === 0 &&
                            visibleUnderUnassigned &&
                            Boolean(filterBotBtn) &&
                            cardsUnderBot === 0 &&
                            visibleUnderMineAfterAssign,
                        );
                        await window.raftLocal.deleteTask(pickedTask.id);
                      }
                    }
                  }
                  const chatRail = document.querySelector('[data-testid="rail-chat"]');
                  chatRail?.click();
                  await sleep(80);
                }

                // Switch to #fresh-room (where @testbot is NOT a member) and confirm @te does NOT suggest @testbot
                const roomSidebarItems = Array.from(
                  document.querySelectorAll('[data-slot="sidebar-item"]'),
                );
                const freshBtn = roomSidebarItems.find((el) =>
                  el.textContent?.includes("fresh-room"),
                );
                if (freshBtn) {
                  freshBtn.click();
                  await sleep(120);
                  const freshInput = document.querySelector('[data-slot="composer-input"]');
                  if (freshInput) {
                    freshInput.focus();
                    setter?.call(freshInput, "hi @te");
                    freshInput.setSelectionRange(6, 6);
                    freshInput.dispatchEvent(new Event("input", { bubbles: true }));
                    await sleep(80);
                    const freshPopup = document.querySelector(
                      '[data-slot="composer-suggestion-list"]',
                    );
                    uninvitedMentionBlocked = !freshPopup;
                  }
                }

                // Switch to DM with @testbot and click Agent Profile button in header
                const dm = await window.raftLocal.openDm(ag.id);
                const sidebarItems = Array.from(document.querySelectorAll('[data-slot="sidebar-item"]'));
                const dmBtn = sidebarItems.find((el) => el.textContent?.includes("@testbot"));
                if (dmBtn) {
                  dmBtn.click();
                  await sleep(120);
                  const profToggle = document.querySelector('[data-testid="toggle-agent-profile"]');
                  if (profToggle) {
                    profToggle.click();
                    await sleep(120);
                    const zhText = document.body?.innerText ?? "";
                    const zhOk =
                      zhText.includes("最近活动") &&
                      zhText.includes("运行时配置") &&
                      zhText.includes("按频道独立隔离");
                    const avatarImg = document.querySelector(
                      '[data-slot="avatar-image"]',
                    );
                    pixelAvatarRendered = Boolean(
                      avatarImg &&
                        avatarImg.getAttribute("src")?.startsWith("data:image/svg+xml"),
                    );

                    // Switch UI language to English and verify immediate English rendering + narrow composer toolbar bounds
                    await window.raftLocal.setPreferences({ language: "en" });
                    await sleep(100);
                    const enText = document.body?.innerText ?? "";
                    const enOk =
                      document.documentElement.lang === "en" &&
                      enText.includes("Recent activity") &&
                      enText.includes("Runtime config");
                    const narrowComp = document.querySelector('[data-slot="composer"]');
                    const narrowActions = document.querySelector('[data-slot="composer-actions"]');
                    if (narrowComp && narrowActions) {
                      const cRect = narrowComp.getBoundingClientRect();
                      const aRect = narrowActions.getBoundingClientRect();
                      composerToolbarFits =
                        aRect.right <= cRect.right + 1 && aRect.left >= cRect.left - 1;
                    }

                    // Switch back to Chinese
                    await window.raftLocal.setPreferences({ language: "zh" });
                    await sleep(80);
                    i18nSwitchOk =
                      zhOk && enOk && document.documentElement.lang === "zh-CN";

                    // Verify switching agent session isolation in ProfilePanel updates immediately
                    const threadIsoBtn = document.querySelector(
                      '[data-testid="profile-isolation-thread"]',
                    );
                    if (threadIsoBtn) {
                      threadIsoBtn.click();
                      await sleep(100);
                      const snapAfterThread = await window.raftLocal.getSnapshot();
                      const agAfterThread = snapAfterThread.agents.find(
                        (a) => a.id === ag.id,
                      );
                      isolationSwitchOk = agAfterThread?.sessionIsolation === "thread";
                    }

                    if (zhOk) {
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

              // Verify top-bar user avatar button navigates to Settings, applies custom pixel avatar, and updates font & fontSize tokens
              let userAvatarCustomOk = false;
              let fontTypographyOk = false;
              const topAvatarBtn = document.querySelector('[data-testid="topbar-user-avatar"]');
              if (topAvatarBtn) {
                topAvatarBtn.click();
                await sleep(100);
                const pixelOpt = document.querySelector('[data-testid="user-pixel-option"]');
                if (pixelOpt) {
                  pixelOpt.click();
                  await sleep(100);
                  const topImg = topAvatarBtn.querySelector('[data-slot="avatar-image"]');
                  userAvatarCustomOk = Boolean(
                    topImg && topImg.getAttribute("src")?.startsWith("data:image/svg+xml"),
                  );
                }
                await window.raftLocal.setPreferences({ fontFamily: "serif", fontSize: 16 });
                await sleep(80);
                const rootStyle = document.documentElement.style;
                fontTypographyOk =
                  rootStyle.getPropertyValue("--text-body") === "16px" &&
                  rootStyle.getPropertyValue("--sans-font").includes("New York");
              }

              return {
                ok:
                  text.includes("general") &&
                  Boolean(topBar) &&
                  mediaProtocolOk &&
                  newChannelInitialAgents === 0 &&
                  mentionPopupOpened &&
                  mentionAutofilled === "hi @testbot " &&
                  uninvitedMentionBlocked &&
                  i18nSwitchOk &&
                  isolationSwitchOk &&
                  pixelAvatarRendered &&
                  userAvatarCustomOk &&
                  fontTypographyOk &&
                  headerAligned &&
                  threadSingleScroller &&
                  taskThreadUnifiedOk &&
                  createTaskChannelSelectOk &&
                  kanbanBoardVisibleOk &&
                  markdownGfmOk &&
                  composerToolbarFits &&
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
                uninvitedMentionBlocked,
                i18nSwitchOk,
                isolationSwitchOk,
                pixelAvatarRendered,
                userAvatarCustomOk,
                fontTypographyOk,
                headerAligned,
                headerCenterDelta,
                threadSingleScroller,
                taskThreadUnifiedOk,
                createTaskChannelSelectOk,
                kanbanBoardVisibleOk,
                markdownGfmOk,
                composerToolbarFits,
                threadPanelWidth,
                profilePanelWidth,
                agentsAfterDelete,
              };
            })()`,
          )
          .then(async (res: {
            ok: boolean;
            footerWidth: number;
            composerWidth: number;
          }) => {
            let activityRowsNonOverlapping = true;
            if (store) {
              store.appendMessage({
                channelId: "ch_general",
                authorId: "ag_smoke_1",
                bodyMd: "First agent update mentioning @me with multi-line progress notes.",
              });
              store.appendMessage({
                channelId: "ch_general",
                authorId: "ag_smoke_2",
                bodyMd: "Second agent update mentioning @me on merge request !125.",
              });
              activityRowsNonOverlapping = await win.webContents.executeJavaScript(`
                (async () => {
                  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
                  const actRail = document.querySelector('[data-testid="rail-activity"]');
                  if (!actRail) return false;
                  actRail.click();
                  await sleep(140);
                  const rows = Array.from(document.querySelectorAll('[data-slot="inbox-item"]'));
                  if (rows.length < 2) return false;
                  const r0 = rows[0].getBoundingClientRect();
                  const r1 = rows[1].getBoundingClientRect();
                  const vp = document.querySelector('[data-slot="activity-inbox-viewport"]');
                  const nested = vp ? vp.querySelectorAll('[data-slot="panel-scroll-viewport"]').length : 99;
                  return r0.height >= 44 && r1.height >= 44 && r1.top >= r0.bottom - 1 && nested === 0;
                })()
              `);
            }

            if (
              !res.ok ||
              !activityRowsNonOverlapping ||
              errors.length > 0 ||
              res.composerWidth < res.footerWidth - 64
            ) {
              console.error("Smoke check failed:", {
                res,
                activityRowsNonOverlapping,
                errors,
              });
              app.exit(1);
              return;
            }
            console.log("Smoke check passed:", { ...res, activityRowsNonOverlapping });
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
