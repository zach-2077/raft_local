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
import { useWorkspaceStore } from "../store/workspace";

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

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, liveStreams.length, activeChannelId]);

  if (!channel) {
    return (
      <ConversationPanelRoot className="h-full">
        <div className="flex h-full items-center justify-center">
          <Button variant="primary" onClick={() => setCreateAgentOpen(true)}>
            创建本地 Agent 开始对话
          </Button>
        </div>
      </ConversationPanelRoot>
    );
  }

  const dmAgent =
    channel.kind === "dm" && channel.dmAgentId
      ? agents.find((a) => a.id === channel.dmAgentId)
      : null;

  const tasksOpen = rightColumn?.kind === "channel_tasks";
  const detailsOpen = rightColumn?.kind === "channel_details";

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
                  title="点击邀请或移除此频道的本地 Agent"
                  onClick={() => setInviteChannelAgentsId(channel.id)}
                >
                  {Math.max(0, channel.memberIds.length - 1)} agents
                </Badge>
              )}
            </PanelTitle>
          </PanelHeading>
          {channel.description ? (
            <PanelMeta size="sm">{channel.description}</PanelMeta>
          ) : null}
        </PanelHeaderContent>

        <PanelActions className="app-no-drag">
          {agents.length === 0 ? (
            <Button
              variant="primary"
              size="xs"
              onClick={() => setCreateAgentOpen(true)}
            >
              <Bot className="mr-1 size-3.5" />
              添加 Agent
            </Button>
          ) : !dmAgent ? (
            <Button
              variant="outline"
              size="xs"
              title="邀请或移除此频道的本地 Agent"
              onClick={() => setInviteChannelAgentsId(channel.id)}
            >
              <UserPlus className="mr-1 size-3.5" />
              邀请 Agent
            </Button>
          ) : null}

          <PanelAction
            aria-label="在此频道搜索"
            title="搜索消息 (⌘K)"
            onClick={() => setSearchOpen(true)}
          >
            <Search className="size-4" />
          </PanelAction>

          <PanelToggleAction
            aria-label={tasksOpen ? "关闭频道任务" : "打开频道任务"}
            title="频道任务栏"
            pressed={tasksOpen}
            onPressedChange={(pressed) => {
              setRightColumn(pressed ? { kind: "channel_tasks" } : null);
            }}
          >
            <ListTodo className="size-4" />
          </PanelToggleAction>

          <PanelAction
            aria-label="新建产物"
            title="在当前频道新建 Markdown/HTML 产物"
            onClick={() => setCreateArtifactOpen(true)}
          >
            <FilePlus2 className="size-4" />
          </PanelAction>

          {dmAgent ? (
            <>
              <PanelAction
                aria-label="编辑 Agent 配置"
                title={`编辑 @${dmAgent.handle} 配置`}
                onClick={() => setEditingAgentId(dmAgent.id)}
              >
                <Pencil className="size-4" />
              </PanelAction>
              <PanelToggleAction
                aria-label="Agent 详情"
                title="查看 Agent 资料与实时步骤"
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
              aria-label="频道设置与成员"
              title="频道设置与 Agent 成员管理"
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
                void window.raftLocal
                  .createTask({
                    channelId: channel.id,
                    title: msg.bodyMd.split("\n")[0]?.slice(0, 100) || "跟进任务",
                    description: msg.bodyMd,
                    sourceMessageId: msg.id,
                    assigneeId: firstMention ?? (dmAgent ? dmAgent.id : null),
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
                ? `发消息给 @${dmAgent.handle}（直接唤醒 ${dmAgent.runtimeId}）…`
                : `在 #${channel.slug} 发消息，输入 @handle 唤醒对应本地 Agent…`
            }
            agents={agents}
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
