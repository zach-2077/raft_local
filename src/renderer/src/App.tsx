import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import {
  AppShellMainSlot,
  AppShellRailSlot,
  AppShellRoot,
  AppShellSidebarSlot,
  Button,
  ResizableGroup,
  ResizableHandle,
  ResizablePanel,
  Spinner,
  TextMono,
  TextSans,
  useTheme,
} from "@botiverse/raft-ui";
import { PortholeProvider } from "@botiverse/porthole/react";
import type { UiLanguage } from "@shared/models";
import { ChannelView } from "./components/ChannelView";
import {
  ActivityDestination,
  AgentsDestination,
  ArtifactsDestination,
  SettingsDestination,
  TasksDestination,
} from "./components/Destinations";
import {
  ChannelMembersDialog,
  CreateAgentDialog,
  CreateArtifactDialog,
  CreateChannelDialog,
  CreateTaskDialog,
  DeleteAgentDialog,
  DeleteArtifactDialog,
  DeleteChannelDialog,
  EditAgentDialog,
  EditChannelDialog,
  SearchDialog,
} from "./components/Overlays";
import {
  ChatSidebar,
  WorkspaceRail,
  WorkspaceTopBar,
} from "./components/RailAndSidebar";
import { RightSideColumn } from "./components/SideColumns";
import { translate, useI18n } from "./i18n";
import { useWorkspaceStore } from "./store/workspace";

class PanelErrorBoundary extends Component<
  { lang: UiLanguage; onReset: () => void; children: ReactNode },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Side panel render error:", error, info);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-start justify-center gap-3 border-l border-line-seam bg-layer-canvas p-6">
          <TextSans size="small" variant="danger">
            {translate(this.props.lang, "面板渲染出错", "Panel failed to render")}
          </TextSans>
          <TextMono size="meta" variant="note" className="break-all">
            {this.state.error.message}
          </TextMono>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
          >
            {translate(this.props.lang, "关闭侧栏", "Close panel")}
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function resolveFontStacks(fontFamily: string): { sans: string; mono: string } {
  switch (fontFamily) {
    case "modern":
      return {
        sans: '"Inter", "Helvetica Neue", Arial, "PingFang SC", -apple-system, sans-serif',
        mono: '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace',
      };
    case "serif":
      return {
        sans: '"New York", "Iowan Old Style", Georgia, "Songti SC", "STSong", ui-serif, serif',
        mono: 'ui-monospace, "SF Mono", Menlo, monospace',
      };
    case "mono":
      return {
        sans: '"JetBrains Mono", "SF Mono", Menlo, "PingFang SC", ui-monospace, monospace',
        mono: '"JetBrains Mono", "SF Mono", Menlo, Monaco, ui-monospace, monospace',
      };
    case "system":
    case "":
      return {
        sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif',
        mono: 'ui-monospace, "SF Mono", Menlo, Monaco, monospace',
      };
    default: {
      const safe = fontFamily.replace(/["\\]/g, "").trim();
      return {
        sans: `"${safe}", -apple-system, "PingFang SC", system-ui, sans-serif`,
        mono: `"${safe}", ui-monospace, "SF Mono", Menlo, monospace`,
      };
    }
  }
}

function applyTypographyTokens(fontFamily: string, rawSize: number): void {
  const root = document.documentElement;
  const { sans, mono } = resolveFontStacks(fontFamily);
  const base = Math.min(20, Math.max(12, Math.round(rawSize || 14)));
  const bodyLh = Math.round(base * 1.57);
  const head = base + 2;
  const headLh = Math.round(head * 1.5);
  const title = base + 8;
  const titleLh = Math.round(title * 1.3);
  const note = Math.max(10, base - 2);
  const noteLh = Math.round(note * 1.5);
  const code = Math.max(11, base - 1);
  const codeLh = Math.round(code * 1.54);

  root.style.setProperty("--sans-font", sans);
  root.style.setProperty("--heading-font", sans);
  root.style.setProperty("--mono-font", mono);
  root.style.setProperty("--text-body", `${String(base)}px`);
  root.style.setProperty("--text-body--line-height", `${String(bodyLh)}px`);
  root.style.setProperty("--text-subhead", `${String(base)}px`);
  root.style.setProperty("--text-subhead--line-height", `${String(bodyLh)}px`);
  root.style.setProperty("--text-callout", `${String(base)}px`);
  root.style.setProperty("--text-callout--line-height", `${String(bodyLh)}px`);
  root.style.setProperty("--text-control", `${String(base)}px`);
  root.style.setProperty("--text-control--line-height", `${String(bodyLh)}px`);
  root.style.setProperty("--text-headline", `${String(head)}px`);
  root.style.setProperty("--text-headline--line-height", `${String(headLh)}px`);
  root.style.setProperty("--text-title", `${String(title)}px`);
  root.style.setProperty("--text-title--line-height", `${String(titleLh)}px`);
  root.style.setProperty("--text-footnote", `${String(note)}px`);
  root.style.setProperty("--text-footnote--line-height", `${String(noteLh)}px`);
  root.style.setProperty("--text-caption", `${String(note)}px`);
  root.style.setProperty("--text-caption--line-height", `${String(noteLh)}px`);
  root.style.setProperty("--text-mono-meta", `${String(note)}px`);
  root.style.setProperty("--text-mono-meta--line-height", `${String(noteLh)}px`);
  root.style.setProperty("--text-mono-code", `${String(code)}px`);
  root.style.setProperty("--text-mono-code--line-height", `${String(codeLh)}px`);
  root.style.setProperty("--field-font-size", `${String(base)}px`);
  root.style.setProperty("--card-title-font-size", `${String(base)}px`);
}

export function App() {
  const ready = useWorkspaceStore((s) => s.ready);
  const destination = useWorkspaceStore((s) => s.destination);
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  const rightColumnExpanded = useWorkspaceStore((s) => s.rightColumnExpanded);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const init = useWorkspaceStore((s) => s.init);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const fontFamily = useWorkspaceStore((s) => s.preferences.fontFamily);
  const fontSize = useWorkspaceStore((s) => s.preferences.fontSize);
  const { resolvedMode } = useTheme();
  const { lang } = useI18n();

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  }, [lang]);

  useEffect(() => {
    applyTypographyTokens(fontFamily, fontSize);
  }, [fontFamily, fontSize]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init().then((fn) => {
      cleanup = fn;
    });
    return () => {
      cleanup?.();
    };
  }, [init]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.metaKey || e.ctrlKey) {
        if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          void window.raftLocal.setPreferences({
            fontSize: Math.min(20, (fontSize || 14) + 1),
          });
        } else if (e.key === "-") {
          e.preventDefault();
          void window.raftLocal.setPreferences({
            fontSize: Math.max(12, (fontSize || 14) - 1),
          });
        } else if (e.key === "0") {
          e.preventDefault();
          void window.raftLocal.setPreferences({ fontSize: 14 });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setSearchOpen, fontSize]);

  if (!ready) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-layer-canvas">
        <Spinner />
      </div>
    );
  }

  const showSidebar = destination === "chat";
  const showChatRightColumn = destination === "chat" && rightColumn !== null;
  const showAgentsRightColumn =
    destination === "agents" && rightColumn?.kind === "agent_profile";

  const renderSidePanel = () => (
    <PanelErrorBoundary lang={lang} onReset={() => setRightColumn(null)}>
      <RightSideColumn />
    </PanelErrorBoundary>
  );

  const renderMainContent = () => {
    switch (destination) {
      case "chat":
        if (showChatRightColumn && rightColumnExpanded) {
          return renderSidePanel();
        }
        return showChatRightColumn ? (
          <ResizableGroup orientation="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize="60%" minSize="32%">
              <ChannelView />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize="40%" minSize="26%">
              {renderSidePanel()}
            </ResizablePanel>
          </ResizableGroup>
        ) : (
          <ChannelView />
        );
      case "activity":
        return <ActivityDestination />;
      case "tasks":
        return <TasksDestination />;
      case "artifacts":
        return <ArtifactsDestination />;
      case "agents":
        if (showAgentsRightColumn && rightColumnExpanded) {
          return renderSidePanel();
        }
        return showAgentsRightColumn ? (
          <ResizableGroup orientation="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize="58%" minSize="36%">
              <AgentsDestination />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize="42%" minSize="26%">
              {renderSidePanel()}
            </ResizablePanel>
          </ResizableGroup>
        ) : (
          <AgentsDestination />
        );
      case "settings":
        return <SettingsDestination />;
    }
  };

  return (
    <PortholeProvider scheme={resolvedMode}>
      <AppShellRoot className="h-screen w-screen flex-col">
        <WorkspaceTopBar />

        <div className="flex min-h-0 flex-1">
          <AppShellRailSlot>
            <WorkspaceRail />
          </AppShellRailSlot>

          {showSidebar ? (
            <AppShellSidebarSlot>
              <ChatSidebar />
            </AppShellSidebarSlot>
          ) : null}

          <AppShellMainSlot className="min-w-0 flex-1">
            {renderMainContent()}
          </AppShellMainSlot>
        </div>
      </AppShellRoot>

      <CreateAgentDialog />
      <EditAgentDialog />
      <DeleteAgentDialog />
      <CreateChannelDialog />
      <EditChannelDialog />
      <DeleteChannelDialog />
      <ChannelMembersDialog />
      <CreateTaskDialog />
      <CreateArtifactDialog />
      <DeleteArtifactDialog />
      <SearchDialog />
    </PortholeProvider>
  );
}
