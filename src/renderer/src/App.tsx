import { useEffect } from "react";
import {
  AppShellMainSlot,
  AppShellRailSlot,
  AppShellRoot,
  AppShellSidebarSlot,
  ResizableGroup,
  ResizableHandle,
  ResizablePanel,
  Spinner,
  useTheme,
} from "@botiverse/raft-ui";
import { PortholeProvider } from "@botiverse/porthole/react";
import { ChannelView } from "./components/ChannelView";
import {
  ActivityDestination,
  AgentsDestination,
  ArtifactsDestination,
  SettingsDestination,
  TasksDestination,
} from "./components/Destinations";
import {
  CreateAgentDialog,
  CreateChannelDialog,
  CreateTaskDialog,
  DeleteAgentDialog,
  EditAgentDialog,
  SearchDialog,
} from "./components/Overlays";
import {
  ChatSidebar,
  WorkspaceRail,
  WorkspaceTopBar,
} from "./components/RailAndSidebar";
import { RightSideColumn } from "./components/SideColumns";
import { useWorkspaceStore } from "./store/workspace";

export function App() {
  const ready = useWorkspaceStore((s) => s.ready);
  const destination = useWorkspaceStore((s) => s.destination);
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  const init = useWorkspaceStore((s) => s.init);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const { resolvedMode } = useTheme();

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

  const renderMainContent = () => {
    switch (destination) {
      case "chat":
        return showChatRightColumn ? (
          <ResizableGroup orientation="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize={60} minSize={35}>
              <ChannelView />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize={40} minSize={26}>
              <RightSideColumn />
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
        return showAgentsRightColumn ? (
          <ResizableGroup orientation="horizontal" className="h-full w-full">
            <ResizablePanel defaultSize={62} minSize={40}>
              <AgentsDestination />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize={38} minSize={26}>
              <RightSideColumn />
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
      <CreateTaskDialog />
      <SearchDialog />
    </PortholeProvider>
  );
}
