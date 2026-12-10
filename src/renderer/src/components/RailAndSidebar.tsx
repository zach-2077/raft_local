import type { CSSProperties } from "react";
import {
  Activity,
  Bot,
  Hash,
  ListTodo,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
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
  Avatar,
  AvatarFallback,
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
import { useI18n } from "../i18n";
import { useWorkspaceStore, type RailDestination } from "../store/workspace";

const TOP_BAR_STYLE = {
  "--raft-frame-inset-start": "78px",
} as CSSProperties;

export function WorkspaceTopBar() {
  const agents = useWorkspaceStore((s) => s.agents);
  const setDestination = useWorkspaceStore((s) => s.setDestination);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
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
          <Avatar type="server" size="2xs">
            <AvatarFallback>RL</AvatarFallback>
          </Avatar>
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
        <Button
          variant="on-frame"
          size="sm"
          className="app-no-drag"
          onClick={() => setCreateAgentOpen(true)}
        >
          <Plus className="mr-1 size-3.5" />
          Agent
        </Button>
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
  const setEditingChannelId = useWorkspaceStore((s) => s.setEditingChannelId);
  const setDeletingChannelId = useWorkspaceStore((s) => s.setDeletingChannelId);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const { t } = useI18n();

  const publicChannels = channels.filter((c) => c.kind === "channel");
  const dmChannels = channels.filter(
    (c) => c.kind === "dm" && c.dmAgentId && agents.some((a) => a.id === c.dmAgentId),
  );

  return (
    <SidebarRoot className="h-full">
      <SidebarHeader>
        <SidebarHeaderTitle>{t("对话", "Chat")}</SidebarHeaderTitle>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-md"
            title={t("新建频道", "New channel")}
            aria-label={t("新建频道", "New channel")}
            onClick={() => setCreateChannelOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
        </div>
      </SidebarHeader>

      <SidebarBody className="min-h-0 flex-1">
        <ScrollArea className="h-full" contentClassName="pb-4">
          <SidebarContent>
            <div className="flex items-center justify-between px-2 pt-2">
              <SidebarGroupLabel>{t("频道", "Channels")}</SidebarGroupLabel>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setCreateChannelOpen(true)}
              >
                {t("+ 频道", "+ Channel")}
              </Button>
            </div>

            {publicChannels.map((ch) => {
              const active = ch.id === activeChannelId;
              const isWorking = (workingByChannel[ch.id]?.length ?? 0) > 0;
              const isGeneral = ch.id === "ch_general" || ch.slug === "general";
              return (
                <div key={ch.id} className="group relative flex items-center">
                  <SidebarItem
                    active={active}
                    className={isGeneral ? "flex-1 pr-8" : "flex-1 pr-14"}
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
                    <SidebarItemAside className="flex items-center gap-1 group-hover:opacity-0">
                      {isWorking ? <Status presence="busy" size="xs" /> : null}
                      {ch.mentionCount > 0 ? (
                        <SidebarItemIndicator>@</SidebarItemIndicator>
                      ) : null}
                      {ch.unreadCount > 0 ? (
                        <SidebarItemCount>{ch.unreadCount}</SidebarItemCount>
                      ) : null}
                    </SidebarItemAside>
                  </SidebarItem>

                  <div className="pointer-events-none absolute right-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={t(`编辑 #${ch.slug}`, `Edit #${ch.slug}`)}
                      aria-label={t(`编辑 #${ch.slug}`, `Edit #${ch.slug}`)}
                      onClick={() => setEditingChannelId(ch.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    {!isGeneral ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t(`删除 #${ch.slug}`, `Delete #${ch.slug}`)}
                        aria-label={t(`删除 #${ch.slug}`, `Delete #${ch.slug}`)}
                        onClick={() => setDeletingChannelId(ch.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}

            <div className="mt-4 flex items-center justify-between px-2">
              <SidebarGroupLabel>{t("本地 Agent", "Local Agents")}</SidebarGroupLabel>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setCreateAgentOpen(true)}
              >
                + Agent
              </Button>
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
                  <div key={agent.id} className="group relative flex items-center">
                    <SidebarItem
                      active={active}
                      className="flex-1 pr-14"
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
                      <SidebarItemAside className="flex items-center gap-1 group-hover:opacity-0">
                        {dm && dm.unreadCount > 0 ? (
                          <SidebarItemCount>{dm.unreadCount}</SidebarItemCount>
                        ) : null}
                      </SidebarItemAside>
                    </SidebarItem>

                    <div className="pointer-events-none absolute right-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t(`编辑 @${agent.handle}`, `Edit @${agent.handle}`)}
                        aria-label={t(`编辑 @${agent.handle}`, `Edit @${agent.handle}`)}
                        onClick={() => setEditingAgentId(agent.id)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t(`删除 @${agent.handle}`, `Delete @${agent.handle}`)}
                        aria-label={t(`删除 @${agent.handle}`, `Delete @${agent.handle}`)}
                        onClick={() => setDeletingAgentId(agent.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </SidebarContent>
        </ScrollArea>
      </SidebarBody>
    </SidebarRoot>
  );
}
