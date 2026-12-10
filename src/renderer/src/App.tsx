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

export function App() {
  const ready = useWorkspaceStore((s) => s.ready);
  const destination = useWorkspaceStore((s) => s.destination);
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  const rightColumnExpanded = useWorkspaceStore((s) => s.rightColumnExpanded);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const init = useWorkspaceStore((s) => s.init);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const { resolvedMode } = useTheme();
  const { lang } = useI18n();

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  }, [lang]);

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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setSearchOpen]);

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
      <SearchDialog />
    </PortholeProvider>
  );
}
