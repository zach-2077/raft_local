import { useEffect, useState } from "react";
import { LIBRARY_CDNS, presets } from "@botiverse/porthole";
import { PortholeFrame } from "@botiverse/porthole/react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  DescriptionDetails,
  DescriptionItem,
  DescriptionList,
  DescriptionTerm,
  EmptyState,
  EmptyStateContent,
  EmptyStateIcon,
  EmptyStateTitle,
  Input,
  Panel,
  PanelAction,
  PanelActions,
  PanelBody,
  PanelFooter,
  PanelHeader,
  PanelHeaderContent,
  PanelHeading,
  PanelScrollViewport,
  PanelTitle,
  ProfilePanel,
  ProfilePanelBody,
  ProfilePanelHeader,
  ProfilePanelHeaderContent,
  ProfilePanelSection,
  SegmentedControl,
  SegmentedControlItem,
  SegmentedControlLabel,
  Status,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  TaskCard,
  TaskCardBody,
  TaskCardMeta,
  TaskCardNumber,
  TaskCardRow,
  TaskCardStatus,
  TaskCardTitle,
  TextHeading,
  TextMono,
  TextSans,
  ThreadPanelActions,
  ThreadPanelBody,
  ThreadPanelContent,
  ThreadPanelFooter,
  ThreadPanelHeader,
  ThreadPanelOriginalMessage,
  ThreadPanelReplyCount,
  ThreadPanelRoot,
  ThreadPanelTitle,
  useTheme,
} from "@botiverse/raft-ui";
import {
  Bot,
  Code2,
  Eye,
  ListTodo,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SendHorizontal,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { TaskStatus } from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";
import { ChatComposer } from "./ChatComposer";
import { MarkdownView } from "./MarkdownView";
import { MessageStream } from "./MessageStream";
import { useWorkspaceStore } from "../store/workspace";

const ARTIFACT_PORTHOLE_CONFIG = presets.artifact({
  egress: LIBRARY_CDNS,
});

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  backlog: "todo",
  todo: "in_progress",
  in_progress: "done",
  done: "todo",
  closed: "todo",
};

function toRaftUiTaskStatus(
  s: TaskStatus,
): "backlog" | "todo" | "in-progress" | "done" | "closed" {
  return s === "in_progress" ? "in-progress" : s;
}

export function RightSideColumn() {
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  if (!rightColumn) return null;

  switch (rightColumn.kind) {
    case "thread":
      return <ThreadColumn rootMessageId={rightColumn.rootMessageId} />;
    case "channel_tasks":
      return <ChannelTasksColumn />;
    case "task_detail":
      return <TaskDetailColumn taskId={rightColumn.taskId} />;
    case "artifact":
      return <ArtifactColumn artifactId={rightColumn.artifactId} />;
    case "agent_profile":
      return <AgentProfileColumn agentId={rightColumn.agentId} />;
    case "channel_details":
      return <ChannelDetailsColumn />;
  }
}

function ThreadColumn({ rootMessageId }: { rootMessageId: string }) {
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const agents = useWorkspaceStore((s) => s.agents);
  const threadMessages = useWorkspaceStore(
    (s) => s.threadMessagesByRoot[rootMessageId] ?? [],
  );
  const workingIds = useWorkspaceStore((s) =>
    s.activeChannelId ? (s.workingByChannel[s.activeChannelId] ?? []) : [],
  );
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);

  const rootMsg = threadMessages[0] ?? null;
  const replies = threadMessages.slice(1);

  return (
    <ThreadPanelRoot className="flex h-full flex-col border-l border-line-seam">
      <ThreadPanelHeader>
        <ThreadPanelContent>
          <ThreadPanelTitle>Thread</ThreadPanelTitle>
        </ThreadPanelContent>
        <ThreadPanelActions>
          <PanelAction
            aria-label="关闭线程"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </ThreadPanelActions>
      </ThreadPanelHeader>

      <ThreadPanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full">
          {rootMsg ? (
            <ThreadPanelOriginalMessage>
              <MessageStream
                messages={[rootMsg]}
                agents={agents}
                showThreadButton={false}
                onOpenAgent={(id) => void openAgentProfile(id)}
                onOpenArtifact={(id) => void openArtifact(id)}
                onOpenTask={(id) => void openTaskDetail(id)}
              />
            </ThreadPanelOriginalMessage>
          ) : null}

          <ThreadPanelReplyCount className="px-4 py-1.5">
            {replies.length} 条回复
          </ThreadPanelReplyCount>

          {replies.length > 0 ? (
            <MessageStream
              messages={replies}
              agents={agents}
              showThreadButton={false}
              onOpenAgent={(id) => void openAgentProfile(id)}
              onOpenArtifact={(id) => void openArtifact(id)}
              onOpenTask={(id) => void openTaskDetail(id)}
              onResolveLoopBreaker={(msgId, decision) => {
                void window.raftLocal.resolveLoopBreaker(msgId, decision);
              }}
            />
          ) : null}
        </PanelScrollViewport>
      </ThreadPanelBody>

      {activeChannelId ? (
        <ThreadPanelFooter>
          <ChatComposer
            placeholder="在线程中回复，@handle 可继续唤醒对应 Agent…"
            agents={agents}
            workingAgentIds={workingIds}
            onOpenAgent={(id) => void openAgentProfile(id)}
            onSend={async (bodyMd) => {
              await window.raftLocal.sendMessage({
                channelId: activeChannelId,
                threadRootId: rootMessageId,
                bodyMd,
              });
            }}
          />
        </ThreadPanelFooter>
      ) : null}
    </ThreadPanelRoot>
  );
}

function ChannelTasksColumn() {
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const agents = useWorkspaceStore((s) => s.agents);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const setCreateTaskOpen = useWorkspaceStore((s) => s.setCreateTaskOpen);

  const [tab, setTab] = useState<"all" | "mine">("all");
  const channel = channels.find((c) => c.id === activeChannelId);
  const channelTasks = tasks.filter(
    (t) =>
      t.channelId === activeChannelId &&
      (tab === "all" || t.assigneeId === "me" || t.creatorId === "me"),
  );

  return (
    <Panel className="flex h-full flex-col border-l border-line-seam">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle>Tasks · #{channel?.slug ?? ""}</PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label="新建任务"
            title="新建任务"
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="关闭任务栏"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      <div className="border-b border-line-seam px-3 py-2">
        <SegmentedControl
          value={tab}
          onValueChange={(v) => setTab(v as "all" | "mine")}
        >
          <SegmentedControlItem value="all">
            <SegmentedControlLabel>All ({channelTasks.length})</SegmentedControlLabel>
          </SegmentedControlItem>
          <SegmentedControlItem value="mine">
            <SegmentedControlLabel>For me</SegmentedControlLabel>
          </SegmentedControlItem>
        </SegmentedControl>
      </div>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="space-y-2 p-3">
          {channelTasks.length === 0 ? (
            <EmptyState className="py-10">
              <EmptyStateContent>
                <EmptyStateIcon>
                  <ListTodo className="size-5" />
                </EmptyStateIcon>
                <EmptyStateTitle>当前频道还没有任务</EmptyStateTitle>
              </EmptyStateContent>
            </EmptyState>
          ) : (
            channelTasks.map((t) => {
              const assignee =
                t.assigneeId === "me"
                  ? "You"
                  : agents.find((a) => a.id === t.assigneeId)?.handle
                    ? `@${agents.find((a) => a.id === t.assigneeId)!.handle}`
                    : "Unassigned";
              return (
                <TaskCard
                  key={t.id}
                  className="cursor-pointer"
                  onClick={() => void openTaskDetail(t.id)}
                >
                  <TaskCardRow>
                    <TaskCardStatus
                      status={toRaftUiTaskStatus(t.status)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void window.raftLocal.updateTask({
                          taskId: t.id,
                          status: NEXT_STATUS[t.status],
                        });
                      }}
                    />
                    <TaskCardBody>
                      <TaskCardTitle>{t.title}</TaskCardTitle>
                      <TaskCardMeta className="flex items-center gap-2">
                        <TaskCardNumber>#{t.number}</TaskCardNumber>
                        <Badge variant="default" appearance="outline">
                          {assignee}
                        </Badge>
                        {t.replyCount > 0 ? (
                          <TextMono size="meta" variant="note">
                            {t.replyCount} replies
                          </TextMono>
                        ) : null}
                      </TaskCardMeta>
                    </TaskCardBody>
                  </TaskCardRow>
                </TaskCard>
              );
            })
          )}
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}

function TaskDetailColumn({ taskId }: { taskId: string }) {
  const tasks = useWorkspaceStore((s) => s.tasks);
  const agents = useWorkspaceStore((s) => s.agents);
  const taskMessages = useWorkspaceStore((s) => s.taskMessagesByTask[taskId] ?? []);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);

  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;

  const statuses: TaskStatus[] = ["backlog", "todo", "in_progress", "done", "closed"];

  return (
    <Panel className="flex h-full flex-col border-l border-line-seam">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <TextMono size="meta">{task.ref}</TextMono>
              <span className="truncate">{task.title}</span>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label="返回任务列表"
            title="返回任务列表"
            onClick={() => setRightColumn({ kind: "channel_tasks" })}
          >
            <ListTodo className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="关闭"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      <div className="space-y-2 border-b border-line-seam p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {statuses.map((st) => (
            <Button
              key={st}
              size="xs"
              variant={task.status === st ? "accent" : "outline"}
              onClick={() => {
                void window.raftLocal.updateTask({ taskId: task.id, status: st });
              }}
            >
              {st}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <TextMono size="meta" variant="note">
            指派给：
          </TextMono>
          <Badge
            variant={task.assigneeId === null ? "accent" : "default"}
            appearance={task.assigneeId === null ? "soft" : "outline"}
            className="cursor-pointer"
            onClick={() => {
              void window.raftLocal.updateTask({ taskId: task.id, assigneeId: null });
            }}
          >
            Unassigned
          </Badge>
          <Badge
            variant={task.assigneeId === "me" ? "you" : "default"}
            appearance={task.assigneeId === "me" ? "soft" : "outline"}
            className="cursor-pointer"
            onClick={() => {
              void window.raftLocal.updateTask({ taskId: task.id, assigneeId: "me" });
            }}
          >
            You
          </Badge>
          {agents.map((ag) => (
            <Badge
              key={ag.id}
              variant={task.assigneeId === ag.id ? "information" : "default"}
              appearance={task.assigneeId === ag.id ? "soft" : "outline"}
              className="cursor-pointer"
              onClick={() => {
                void window.raftLocal.updateTask({ taskId: task.id, assigneeId: ag.id });
              }}
            >
              @{ag.handle}
            </Badge>
          ))}
        </div>

        {task.description ? (
          <Card>
            <CardContent className="p-2.5">
              <MarkdownView
                content={task.description}
                agents={agents}
                onClickAgent={(id) => void openAgentProfile(id)}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full">
          <MessageStream
            messages={taskMessages}
            agents={agents}
            showThreadButton={false}
            onOpenAgent={(id) => void openAgentProfile(id)}
          />
        </PanelScrollViewport>
      </PanelBody>

      <PanelFooter>
        <ChatComposer
          placeholder={`在任务 ${task.ref} 中讨论（自动唤醒指派的 Agent）…`}
          agents={agents}
          onOpenAgent={(id) => void openAgentProfile(id)}
          onSend={async (bodyMd) => {
            await window.raftLocal.sendMessage({
              channelId: task.channelId,
              taskId: task.id,
              bodyMd,
            });
          }}
        />
      </PanelFooter>
    </Panel>
  );
}

function ArtifactColumn({ artifactId }: { artifactId: string }) {
  const detail = useWorkspaceStore((s) => s.artifactDetails[artifactId] ?? null);
  const agents = useWorkspaceStore((s) => s.agents);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const { resolvedMode } = useTheme();

  const [selectedVer, setSelectedVer] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"preview" | "source">("preview");
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!detail) {
      void openArtifact(artifactId);
    }
  }, [artifactId, detail, openArtifact]);

  useEffect(() => {
    if (detail) {
      setSelectedVer(detail.currentVersion);
    }
  }, [detail?.currentVersion, detail?.id]);

  if (!detail) {
    return (
      <Panel className="flex h-full flex-col border-l border-line-seam">
        <PanelHeader>
          <PanelHeaderContent>
            <PanelTitle>Loading Artifact…</PanelTitle>
          </PanelHeaderContent>
        </PanelHeader>
      </Panel>
    );
  }

  const activeVersion =
    detail.versions.find((v) => v.version === (selectedVer ?? detail.currentVersion)) ??
    detail.versions[detail.versions.length - 1];

  const authorAgent =
    detail.createdBy === "me"
      ? null
      : agents.find((a) => a.id === detail.createdBy || a.handle === detail.createdBy);

  const submitComment = async () => {
    const body = commentText.trim();
    if (!body || submitting) return;
    setSubmitting(true);
    try {
      await window.raftLocal.commentArtifact({
        artifactId: detail.id,
        bodyMd: body,
      });
      setCommentText("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel className="flex h-full flex-col border-l border-line-seam">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span className="truncate">{detail.title}</span>
              <Badge variant="accent" appearance="soft">
                v{activeVersion?.version ?? detail.currentVersion}
              </Badge>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label={viewMode === "preview" ? "查看源码" : "查看预览"}
            title={viewMode === "preview" ? "查看源码" : "查看预览"}
            onClick={() =>
              setViewMode((m) => (m === "preview" ? "source" : "preview"))
            }
          >
            {viewMode === "preview" ? (
              <Code2 className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </PanelAction>
          <PanelAction
            aria-label="关闭产物"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      {detail.versions.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1 border-b border-line-seam px-3 py-1.5">
          <TextMono size="meta" variant="note">
            版本：
          </TextMono>
          {detail.versions.map((v) => (
            <Button
              key={v.version}
              size="xs"
              variant={v.version === activeVersion?.version ? "accent" : "ghost"}
              onClick={() => setSelectedVer(v.version)}
            >
              v{v.version}
            </Button>
          ))}
        </div>
      ) : null}

      <PanelBody className="min-h-0 flex-1">
        {viewMode === "preview" && detail.kind === "html" && activeVersion ? (
          <PanelScrollViewport className="h-full" contentClassName="p-2">
            <PortholeFrame
              config={ARTIFACT_PORTHOLE_CONFIG}
              displayId={`${detail.id}-v${String(activeVersion.version)}`}
              title={detail.title}
              content={activeVersion.contentText}
              scheme={resolvedMode}
            />
          </PanelScrollViewport>
        ) : (
          <PanelScrollViewport className="h-full" contentClassName="space-y-4 p-4">
            {activeVersion ? (
              viewMode === "source" ? (
                <MarkdownView
                  content={`\`\`\`${detail.kind}\n${activeVersion.contentText}\n\`\`\``}
                  agents={agents}
                />
              ) : (
                <MarkdownView content={activeVersion.contentText} agents={agents} />
              )
            ) : null}

            {detail.comments.length > 0 ? (
              <div className="space-y-2 border-t border-line-seam pt-3">
                <TextMono size="meta" variant="note">
                  迭代反馈 ({detail.comments.length})
                </TextMono>
                {detail.comments.map((c) => (
                  <Card key={c.id}>
                    <CardContent className="p-2.5">
                      <div className="mb-1 flex items-center justify-between">
                        <Badge variant="default" appearance="soft">
                          {c.authorId === "me" ? "You" : c.authorId} · v{c.version}
                        </Badge>
                        <TextMono size="meta" variant="note">
                          {new Date(c.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </TextMono>
                      </div>
                      <TextSans size="small">{c.bodyMd}</TextSans>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </PanelScrollViewport>
        )}
      </PanelBody>

      <PanelFooter className="border-t border-line-seam">
        <form
          className="flex w-full min-w-0 flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submitComment();
          }}
        >
          <Input
            className="flex-1"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              authorAgent
                ? `告诉 @${authorAgent.handle} 改哪里（发送即唤醒迭代新版本）…`
                : "添加批注或修改记录…"
            }
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!commentText.trim() || submitting}
            loading={submitting}
          >
            <SendHorizontal className="size-3.5" />
          </Button>
        </form>
      </PanelFooter>
    </Panel>
  );
}

function AgentProfileColumn({ agentId }: { agentId: string }) {
  const agents = useWorkspaceStore((s) => s.agents);
  const steps = useWorkspaceStore((s) => s.stepsByAgent[agentId] ?? []);
  const procs = useWorkspaceStore((s) => s.procs);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);

  const agent = agents.find((a) => a.id === agentId);
  const [tab, setTab] = useState<"profile" | "activity" | "jobs">("profile");

  if (!agent) return null;

  const agentProcs = procs.filter((p) => p.agentId === agent.id);

  return (
    <ProfilePanel className="flex h-full flex-col border-l border-line-seam">
      <ProfilePanelHeader>
        <ProfilePanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <ActorAvatar actorId={agent.id} agents={agents} size="sm" showPresence />
              <span>{agent.name}</span>
              <TextMono size="meta" variant="note">
                @{agent.handle}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </ProfilePanelHeaderContent>

        <PanelActions>
          <PanelAction
            aria-label="编辑 Agent"
            title="编辑 Agent 配置"
            onClick={() => setEditingAgentId(agent.id)}
          >
            <Pencil className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="发私信"
            title="发私信"
            onClick={() => {
              void window.raftLocal.openDm(agent.id).then((dm) => {
                void selectChannel(dm.id);
              });
            }}
          >
            <MessageSquare className="size-4" />
          </PanelAction>
          {agent.status === "working" ? (
            <PanelAction
              aria-label="停止 Agent"
              title="停止当前回合"
              onClick={() => void window.raftLocal.stopAgent(agent.id)}
            >
              <Square className="size-4" />
            </PanelAction>
          ) : null}
          <PanelAction
            aria-label="重置会话"
            title="重置原生会话上下文"
            onClick={() => void window.raftLocal.resetAgentSession(agent.id)}
          >
            <RotateCcw className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="关闭"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </ProfilePanelHeader>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "profile" | "activity" | "jobs")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-line-seam px-3 pt-2">
          <TabsList variant="underline">
            <TabsTab value="profile">Profile</TabsTab>
            <TabsTab value="activity">Activity ({steps.length})</TabsTab>
            <TabsTab value="jobs">Jobs ({agentProcs.length})</TabsTab>
          </TabsList>
        </div>

        <TabsPanel value="profile" className="min-h-0 flex-1">
          <ProfilePanelBody className="h-full">
            <PanelScrollViewport className="h-full" contentClassName="space-y-4 p-4">
              <div className="flex flex-col items-start gap-2">
                <ActorAvatar actorId={agent.id} agents={agents} size="xl" showPresence />
                <TextHeading level={3}>{agent.name}</TextHeading>
                <TextMono size="meta" variant="note">
                  @{agent.handle}
                </TextMono>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="default" appearance="soft">
                    <Bot className="mr-1 inline size-3" />
                    Agent
                  </Badge>
                  <Badge variant="information" appearance="soft">
                    {agent.runtimeId}
                  </Badge>
                  <Badge
                    variant={
                      agent.status === "working"
                        ? "busy"
                        : agent.status === "error"
                          ? "danger"
                          : "success"
                    }
                    appearance="soft"
                  >
                    {agent.status}
                  </Badge>
                </div>
                {agent.statusDetail ? (
                  <Card className="w-full">
                    <CardContent className="p-2.5">
                      <TextMono size="meta" variant="danger">
                        {agent.statusDetail}
                      </TextMono>
                    </CardContent>
                  </Card>
                ) : null}
              </div>

              <ProfilePanelSection className="space-y-3">
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>Role</DescriptionTerm>
                    <DescriptionDetails>
                      {agent.description || "未填写职责描述"}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Runtime</DescriptionTerm>
                    <DescriptionDetails>{agent.runtimeId}</DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Model</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">
                        {agent.modelId ?? "Default (CLI)"}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Effort</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">
                        {agent.effort ?? "Default"}
                        {agent.serviceTier ? ` · ${agent.serviceTier}` : ""}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Workspace</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">{agent.cwd}</TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Session</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">
                        {agent.nativeSessionId
                          ? agent.nativeSessionId.slice(0, 18)
                          : "尚未启动原生会话"}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                </DescriptionList>

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="mr-1 size-3.5" />
                    编辑配置
                  </Button>
                  <Button
                    variant="danger-outline"
                    size="md"
                    onClick={() => setDeletingAgentId(agent.id)}
                  >
                    <Trash2 className="mr-1 size-3.5" />
                    删除 Agent
                  </Button>
                </div>
              </ProfilePanelSection>
            </PanelScrollViewport>
          </ProfilePanelBody>
        </TabsPanel>

        <TabsPanel value="activity" className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full" contentClassName="space-y-2 p-3">
            {steps.length === 0 ? (
              <EmptyState className="py-10">
                <EmptyStateContent>
                  <EmptyStateTitle>暂无运行步骤，@提及该 Agent 后实时显示工具调用</EmptyStateTitle>
                </EmptyStateContent>
              </EmptyState>
            ) : (
              steps.map((st) => (
                <div
                  key={st.id}
                  className="rounded-md border border-line-seam bg-fill-subtle p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Status
                        size="xs"
                        variant={
                          st.kind === "error"
                            ? "danger"
                            : st.kind === "tool_start"
                              ? "warning"
                              : "success"
                        }
                      />
                      <TextMono size="meta">{st.title}</TextMono>
                    </div>
                    <TextMono size="meta" variant="note">
                      {new Date(st.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </TextMono>
                  </div>
                  {st.detail ? (
                    <TextMono size="meta" variant="note" className="mt-1 break-all">
                      {st.detail}
                    </TextMono>
                  ) : null}
                </div>
              ))
            )}
          </PanelScrollViewport>
        </TabsPanel>

        <TabsPanel value="jobs" className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full" contentClassName="space-y-2 p-3">
            {agentProcs.length === 0 ? (
              <EmptyState className="py-10">
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <Play className="size-5" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>暂无后台常驻任务（lraft proc）</EmptyStateTitle>
                </EmptyStateContent>
              </EmptyState>
            ) : (
              agentProcs.map((proc) => (
                <Card key={proc.id}>
                  <CardContent className="space-y-1.5 p-3">
                    <div className="flex items-center justify-between">
                      <TextMono size="code">{proc.name}</TextMono>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={proc.status === "running" ? "success" : "default"}
                          appearance="soft"
                        >
                          {proc.status}
                        </Badge>
                        {proc.status === "running" ? (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => void window.raftLocal.stopProc(proc.id)}
                          >
                            Stop
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <TextMono size="meta" variant="note">
                      {proc.command}
                    </TextMono>
                    {proc.recentLog ? (
                      <pre className="mt-1 max-h-28 overflow-hidden rounded bg-fill-muted p-2 text-xs">
                        {proc.recentLog.slice(-400)}
                      </pre>
                    ) : null}
                  </CardContent>
                </Card>
              ))
            )}
          </PanelScrollViewport>
        </TabsPanel>
      </Tabs>
    </ProfilePanel>
  );
}

function ChannelDetailsColumn() {
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);

  const channel = channels.find((c) => c.id === activeChannelId);
  if (!channel) return null;

  const toggleMember = (agentId: string, checked: boolean) => {
    const currentAgents = channel.memberIds.filter((id) => id !== "me");
    const next = checked
      ? [...new Set([...currentAgents, agentId])]
      : currentAgents.filter((id) => id !== agentId);
    void window.raftLocal.setChannelMembers(channel.id, next);
  };

  return (
    <Panel className="flex h-full flex-col border-l border-line-seam">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle>Details · #{channel.slug}</PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label="关闭"
            title="关闭"
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="space-y-4 p-4">
          <div>
            <TextHeading level={4}>#{channel.slug}</TextHeading>
            <TextSans size="small" variant="note">
              {channel.description || "公共本地频道"}
            </TextSans>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <TextMono size="meta" variant="note">
                频道内的 Agent 成员
              </TextMono>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setCreateAgentOpen(true)}
              >
                + 新建 Agent
              </Button>
            </div>

            {agents.length === 0 ? (
              <TextSans size="small" variant="note">
                还没有创建本地 Agent
              </TextSans>
            ) : (
              agents.map((ag) => {
                const inChannel = channel.memberIds.includes(ag.id);
                return (
                  <div
                    key={ag.id}
                    className="flex items-center justify-between rounded-md border border-line-seam p-2.5"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <Checkbox
                        checked={inChannel}
                        onCheckedChange={(val) => toggleMember(ag.id, Boolean(val))}
                      />
                      <ActorAvatar actorId={ag.id} agents={agents} size="xs" showPresence />
                      <div className="min-w-0">
                        <TextSans size="small" className="truncate">
                          {ag.name}
                        </TextSans>
                        <TextMono size="meta" variant="note" className="truncate">
                          @{ag.handle} · {ag.runtimeId}
                        </TextMono>
                      </div>
                    </label>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={`编辑 @${ag.handle}`}
                      aria-label={`编辑 @${ag.handle}`}
                      onClick={() => setEditingAgentId(ag.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}
