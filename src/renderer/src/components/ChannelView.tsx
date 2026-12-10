import { useEffect, useRef } from "react";
import {
  Badge,
  Button,
  ConversationPanelBody,
  ConversationPanelContent,
  ConversationPanelFooter,
  ConversationPanelRoot,
  PanelAction,
  PanelActions,
  PanelHeader,
  PanelHeaderContent,
  PanelHeaderIcon,
  PanelHeading,
  PanelMeta,
  PanelScrollViewport,
  PanelTitle,
  PanelToggleAction,
} from "@botiverse/raft-ui";
import {
  Bot,
  FilePlus2,
  Hash,
  ListTodo,
  Pencil,
  Search,
  Settings2,
  UserPlus,
} from "lucide-react";
import { ActorAvatar } from "./ActorAvatar";
import { ChatComposer } from "./ChatComposer";
import { MessageStream } from "./MessageStream";
import { useI18n } from "../i18n";
import { useWorkspaceStore } from "../store/workspace";

const DEFAULT_GENERAL_ZH_DESC = "你与本地 Agent 团队的默认协作频道";

export function ChannelView() {
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const messagesByChannel = useWorkspaceStore((s) => s.messagesByChannel);
  const workingByChannel = useWorkspaceStore((s) => s.workingByChannel);
  const allLiveStreams = useWorkspaceStore((s) => s.liveStreams);
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  const composerAsTask = useWorkspaceStore((s) => s.composerAsTask);

  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openThread = useWorkspaceStore((s) => s.openThread);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const setSearchOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setInviteChannelAgentsId = useWorkspaceStore(
    (s) => s.setInviteChannelAgentsId,
  );
  const setCreateArtifactOpen = useWorkspaceStore((s) => s.setCreateArtifactOpen);
  const setComposerAsTask = useWorkspaceStore((s) => s.setComposerAsTask);
  const { t } = useI18n();

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const channel = channels.find((c) => c.id === activeChannelId) ?? null;
  const messages = activeChannelId ? (messagesByChannel[activeChannelId] ?? []) : [];
  const workingIds = activeChannelId ? (workingByChannel[activeChannelId] ?? []) : [];
  const liveStreams = activeChannelId
    ? allLiveStreams.filter(
        (st) =>
          st.channelId === activeChannelId &&
          st.threadRootId === null &&
          st.taskId === null,
      )
    : [];
  const threadLiveStreams = activeChannelId
    ? allLiveStreams.filter(
        (st) =>
          st.channelId === activeChannelId &&
          st.threadRootId !== null &&
          st.taskId === null,
      )
    : [];

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, liveStreams.length, activeChannelId]);

  if (!channel) {
    return (
      <ConversationPanelRoot className="h-full">
        <div className="flex h-full items-center justify-center">
          <Button variant="primary" onClick={() => setCreateAgentOpen(true)}>
            {t("创建本地 Agent 开始对话", "Create a local Agent to start")}
          </Button>
        </div>
      </ConversationPanelRoot>
    );
  }

  const dmAgent =
    channel.kind === "dm" && channel.dmAgentId
      ? (agents.find((a) => a.id === channel.dmAgentId) ?? null)
      : null;

  const channelAgents = dmAgent
    ? [dmAgent]
    : agents.filter((a) => channel.memberIds.includes(a.id));

  const channelSubtitle = dmAgent
    ? t(`与 @${dmAgent.handle} 的私聊`, `Direct message with @${dmAgent.handle}`)
    : channel.description === DEFAULT_GENERAL_ZH_DESC
      ? t(
          DEFAULT_GENERAL_ZH_DESC,
          "Default shared channel for you and your local Agent team",
        )
      : channel.description;

  const tasksOpen = rightColumn?.kind === "channel_tasks";
  const detailsOpen = rightColumn?.kind === "channel_details";
  const memberAgentCount = Math.max(0, channel.memberIds.length - 1);

  return (
    <ConversationPanelRoot className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderIcon>
          {dmAgent ? (
            <button
              type="button"
              className="cursor-pointer"
              onClick={() => {
                void openAgentProfile(dmAgent.id);
              }}
            >
              <ActorAvatar actorId={dmAgent.id} agents={agents} size="sm" showPresence />
            </button>
          ) : (
            <Hash className="size-4" />
          )}
        </PanelHeaderIcon>

        <PanelHeaderContent className="app-no-drag">
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>{dmAgent ? dmAgent.name : channel.slug}</span>
              {dmAgent ? (
                <Badge variant="default" appearance="outline">
                  @{dmAgent.handle} · {dmAgent.runtimeId}
                </Badge>
              ) : (
                <Badge
                  variant="default"
                  appearance="soft"
                  className="cursor-pointer"
                  title={t(
                    "点击邀请或移除此频道的本地 Agent",
                    "Invite or remove local Agents in this channel",
                  )}
                  onClick={() => setInviteChannelAgentsId(channel.id)}
                >
                  {t(
                    `${String(memberAgentCount)} 个 Agent`,
                    `${String(memberAgentCount)} agent${memberAgentCount === 1 ? "" : "s"}`,
                  )}
                </Badge>
              )}
            </PanelTitle>
          </PanelHeading>
          {channelSubtitle ? <PanelMeta size="sm">{channelSubtitle}</PanelMeta> : null}
        </PanelHeaderContent>

        <PanelActions className="app-no-drag">
          {agents.length === 0 ? (
            <Button
              variant="primary"
              size="xs"
              onClick={() => setCreateAgentOpen(true)}
            >
              <Bot className="mr-1 size-3.5" />
              {t("添加 Agent", "Add Agent")}
            </Button>
          ) : !dmAgent ? (
            <Button
              variant="outline"
              size="xs"
              title={t(
                "邀请或移除此频道的本地 Agent",
                "Invite or remove local Agents in this channel",
              )}
              onClick={() => setInviteChannelAgentsId(channel.id)}
            >
              <UserPlus className="mr-1 size-3.5" />
              {t("邀请 Agent", "Invite Agent")}
            </Button>
          ) : null}

          <PanelAction
            aria-label={t("在此频道搜索", "Search in channel")}
            title={t("搜索消息 (⌘K)", "Search messages (⌘K)")}
            onClick={() => setSearchOpen(true)}
          >
            <Search className="size-4" />
          </PanelAction>

          <PanelToggleAction
            aria-label={
              tasksOpen
                ? t("关闭频道任务", "Close channel tasks")
                : t("打开频道任务", "Open channel tasks")
            }
            title={t("频道任务栏", "Channel tasks")}
            pressed={tasksOpen}
            onPressedChange={(pressed) => {
              setRightColumn(pressed ? { kind: "channel_tasks" } : null);
            }}
          >
            <ListTodo className="size-4" />
          </PanelToggleAction>

          <PanelAction
            aria-label={t("新建产物", "New artifact")}
            title={t(
              "在当前频道新建 Markdown/HTML 产物",
              "Create a Markdown or HTML artifact in this channel",
            )}
            onClick={() => setCreateArtifactOpen(true)}
          >
            <FilePlus2 className="size-4" />
          </PanelAction>

          {dmAgent ? (
            <>
              <PanelAction
                aria-label={t("编辑 Agent 配置", "Edit Agent config")}
                title={t(`编辑 @${dmAgent.handle} 配置`, `Edit @${dmAgent.handle} config`)}
                onClick={() => setEditingAgentId(dmAgent.id)}
              >
                <Pencil className="size-4" />
              </PanelAction>
              <PanelToggleAction
                data-testid="toggle-agent-profile"
                aria-label={t("Agent 详情", "Agent profile")}
                title={t(
                  "查看 Agent 资料与实时步骤",
                  "Inspect Agent profile and live steps",
                )}
                pressed={
                  rightColumn?.kind === "agent_profile" &&
                  rightColumn.agentId === dmAgent.id
                }
                onPressedChange={(pressed) => {
                  if (pressed) {
                    void openAgentProfile(dmAgent.id);
                  } else {
                    setRightColumn(null);
                  }
                }}
              >
                <Bot className="size-4" />
              </PanelToggleAction>
            </>
          ) : (
            <PanelToggleAction
              aria-label={t("频道设置与成员", "Channel details & members")}
              title={t(
                "频道设置与 Agent 成员管理",
                "Channel settings and Agent membership",
              )}
              pressed={detailsOpen}
              onPressedChange={(pressed) => {
                setRightColumn(pressed ? { kind: "channel_details" } : null);
              }}
            >
              <Settings2 className="size-4" />
            </PanelToggleAction>
          )}
        </PanelActions>
      </PanelHeader>

      <ConversationPanelContent className="flex min-h-0 flex-1 flex-col">
        <ConversationPanelBody className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full">
            <MessageStream
              messages={messages}
              agents={agents}
              liveStreams={liveStreams}
              threadLiveStreams={threadLiveStreams}
              onOpenThread={(msgId) => {
                void openThread(msgId);
              }}
              onOpenAgent={(agentId) => {
                void openAgentProfile(agentId);
              }}
              onOpenArtifact={(artId) => {
                void openArtifact(artId);
              }}
              onOpenTask={(taskId) => {
                void openTaskDetail(taskId);
              }}
              onCreateTaskFromMessage={(msg) => {
                const firstMention = msg.mentions.find((m) => m !== "me");
                const mentionedChannelAgent = firstMention
                  ? channelAgents.find(
                      (a) => a.handle.toLowerCase() === firstMention.toLowerCase(),
                    )
                  : null;
                void window.raftLocal
                  .createTask({
                    channelId: channel.id,
                    title:
                      msg.bodyMd.split("\n")[0]?.slice(0, 100) ||
                      t("跟进任务", "Follow-up task"),
                    description: msg.bodyMd,
                    sourceMessageId: msg.id,
                    assigneeId:
                      mentionedChannelAgent?.id ?? (dmAgent ? dmAgent.id : null),
                  })
                  .then((task) => {
                    void openTaskDetail(task.id);
                  });
              }}
              onResolveLoopBreaker={(messageId, decision) => {
                void window.raftLocal.resolveLoopBreaker(messageId, decision);
              }}
            />
            <div ref={scrollEndRef} />
          </PanelScrollViewport>
        </ConversationPanelBody>

        <ConversationPanelFooter>
          <ChatComposer
            placeholder={
              dmAgent
                ? t(
                    `发消息给 @${dmAgent.handle}（直接唤醒 ${dmAgent.runtimeId}）…`,
                    `Message @${dmAgent.handle} (wakes ${dmAgent.runtimeId} directly)…`,
                  )
                : channelAgents.length > 0
                  ? t(
                      `在 #${channel.slug} 发消息，输入 @handle 唤醒频道内的 Agent…`,
                      `Message #${channel.slug}, type @handle to wake an Agent in this channel…`,
                    )
                  : t(
                      `在 #${channel.slug} 发消息（点击右上角「邀请 Agent」添加成员后可 @唤醒）…`,
                      `Message #${channel.slug} (click "Invite Agent" above to add @mentionable Agents)…`,
                    )
            }
            agents={channelAgents}
            workingAgentIds={workingIds}
            allowCreateAsTask
            asTask={composerAsTask}
            onToggleAsTask={setComposerAsTask}
            onOpenAgent={(agentId) => {
              void openAgentProfile(agentId);
            }}
            onSend={async (bodyMd, createTask, attachments) => {
              await window.raftLocal.sendMessage({
                channelId: channel.id,
                bodyMd,
                attachments,
                createTask,
              });
            }}
          />
        </ConversationPanelFooter>
      </ConversationPanelContent>
    </ConversationPanelRoot>
  );
}
