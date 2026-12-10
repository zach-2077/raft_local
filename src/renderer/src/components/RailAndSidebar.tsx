import type { CSSProperties } from "react";
import {
  Activity,
  Bot,
  Hash,
  ListTodo,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import { ArtifactIcon, MessageIcon } from "@botiverse/ricons";
import {
  AppRailFooter,
  AppRailItem,
  AppRailItemAttention,
  AppRailItemIcon,
  AppRailItemLabel,
  AppRailNav,
  AppRailRoot,
  Badge,
  Button,
  ScrollArea,
  SearchTrigger,
  SearchTriggerLabel,
  SearchTriggerShortcut,
  SidebarBody,
  SidebarContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarHeaderTitle,
  SidebarItem,
  SidebarItemAside,
  SidebarItemChannelIcon,
  SidebarItemContent,
  SidebarItemCount,
  SidebarItemIcon,
  SidebarItemIndicator,
  SidebarItemTitle,
  SidebarRoot,
  Status,
  WorkspaceButton,
  WorkspaceButtonName,
} from "@botiverse/raft-ui";
import {
  WebTopBarCenter,
  WebTopBarEnd,
  WebTopBarRoot,
  WebTopBarStart,
} from "@botiverse/raft-ui/wip";
import { ActorAvatar } from "./ActorAvatar";
import { RaftLocalIcon } from "./RaftLocalIcon";
import { useI18n } from "../i18n";
import { useWorkspaceStore, type RailDestination } from "../store/workspace";

const TOP_BAR_STYLE = {
  "--raft-frame-inset-start": "78px",
} as CSSProperties;

export function WorkspaceTopBar() {
  const agents = useWorkspaceStore((s) => s.agents);
  const setDestination = useWorkspaceStore((s) => s.setDestination);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const { t } = useI18n();

  const workingCount = agents.filter((a) => a.status === "working").length;

  return (
    <WebTopBarRoot className="app-drag-region" style={TOP_BAR_STYLE}>
      <WebTopBarStart>
        <WorkspaceButton
          className="app-no-drag"
          onClick={() => setDestination("chat")}
          title={t("RaftLocal 本地工作区", "RaftLocal Workspace")}
        >
          <RaftLocalIcon className="size-5 shrink-0" />
          <WorkspaceButtonName>RaftLocal</WorkspaceButtonName>
        </WorkspaceButton>
      </WebTopBarStart>

      <WebTopBarCenter className="app-no-drag">
        <SearchTrigger onClick={() => setSearchOpen(true)}>
          <Search className="size-4" />
          <SearchTriggerLabel>
            {t("搜索本地消息", "Search RaftLocal")}
          </SearchTriggerLabel>
          <SearchTriggerShortcut>⌘K</SearchTriggerShortcut>
        </SearchTrigger>
      </WebTopBarCenter>

      <WebTopBarEnd className="gap-2">
        {workingCount > 0 ? (
          <Badge
            variant="busy"
            appearance="soft"
            className="app-no-drag cursor-pointer"
            onClick={() => setDestination("agents")}
          >
            <Status presence="busy" size="xs" className="mr-1" />
            {t(`${String(workingCount)} 运行中`, `${String(workingCount)} working`)}
          </Badge>
        ) : null}
        <button
          type="button"
          data-testid="topbar-user-avatar"
          className="app-no-drag flex cursor-pointer items-center rounded-full p-0.5 transition-opacity hover:opacity-85"
          title={t("个人资料与头像设置", "Your profile & avatar settings")}
          aria-label={t("个人资料与头像设置", "Your profile & avatar settings")}
          onClick={() => setDestination("settings")}
        >
          <ActorAvatar actorId="me" agents={agents} size="xs" />
        </button>
      </WebTopBarEnd>
    </WebTopBarRoot>
  );
}

export function WorkspaceRail() {
  const destination = useWorkspaceStore((s) => s.destination);
  const setDestination = useWorkspaceStore((s) => s.setDestination);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const { t } = useI18n();

  const hasUnreadChat = channels.some((c) => c.unreadCount > 0);
  const hasMentions = channels.some((c) => c.mentionCount > 0);
  const hasWorkingAgent = agents.some((a) => a.status === "working");

  const navItems: Array<{
    id: RailDestination;
    label: string;
    renderIcon: () => React.ReactNode;
    attention?: boolean;
  }> = [
    {
      id: "chat",
      label: t("对话", "Chat"),
      renderIcon: () => <MessageIcon width={18} height={18} />,
      attention: hasUnreadChat,
    },
    {
      id: "activity",
      label: t("动态", "Activity"),
      renderIcon: () => <Activity className="size-[18px]" />,
      attention: hasMentions,
    },
    {
      id: "tasks",
      label: t("任务", "Tasks"),
      renderIcon: () => <ListTodo className="size-[18px]" />,
    },
    {
      id: "artifacts",
      label: t("产物", "Artifacts"),
      renderIcon: () => <ArtifactIcon width={18} height={18} />,
    },
    {
      id: "agents",
      label: t("智能体", "Agents"),
      renderIcon: () => <Bot className="size-[18px]" />,
      attention: hasWorkingAgent,
    },
  ];

  const settingsLabel = t("设置", "Settings");

  return (
    <AppRailRoot className="h-full">
      <AppRailNav>
        {navItems.map((item) => {
          const selected = destination === item.id;
          return (
            <AppRailItem
              key={item.id}
              data-testid={`rail-${item.id}`}
              selected={selected}
              title={item.label}
              onClick={() => setDestination(item.id)}
            >
              <AppRailItemIcon>
                {item.renderIcon()}
                {!selected && item.attention ? (
                  <AppRailItemAttention
                    title={t(`${item.label} 有新动态`, `${item.label} has updates`)}
                  />
                ) : null}
              </AppRailItemIcon>
              <AppRailItemLabel>{item.label}</AppRailItemLabel>
            </AppRailItem>
          );
        })}
      </AppRailNav>

      <AppRailFooter>
        <AppRailItem
          data-testid="rail-settings"
          selected={destination === "settings"}
          title={settingsLabel}
          onClick={() => setDestination("settings")}
        >
          <AppRailItemIcon>
            <Settings className="size-[18px]" />
          </AppRailItemIcon>
          <AppRailItemLabel>{settingsLabel}</AppRailItemLabel>
        </AppRailItem>
      </AppRailFooter>
    </AppRailRoot>
  );
}

export function ChatSidebar() {
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const workingByChannel = useWorkspaceStore((s) => s.workingByChannel);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const setCreateChannelOpen = useWorkspaceStore((s) => s.setCreateChannelOpen);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const { t } = useI18n();

  const publicChannels = channels.filter((c) => c.kind === "channel");
  const dmChannels = channels.filter(
    (c) => c.kind === "dm" && c.dmAgentId && agents.some((a) => a.id === c.dmAgentId),
  );

  return (
    <SidebarRoot className="h-full">
      <SidebarHeader>
        <SidebarHeaderTitle>{t("对话", "Chat")}</SidebarHeaderTitle>
      </SidebarHeader>

      <SidebarBody className="min-h-0 flex-1">
        <ScrollArea className="h-full" contentClassName="pb-4">
          <SidebarContent>
            <div className="flex items-center justify-between px-2 pt-2">
              <SidebarGroupLabel>{t("频道", "Channels")}</SidebarGroupLabel>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t("新建频道", "New channel")}
                aria-label={t("新建频道", "New channel")}
                onClick={() => setCreateChannelOpen(true)}
              >
                <Plus className="size-3.5" />
              </Button>
            </div>

            {publicChannels.map((ch) => {
              const active = ch.id === activeChannelId;
              const isWorking = (workingByChannel[ch.id]?.length ?? 0) > 0;
              return (
                <SidebarItem
                  key={ch.id}
                  active={active}
                  onClick={() => {
                    void selectChannel(ch.id);
                  }}
                >
                  <SidebarItemChannelIcon>
                    <Hash className="size-4" />
                  </SidebarItemChannelIcon>
                  <SidebarItemContent>
                    <SidebarItemTitle>{ch.slug}</SidebarItemTitle>
                  </SidebarItemContent>
                  <SidebarItemAside className="flex items-center gap-1">
                    {isWorking ? <Status presence="busy" size="xs" /> : null}
                    {ch.mentionCount > 0 ? (
                      <SidebarItemIndicator>@</SidebarItemIndicator>
                    ) : null}
                    {ch.unreadCount > 0 ? (
                      <SidebarItemCount>{ch.unreadCount}</SidebarItemCount>
                    ) : null}
                  </SidebarItemAside>
                </SidebarItem>
              );
            })}

            <div className="mt-4 flex items-center justify-between px-2">
              <SidebarGroupLabel>{t("本地 Agent", "Local Agents")}</SidebarGroupLabel>
            </div>

            {agents.length === 0 ? (
              <div className="px-3 py-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setCreateAgentOpen(true)}
                >
                  <Plus className="mr-1 size-3.5" />
                  {t("添加第一个本地 Agent", "Add first local Agent")}
                </Button>
              </div>
            ) : (
              agents.map((agent) => {
                const dm = dmChannels.find((c) => c.dmAgentId === agent.id);
                const active = Boolean(dm && dm.id === activeChannelId);
                return (
                  <SidebarItem
                    key={agent.id}
                    active={active}
                    onClick={() => {
                      if (dm) {
                        void selectChannel(dm.id);
                      } else {
                        void window.raftLocal.openDm(agent.id).then((ch) => {
                          void selectChannel(ch.id);
                        });
                      }
                    }}
                  >
                    <SidebarItemIcon>
                      <ActorAvatar
                        actorId={agent.id}
                        agents={agents}
                        size="xs"
                        showPresence
                      />
                    </SidebarItemIcon>
                    <SidebarItemContent>
                      <SidebarItemTitle>
                        {agent.name} (@{agent.handle})
                      </SidebarItemTitle>
                    </SidebarItemContent>
                    <SidebarItemAside className="flex items-center gap-1">
                      {dm && dm.unreadCount > 0 ? (
                        <SidebarItemCount>{dm.unreadCount}</SidebarItemCount>
                      ) : null}
                    </SidebarItemAside>
                  </SidebarItem>
                );
              })
            )}
          </SidebarContent>
        </ScrollArea>
      </SidebarBody>
    </SidebarRoot>
  );
}
