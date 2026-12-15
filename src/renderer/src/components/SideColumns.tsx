import { useEffect, useRef, useState } from "react";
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
  EmptyStateActions,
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
  SegmentedControlCount,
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
  Textarea,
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
  Activity,
  BarChart3,
  Bot,
  ChevronRight,
  Code2,
  Dices,
  ExternalLink,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  ListTodo,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  AgentActivityStep,
  AgentInspectInfo,
  AgentSessionBinding,
  ChatMessage,
  TaskStatus,
} from "@shared/models";
import {
  filterTasksByAssignee,
  resolveTaskAssigneeFilter,
  summarizeTaskAssigneeCounts,
  type TaskAssigneeFilter,
} from "@shared/task-filters";
import { createPixelAvatarCandidates } from "@shared/pixel-avatar";
import { ActorAvatar } from "./ActorAvatar";
import { ChatComposer } from "./ChatComposer";
import { MarkdownView } from "./MarkdownView";
import { MessageStream } from "./MessageStream";
import { useI18n } from "../i18n";
import { useWorkspaceStore } from "../store/workspace";

const ARTIFACT_PORTHOLE_CONFIG = presets.artifact({
  egress: LIBRARY_CDNS,
});

const DEFAULT_GENERAL_ZH_DESC = "你与本地 Agent 团队的默认协作频道";

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_STEPS: AgentActivityStep[] = [];

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  backlog: "todo",
  todo: "in_progress",
  in_progress: "in_review",
  in_review: "done",
  done: "todo",
  closed: "todo",
};

function toRaftUiTaskStatus(
  s: TaskStatus,
): "backlog" | "todo" | "in-progress" | "in-review" | "done" | "closed" {
  if (s === "in_progress") return "in-progress";
  if (s === "in_review") return "in-review";
  return s;
}

function formatTaskStatusLabel(
  s: TaskStatus,
  t: (zh: string, en: string) => string,
): string {
  switch (s) {
    case "backlog":
      return t("待规划", "Backlog");
    case "todo":
      return t("待办", "Todo");
    case "in_progress":
      return t("进行中", "In progress");
    case "in_review":
      return t("审核中", "In review");
    case "done":
      return t("已完成", "Done");
    case "closed":
      return t("已关闭", "Closed");
  }
}

export function RightSideColumn() {
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  if (!rightColumn) return null;

  switch (rightColumn.kind) {
    case "thread":
      return <ThreadColumn rootMessageId={rightColumn.rootMessageId} />;
    case "channel_tasks":
      return <ChannelTasksColumn />;
    case "artifact":
      return <ArtifactColumn artifactId={rightColumn.artifactId} />;
    case "agent_profile":
      return <AgentProfileColumn agentId={rightColumn.agentId} />;
    case "channel_details":
      return <ChannelDetailsColumn />;
  }
}

const THREAD_TASK_STATUSES: TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "closed",
];

function ThreadColumn({ rootMessageId }: { rootMessageId: string }) {
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const tasks = useWorkspaceStore((s) => s.tasks);
  const threadMessages = useWorkspaceStore(
    (s) => s.threadMessagesByRoot[rootMessageId] ?? EMPTY_MESSAGES,
  );
  const allLiveStreams = useWorkspaceStore((s) => s.liveStreams);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const { t } = useI18n();

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;
  const channelAgents =
    activeChannel?.kind === "dm" && activeChannel.dmAgentId
      ? agents.filter((a) => a.id === activeChannel.dmAgentId)
      : agents.filter((a) => Boolean(activeChannel?.memberIds.includes(a.id)));

  const linkedTasks = tasks.filter((item) => item.sourceMessageId === rootMessageId);
  const primaryTask = linkedTasks[0] ?? null;

  const [editingTask, setEditingTask] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");

  useEffect(() => {
    setEditingTask(false);
  }, [rootMessageId]);

  useEffect(() => {
    if (primaryTask) {
      setEditTitle(primaryTask.title);
      setEditDesc(primaryTask.description);
    }
  }, [primaryTask?.id, primaryTask?.title, primaryTask?.description]);

  const rootMsg = threadMessages[0] ?? null;
  const replies = threadMessages.slice(1);
  const threadStreams = allLiveStreams.filter((st) => st.threadRootId === rootMessageId);
  const threadEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [replies.length, threadStreams.length, rootMessageId]);

  const toggleTaskAssignee = (actorId: string) => {
    if (!primaryTask) return;
    const nextIds = primaryTask.assigneeIds.includes(actorId)
      ? primaryTask.assigneeIds.filter((id) => id !== actorId)
      : [...primaryTask.assigneeIds, actorId];
    void window.raftLocal.updateTask({
      taskId: primaryTask.id,
      assigneeIds: nextIds,
    });
  };

  const trimmedRootBody = (rootMsg?.bodyMd ?? "").trim();
  const trimmedTaskDesc = (primaryTask?.description ?? "").trim();
  const showDistinctTaskDesc =
    Boolean(primaryTask && trimmedTaskDesc) &&
    trimmedTaskDesc !== trimmedRootBody &&
    trimmedRootBody !== `**${primaryTask?.title ?? ""}**\n\n${trimmedTaskDesc}`;

  return (
    <ThreadPanelRoot className="flex h-full flex-col border-l border-line-seam">
      <ThreadPanelHeader>
        <ThreadPanelContent>
          <ThreadPanelTitle className="flex min-w-0 items-center gap-2">
            {primaryTask ? (
              <>
                <TextMono size="meta">{primaryTask.ref}</TextMono>
                <span className="truncate">{primaryTask.title}</span>
              </>
            ) : (
              t("线程", "Thread")
            )}
          </ThreadPanelTitle>
        </ThreadPanelContent>
        <ThreadPanelActions>
          {primaryTask ? (
            <>
              <PanelAction
                aria-label={t("编辑任务", "Edit task")}
                title={t("编辑任务标题与描述", "Edit task title and description")}
                onClick={() => setEditingTask((v) => !v)}
              >
                <Pencil className="size-4" />
              </PanelAction>
              <PanelAction
                aria-label={t("删除任务", "Delete task")}
                title={t("移除此任务（保留线程对话）", "Delete task (keeps thread messages)")}
                onClick={() => {
                  void window.raftLocal.deleteTask(primaryTask.id);
                }}
              >
                <Trash2 className="size-4" />
              </PanelAction>
              <PanelAction
                aria-label={t("频道任务列表", "Channel tasks")}
                title={t("打开频道任务列表", "Open channel tasks")}
                onClick={() => setRightColumn({ kind: "channel_tasks" })}
              >
                <ListTodo className="size-4" />
              </PanelAction>
            </>
          ) : rootMsg && activeChannelId ? (
            <PanelAction
              aria-label={t("转为任务", "Turn into task")}
              title={t("将此线程转为任务", "Turn this thread into a task")}
              onClick={() => {
                const mentionedIds: string[] = [];
                for (const m of rootMsg.mentions) {
                  if (m === "me") continue;
                  const found = channelAgents.find(
                    (a) => a.handle.toLowerCase() === m.toLowerCase(),
                  );
                  if (found && !mentionedIds.includes(found.id)) {
                    mentionedIds.push(found.id);
                  }
                }
                if (
                  mentionedIds.length === 0 &&
                  activeChannel?.kind === "dm" &&
                  activeChannel.dmAgentId
                ) {
                  mentionedIds.push(activeChannel.dmAgentId);
                }
                void window.raftLocal.createTask({
                  channelId: activeChannelId,
                  title:
                    rootMsg.bodyMd.split("\n")[0]?.replace(/^\*\*|\*\*$/g, "").slice(0, 100) ||
                    t("跟进任务", "Follow-up task"),
                  description: rootMsg.bodyMd,
                  sourceMessageId: rootMessageId,
                  assigneeIds: mentionedIds,
                });
              }}
            >
              <ListTodo className="size-4" />
            </PanelAction>
          ) : null}
          <PanelAction
            aria-label={t("关闭线程", "Close thread")}
            title={t("关闭", "Close")}
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </ThreadPanelActions>
      </ThreadPanelHeader>

      {primaryTask ? (
        <div className="shrink-0 space-y-2 border-b border-line-seam p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {THREAD_TASK_STATUSES.map((st) => (
              <Button
                key={st}
                size="xs"
                data-testid={`task-status-${st}`}
                variant={primaryTask.status === st ? "accent" : "outline"}
                onClick={() => {
                  void window.raftLocal.updateTask({
                    taskId: primaryTask.id,
                    status: st,
                  });
                }}
              >
                {formatTaskStatusLabel(st, t)}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <TextMono size="meta" variant="note">
              {t("指派给（可多选）：", "Assignees:")}
            </TextMono>
            <Badge
              variant={primaryTask.assigneeIds.length === 0 ? "accent" : "default"}
              appearance={primaryTask.assigneeIds.length === 0 ? "soft" : "outline"}
              className="cursor-pointer"
              onClick={() => {
                void window.raftLocal.updateTask({
                  taskId: primaryTask.id,
                  assigneeIds: [],
                });
              }}
            >
              {t("未指派", "Unassigned")}
            </Badge>
            <Badge
              variant={primaryTask.assigneeIds.includes("me") ? "you" : "default"}
              appearance={primaryTask.assigneeIds.includes("me") ? "soft" : "outline"}
              className="cursor-pointer"
              onClick={() => toggleTaskAssignee("me")}
            >
              {t("你", "You")}
            </Badge>
            {channelAgents.map((ag) => {
              const assigned = primaryTask.assigneeIds.includes(ag.id);
              return (
                <Badge
                  key={ag.id}
                  variant={assigned ? "information" : "default"}
                  appearance={assigned ? "soft" : "outline"}
                  className="cursor-pointer"
                  onClick={() => toggleTaskAssignee(ag.id)}
                >
                  @{ag.handle}
                </Badge>
              );
            })}
          </div>

          {editingTask ? (
            <div className="space-y-2 pt-1">
              <Input
                placeholder={t("任务标题", "Task title")}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
              <Textarea
                rows={3}
                placeholder={t(
                  "详细描述（支持 Markdown）",
                  "Description (Markdown supported)",
                )}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="primary"
                  disabled={!editTitle.trim()}
                  onClick={() => {
                    void window.raftLocal
                      .updateTask({
                        taskId: primaryTask.id,
                        title: editTitle,
                        description: editDesc,
                      })
                      .then(() => setEditingTask(false));
                  }}
                >
                  {t("保存任务", "Save task")}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setEditingTask(false)}
                >
                  {t("取消", "Cancel")}
                </Button>
              </div>
            </div>
          ) : showDistinctTaskDesc ? (
            <Card>
              <CardContent className="p-2.5">
                <MarkdownView
                  content={primaryTask.description}
                  agents={agents}
                  onClickAgent={(id) => void openAgentProfile(id)}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <ThreadPanelBody className="min-h-0 flex-1">
        <MessageStream
          messages={replies}
          agents={agents}
          liveStreams={threadStreams}
          showThreadButton={false}
          showEmptyState={false}
          headerContent={
            <>
              {rootMsg ? (
                <ThreadPanelOriginalMessage>
                  <MessageStream
                    bare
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
                {t(
                  `${String(replies.length)} 条回复`,
                  `${String(replies.length)} ${replies.length === 1 ? "reply" : "replies"}`,
                )}
              </ThreadPanelReplyCount>
            </>
          }
          footerContent={<div ref={threadEndRef} />}
          onOpenAgent={(id) => void openAgentProfile(id)}
          onOpenArtifact={(id) => void openArtifact(id)}
          onOpenTask={(id) => void openTaskDetail(id)}
          onResolveLoopBreaker={(msgId, decision) => {
            void window.raftLocal.resolveLoopBreaker(msgId, decision);
          }}
        />
      </ThreadPanelBody>

      {activeChannelId ? (
        <ThreadPanelFooter>
          <ChatComposer
            placeholder={
              primaryTask
                ? t(
                    `在任务 ${primaryTask.ref} 线程中讨论（输入 @handle 指定唤醒某个 Agent，不加 @ 则唤醒全部指派 Agent）…`,
                    `Discuss task ${primaryTask.ref} (@handle wakes a specific Agent; otherwise wakes assigned Agents)…`,
                  )
                : channelAgents.length > 0
                  ? t(
                      "在线程中回复，@handle 可继续唤醒频道内的 Agent…",
                      "Reply in thread, @handle to wake a channel Agent…",
                    )
                  : t("在线程中回复…", "Reply in thread…")
            }
            agents={channelAgents}
            onSend={async (bodyMd, _asTask, attachments) => {
              await window.raftLocal.sendMessage({
                channelId: activeChannelId,
                threadRootId: rootMessageId,
                bodyMd,
                attachments,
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
  const { t } = useI18n();

  const [tab, setTab] = useState<TaskAssigneeFilter>("all");
  const channel = channels.find((c) => c.id === activeChannelId);
  const allChannelTasks = tasks.filter((item) => item.channelId === activeChannelId);
  const channelAgents = agents.filter(
    (a) =>
      Boolean(channel?.memberIds.includes(a.id)) ||
      allChannelTasks.some((item) => item.assigneeIds.includes(a.id)),
  );
  const channelAgentIds = channelAgents.map((a) => a.id);
  const effectiveTab = resolveTaskAssigneeFilter(tab, channelAgentIds);
  const counts = summarizeTaskAssigneeCounts(allChannelTasks, channelAgentIds);
  const channelTasks = filterTasksByAssignee(
    allChannelTasks,
    effectiveTab,
    channelAgentIds,
  );

  return (
    <Panel className="flex h-full flex-col border-l border-line-seam">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle>
              {t("任务", "Tasks")} · #{channel?.slug ?? ""}
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label={t("新建任务", "New task")}
            title={t("新建任务", "New task")}
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label={t("关闭任务栏", "Close tasks")}
            title={t("关闭", "Close")}
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      <div className="border-b border-line-seam px-3 py-2">
        <SegmentedControl
          value={effectiveTab}
          onValueChange={(v) => {
            if (v) setTab(v);
          }}
        >
          <SegmentedControlItem value="all">
            <SegmentedControlLabel>{t("全部", "All")}</SegmentedControlLabel>
            <SegmentedControlCount>{counts.all}</SegmentedControlCount>
          </SegmentedControlItem>
          <SegmentedControlItem value="me">
            <SegmentedControlLabel>{t("我的", "Mine")}</SegmentedControlLabel>
            <SegmentedControlCount>{counts.me}</SegmentedControlCount>
          </SegmentedControlItem>
          <SegmentedControlItem value="unassigned">
            <SegmentedControlLabel>{t("未指派", "Unassigned")}</SegmentedControlLabel>
            <SegmentedControlCount>{counts.unassigned}</SegmentedControlCount>
          </SegmentedControlItem>
          {channelAgents.map((ag) => (
            <SegmentedControlItem key={ag.id} value={ag.id}>
              <ActorAvatar actorId={ag.id} agents={agents} size="2xs" />
              <SegmentedControlLabel>@{ag.handle}</SegmentedControlLabel>
              <SegmentedControlCount>
                {counts.byAgentId.get(ag.id) ?? 0}
              </SegmentedControlCount>
            </SegmentedControlItem>
          ))}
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
                <EmptyStateTitle>
                  {allChannelTasks.length === 0
                    ? t("当前频道还没有任务", "No tasks in this channel yet")
                    : t("当前筛选条件下没有任务", "No tasks match this filter")}
                </EmptyStateTitle>
                {allChannelTasks.length > 0 && effectiveTab !== "all" ? (
                  <EmptyStateActions>
                    <Button variant="outline" size="xs" onClick={() => setTab("all")}>
                      {t("显示全部", "Show all")}
                    </Button>
                  </EmptyStateActions>
                ) : null}
              </EmptyStateContent>
            </EmptyState>
          ) : (
            channelTasks.map((item) => {
              return (
                <TaskCard
                  key={item.id}
                  className="cursor-pointer"
                  onClick={() => void openTaskDetail(item.id)}
                >
                  <TaskCardRow>
                    <TaskCardStatus
                      status={toRaftUiTaskStatus(item.status)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void window.raftLocal.updateTask({
                          taskId: item.id,
                          status: NEXT_STATUS[item.status],
                        });
                      }}
                    />
                    <TaskCardBody>
                      <TaskCardTitle>{item.title}</TaskCardTitle>
                      <TaskCardMeta className="flex flex-wrap items-center gap-1.5">
                        <TaskCardNumber>#{item.number}</TaskCardNumber>
                        <Badge variant="default" appearance="outline">
                          {formatTaskStatusLabel(item.status, t)}
                        </Badge>
                        {item.assigneeIds.length === 0 ? (
                          <Badge variant="default" appearance="outline">
                            {t("未指派", "Unassigned")}
                          </Badge>
                        ) : (
                          item.assigneeIds.map((aid) => {
                            if (aid === "me") {
                              return (
                                <Badge key={aid} variant="you" appearance="soft">
                                  {t("你", "You")}
                                </Badge>
                              );
                            }
                            const assignedAgent = agents.find((a) => a.id === aid);
                            return assignedAgent ? (
                              <Badge key={aid} variant="information" appearance="soft">
                                @{assignedAgent.handle}
                              </Badge>
                            ) : null;
                          })
                        )}
                        {item.replyCount > 0 ? (
                          <TextMono size="meta" variant="note">
                            {t(
                              `${String(item.replyCount)} 条回复`,
                              `${String(item.replyCount)} ${item.replyCount === 1 ? "reply" : "replies"}`,
                            )}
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

function ArtifactColumn({ artifactId }: { artifactId: string }) {
  const detail = useWorkspaceStore((s) => s.artifactDetails[artifactId] ?? null);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const setDeletingArtifactId = useWorkspaceStore((s) => s.setDeletingArtifactId);
  const { resolvedMode } = useTheme();
  const { t } = useI18n();

  const [selectedVer, setSelectedVer] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"preview" | "source" | "edit">("preview");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [savingRevision, setSavingRevision] = useState(false);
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
            <PanelTitle>{t("正在加载产物…", "Loading artifact…")}</PanelTitle>
          </PanelHeaderContent>
          <PanelActions className="app-no-drag">
            <PanelAction
              aria-label={t("关闭产物", "Close artifact")}
              title={t("关闭", "Close")}
              onClick={() => setRightColumn(null)}
            >
              <X className="size-4" />
            </PanelAction>
          </PanelActions>
        </PanelHeader>
      </Panel>
    );
  }

  const activeVersion =
    detail.versions.find((v) => v.version === (selectedVer ?? detail.currentVersion)) ??
    detail.versions[detail.versions.length - 1];

  const artifactChannel = channels.find((c) => c.id === detail.channelId) ?? null;
  const rawAuthorAgent =
    detail.createdBy === "me"
      ? null
      : agents.find((a) => a.id === detail.createdBy || a.handle === detail.createdBy);
  const authorAgent =
    rawAuthorAgent && artifactChannel?.memberIds.includes(rawAuthorAgent.id)
      ? rawAuthorAgent
      : null;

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
        <PanelHeaderContent className="min-w-0">
          <PanelHeading className="min-w-0">
            <PanelTitle className="flex min-w-0 items-center gap-2">
              <span className="truncate">{detail.title}</span>
              <Badge variant="accent" appearance="soft" className="shrink-0">
                v{activeVersion?.version ?? detail.currentVersion}
              </Badge>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions className="app-no-drag shrink-0">
          <PanelAction
            aria-label={t("在线编辑新版本", "Edit new revision")}
            title={t("在线编辑并保存新版本", "Edit inline and save new revision")}
            onClick={() => {
              if (viewMode === "edit") {
                setViewMode("preview");
              } else {
                setDraftTitle(detail.title);
                setDraftContent(activeVersion?.contentText ?? "");
                setDraftNote("");
                setViewMode("edit");
              }
            }}
          >
            <Pencil className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label={
              viewMode === "preview"
                ? t("查看源码", "View source")
                : t("查看预览", "View preview")
            }
            title={
              viewMode === "preview"
                ? t("查看源码", "View source")
                : t("查看预览", "View preview")
            }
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
            aria-label={t("删除产物", "Delete artifact")}
            title={t("删除该产物", "Delete this artifact")}
            onClick={() => setDeletingArtifactId(detail.id)}
          >
            <Trash2 className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label={t("关闭产物", "Close artifact")}
            title={t("关闭", "Close")}
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      {detail.versions.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1 border-b border-line-seam px-3 py-1.5">
          <TextMono size="meta" variant="note">
            {t("版本：", "Versions:")}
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
        {viewMode === "edit" ? (
          <PanelScrollViewport className="h-full" contentClassName="space-y-3 p-4">
            <Input
              placeholder={t("产物标题", "Artifact title")}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
            />
            <Textarea
              rows={14}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
            />
            <Input
              placeholder={t("版本变更备注（可选）", "Revision note (optional)")}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                loading={savingRevision}
                disabled={!draftTitle.trim() || savingRevision}
                onClick={() => {
                  setSavingRevision(true);
                  void window.raftLocal
                    .publishArtifact({
                      channelId: detail.channelId,
                      artifactId: detail.id,
                      title: draftTitle,
                      kind: detail.kind,
                      contentText: draftContent,
                      note: draftNote || null,
                    })
                    .then(() => setViewMode("preview"))
                    .finally(() => setSavingRevision(false));
                }}
              >
                {t(
                  `保存为 v${String(detail.currentVersion + 1)}`,
                  `Save as v${String(detail.currentVersion + 1)}`,
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode("preview")}
              >
                {t("取消", "Cancel")}
              </Button>
            </div>
          </PanelScrollViewport>
        ) : viewMode === "preview" && detail.kind === "html" && activeVersion ? (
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
                  {t(
                    `迭代反馈 (${String(detail.comments.length)})`,
                    `Feedback (${String(detail.comments.length)})`,
                  )}
                </TextMono>
                {detail.comments.map((c) => (
                  <Card key={c.id}>
                    <CardContent className="p-2.5">
                      <div className="mb-1 flex items-center justify-between">
                        <Badge variant="default" appearance="soft">
                          {c.authorId === "me" ? t("你", "You") : c.authorId} · v{c.version}
                        </Badge>
                        <TextMono size="meta" variant="note">
                          {new Date(c.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </TextMono>
                      </div>
                      <MarkdownView
                        content={c.bodyMd}
                        agents={agents}
                        onClickAgent={(id) => void openAgentProfile(id)}
                      />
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
                ? t(
                    `告诉 @${authorAgent.handle} 改哪里（发送即唤醒迭代新版本）…`,
                    `Tell @${authorAgent.handle} what to revise (wakes Agent to publish a new version)…`,
                  )
                : t("添加批注或修改记录…", "Add comment or revision note…")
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

interface TurnSummaryEntry {
  id: string;
  startedAt: number;
  toolCount: number;
  summaryText: string;
  failed: boolean;
}

function summarizeRecentTurns(
  steps: readonly AgentActivityStep[],
  isZh: boolean,
): TurnSummaryEntry[] {
  const turns: TurnSummaryEntry[] = [];
  let current: {
    id: string;
    startedAt: number;
    toolTitles: string[];
    failed: boolean;
    endDetail: string;
  } | null = null;

  const flush = () => {
    if (!current) return;
    const toolCount = current.toolTitles.length;
    const uniqueTools = [...new Set(current.toolTitles)].slice(0, 3);
    const summaryText =
      toolCount > 0
        ? isZh
          ? `调用了 ${String(toolCount)} 次工具 (${uniqueTools.join(", ")})`
          : `ran ${String(toolCount)} tool${toolCount > 1 ? "s" : ""} (${uniqueTools.join(", ")})`
        : current.endDetail && current.endDetail !== "done"
          ? current.endDetail
          : isZh
            ? "无工具调用"
            : "No tool calls";
    turns.push({
      id: current.id,
      startedAt: current.startedAt,
      toolCount,
      summaryText,
      failed: current.failed,
    });
    current = null;
  };

  for (const st of steps) {
    if (st.kind === "turn_start") {
      flush();
      current = {
        id: st.id,
        startedAt: st.createdAt,
        toolTitles: [],
        failed: false,
        endDetail: "",
      };
    } else if (st.kind === "tool_start") {
      if (!current) {
        current = {
          id: st.id,
          startedAt: st.createdAt,
          toolTitles: [],
          failed: false,
          endDetail: "",
        };
      }
      current.toolTitles.push(st.title);
    } else if (st.kind === "error") {
      if (!current) {
        current = {
          id: st.id,
          startedAt: st.createdAt,
          toolTitles: [],
          failed: true,
          endDetail: st.detail,
        };
      } else {
        current.failed = true;
        current.endDetail = st.detail || st.title;
      }
    } else if (st.kind === "turn_end") {
      if (current) {
        current.endDetail = st.detail;
        flush();
      }
    }
  }
  flush();

  return turns.reverse().slice(0, 4);
}

function formatCompactBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSessionBindingLabel(
  sb: AgentSessionBinding,
  t: (zh: string, en: string) => string,
): string {
  if (sb.scopeKind === "global") {
    return t("全局共享会话", "Global session");
  }
  const channelLabel =
    sb.channelKind === "dm"
      ? t("私聊", "DM")
      : sb.channelSlug
        ? `#${sb.channelSlug}`
        : (sb.channelId ?? "channel");
  if (sb.scopeKind === "task") {
    return sb.taskRef ?? `${channelLabel}:task`;
  }
  if (sb.scopeKind === "thread") {
    const threadLabel =
      sb.threadPreview ??
      (sb.threadRootId
        ? `${t("话题", "thread")} ${sb.threadRootId.replace(/^msg_/, "").slice(0, 6)}`
        : t("话题", "thread"));
    return `${channelLabel} · ${threadLabel}`;
  }
  return channelLabel;
}

function AgentProfileColumn({ agentId }: { agentId: string }) {
  const agents = useWorkspaceStore((s) => s.agents);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const computerName = useWorkspaceStore((s) => s.computerName);
  const channels = useWorkspaceStore((s) => s.channels);
  const liveStreams = useWorkspaceStore((s) => s.liveStreams);
  const steps = useWorkspaceStore((s) => s.stepsByAgent[agentId] ?? EMPTY_STEPS);
  const procs = useWorkspaceStore((s) => s.procs);
  const expanded = useWorkspaceStore((s) => s.rightColumnExpanded);
  const setExpanded = useWorkspaceStore((s) => s.setRightColumnExpanded);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const { resolvedMode } = useTheme();
  const { isZh, t } = useI18n();

  const agent = agents.find((a) => a.id === agentId);
  const [tab, setTab] = useState<"profile" | "activity" | "usage" | "workspace" | "jobs">(
    "profile",
  );
  const [inspect, setInspect] = useState<AgentInspectInfo | null>(null);
  const lastStepId = steps[steps.length - 1]?.id ?? null;

  useEffect(() => {
    if (!agentId) return;
    void window.raftLocal.inspectAgent(agentId).then(setInspect);
  }, [
    agentId,
    lastStepId,
    agent?.status,
    agent?.sessionIsolation,
    agent?.nativeSessionId,
    tab,
  ]);

  useEffect(() => {
    if (!agentId || agent?.status !== "working") return;
    const timer = window.setInterval(() => {
      void window.raftLocal.inspectAgent(agentId).then(setInspect);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [agentId, agent?.status]);

  if (!agent) return null;

  const runtime = runtimes.find((r) => r.id === agent.runtimeId) ?? null;
  const runtimeLabel = runtime?.label ?? agent.runtimeId;
  const runtimeIcon = runtime
    ? resolvedMode === "dark"
      ? runtime.iconDark
      : runtime.iconLight
    : undefined;

  const agentActiveStreams = liveStreams.filter((s) => s.agentId === agent.id);
  const recentTurns = summarizeRecentTurns(steps, isZh);
  const agentProcs = procs.filter((p) => p.agentId === agent.id);
  const effortLabel = agent.effort
    ? agent.effort.charAt(0).toUpperCase() + agent.effort.slice(1)
    : t("默认", "Default");
  const modelLabel =
    agent.modelId ?? inspect?.usage.reportedModel ?? t("默认 (CLI)", "Default (CLI)");

  return (
    <ProfilePanel
      data-testid="agent-profile-panel"
      className="flex h-full flex-col border-l border-line-seam"
    >
      <ProfilePanelHeader>
        <ProfilePanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <ActorAvatar actorId={agent.id} agents={agents} size="xs" showPresence />
              <span className="font-bold">{agent.name}</span>
              <TextMono size="meta" variant="note">
                @{agent.handle}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </ProfilePanelHeaderContent>

        <PanelActions>
          <PanelAction
            aria-label={t("发私信", "Direct message")}
            title={t("打开 1:1 私聊", "Open 1:1 direct message")}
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
              aria-label={t("停止 Agent", "Stop Agent")}
              title={t("停止当前回合", "Stop current turn")}
              onClick={() => void window.raftLocal.stopAgent(agent.id)}
            >
              <Square className="size-4" />
            </PanelAction>
          ) : null}
          <PanelAction
            aria-label={t("重置全部会话", "Reset all sessions")}
            title={t(
              "重置该 Agent 已绑定的全部原生会话上下文",
              "Reset all bound native session contexts for this Agent",
            )}
            onClick={() =>
              void window.raftLocal
                .resetAgentSession(agent.id)
                .then(() => window.raftLocal.inspectAgent(agent.id).then(setInspect))
            }
          >
            <RotateCcw className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label={
              expanded
                ? t("退出全宽视图", "Collapse full width")
                : t("展开全宽视图", "Expand full width")
            }
            title={
              expanded
                ? t("收起为右侧分栏", "Collapse to side panel")
                : t("展开为全宽视图", "Expand to full width")
            }
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
          </PanelAction>
          <PanelAction
            aria-label={t("关闭", "Close")}
            title={t("关闭", "Close")}
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </ProfilePanelHeader>

      <Tabs
        value={tab}
        onValueChange={(v) =>
          setTab(v as "profile" | "activity" | "usage" | "workspace" | "jobs")
        }
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-line-seam px-3 py-2">
          <TabsList variant="default">
            <TabsTab value="profile">
              <Bot className="size-3.5" />
              {t("资料", "Profile")}
            </TabsTab>
            <TabsTab value="activity">
              <Activity className="size-3.5" />
              {t("活动", "Activity")}
            </TabsTab>
            <TabsTab value="usage">
              <BarChart3 className="size-3.5" />
              {t("用量", "Usage")}
            </TabsTab>
            <TabsTab value="workspace">
              <FolderOpen className="size-3.5" />
              {t("目录", "Workspace")}
            </TabsTab>
            <TabsTab value="jobs">
              <Play className="size-3.5" />
              {t("进程", "Jobs")}
              {agentProcs.length > 0 ? ` (${String(agentProcs.length)})` : ""}
            </TabsTab>
          </TabsList>
        </div>

        <TabsPanel value="profile" className="min-h-0 flex-1">
          <ProfilePanelBody className="h-full">
            <PanelScrollViewport className="h-full" contentClassName="space-y-5 p-5">
              <div className="flex items-start gap-4">
                <ActorAvatar
                  actorId={agent.id}
                  agents={agents}
                  size="xl"
                  showPresence
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <TextHeading level={3} className="truncate">
                      {agent.name}
                    </TextHeading>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={t("随机更换像素头像", "Reroll pixel avatar")}
                      aria-label={t("随机更换像素头像", "Reroll pixel avatar")}
                      onClick={() => {
                        const [nextSeed] = createPixelAvatarCandidates(agent.handle, 1);
                        if (nextSeed) {
                          void window.raftLocal.updateAgent({
                            id: agent.id,
                            avatarSeed: nextSeed,
                          });
                        }
                      }}
                    >
                      <Dices className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={t("编辑 Agent", "Edit Agent")}
                      aria-label={t("编辑 Agent", "Edit Agent")}
                      onClick={() => setEditingAgentId(agent.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </div>
                  <TextMono size="meta" variant="note">
                    @{agent.handle}
                  </TextMono>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {runtimeIcon ? (
                      <img
                        src={runtimeIcon}
                        alt={runtimeLabel}
                        title={runtimeLabel}
                        className="size-4 shrink-0"
                      />
                    ) : (
                      <Badge variant="information" appearance="soft">
                        {runtimeLabel}
                      </Badge>
                    )}
                    {agent.modelId ?? inspect?.usage.reportedModel ? (
                      <Badge variant="default" appearance="outline">
                        {agent.modelId ?? inspect?.usage.reportedModel}
                      </Badge>
                    ) : null}
                    {agent.status === "working" ? (
                      <Badge variant="busy" appearance="soft">
                        {t("运行中", "Working")}
                      </Badge>
                    ) : agent.status === "error" ? (
                      <Badge variant="danger" appearance="soft">
                        {t("出错", "Error")}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>

              {agent.statusDetail ? (
                <Card>
                  <CardContent className="p-2.5">
                    <TextMono size="meta" variant="danger">
                      {agent.statusDetail}
                    </TextMono>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardContent className="space-y-2.5 p-3.5">
                  <button
                    type="button"
                    className="flex cursor-pointer items-center gap-1 text-left"
                    onClick={() => setTab("activity")}
                  >
                    <TextMono size="meta" variant="note">
                      {t("最近活动", "Recent activity")}
                    </TextMono>
                    <ChevronRight className="size-3.5" />
                  </button>

                  {agentActiveStreams.length > 0 ? (
                    <div className="space-y-1.5">
                      {agentActiveStreams.map((stream) => {
                        const streamChannel = channels.find(
                          (c) => c.id === stream.channelId,
                        );
                        return (
                          <div
                            key={stream.turnId}
                            className="space-y-1 rounded-md border border-line-seam bg-fill-subtle p-2.5"
                          >
                            <div className="flex items-center gap-2">
                              <Badge variant="busy" appearance="soft">
                                {stream.activeToolTitle || t("思考中…", "Thinking…")}
                              </Badge>
                              {streamChannel ? (
                                <TextMono size="meta" variant="note">
                                  {streamChannel.kind === "dm"
                                    ? t("私聊", "DM")
                                    : `#${streamChannel.slug}`}
                                  {stream.threadRootId
                                    ? `:${stream.threadRootId.replace(/^msg_/, "").slice(0, 6)}`
                                    : ""}
                                </TextMono>
                              ) : null}
                            </div>
                            {stream.activeToolDetail ? (
                              <TextMono size="meta" variant="note" className="truncate">
                                {stream.activeToolDetail}
                              </TextMono>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}

                  {recentTurns.length === 0 && agentActiveStreams.length === 0 ? (
                    <TextSans size="small" variant="note">
                      {t(
                        `还没有运行记录，在已加入的频道或私聊中 @${agent.handle} 即可开始工作。`,
                        `No recent turns yet. Mention @${agent.handle} in an invited channel or DM to start.`,
                      )}
                    </TextSans>
                  ) : (
                    <div className="space-y-2">
                      {recentTurns.map((turn) => (
                        <div
                          key={turn.id}
                          className="flex flex-wrap items-baseline gap-2 text-sm"
                        >
                          <TextMono size="meta" variant="note" className="shrink-0">
                            {new Date(turn.startedAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </TextMono>
                          <TextSans size="small" variant="note" className="min-w-0 flex-1">
                            {turn.summaryText}
                          </TextSans>
                          {turn.failed ? (
                            <Badge variant="warning" appearance="soft">
                              {t("运行异常结束", "Ended with an error")}
                            </Badge>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <ProfilePanelSection className="space-y-1.5 border-t border-line-seam pt-4">
                <div className="flex items-center gap-1">
                  <TextMono size="meta" variant="note">
                    {t("职责说明", "Description")}
                  </TextMono>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title={t("编辑描述", "Edit description")}
                    aria-label={t("编辑描述", "Edit description")}
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="size-3" />
                  </Button>
                </div>
                <TextSans size="small" variant={agent.description ? "default" : "note"}>
                  {agent.description || t("暂无描述", "No description")}
                </TextSans>
              </ProfilePanelSection>

              <ProfilePanelSection className="space-y-2 border-t border-line-seam pt-4">
                <TextMono size="meta" variant="note">
                  {t("基本信息", "Info")}
                </TextMono>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>{t("身份", "Role")}</DescriptionTerm>
                    <DescriptionDetails>{t("工作区成员", "Member")}</DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("本机", "Computer")}</DescriptionTerm>
                    <DescriptionDetails>{computerName}</DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("本机状态", "Computer status")}</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <Status
                        presence={runtime?.available ? "online" : "offline"}
                        size="xs"
                      />
                      <span>
                        {runtime?.available
                          ? t("在线", "Online")
                          : t("离线", "Offline")}
                      </span>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("运行时版本", "Runtime version")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">
                        {runtime?.detail ?? t("未知", "Unknown")}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("创建时间", "Created")}</DescriptionTerm>
                    <DescriptionDetails>
                      {new Date(agent.createdAt).toLocaleDateString(
                        isZh ? "zh-CN" : "en-US",
                        {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        },
                      )}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("创建者", "Creator")}</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <ActorAvatar actorId="me" agents={agents} size="2xs" />
                      <span>{t("你", "You")}</span>
                      <TextMono size="meta" variant="note">
                        @me
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                </DescriptionList>
              </ProfilePanelSection>

              <ProfilePanelSection className="space-y-2 border-t border-line-seam pt-4">
                <div className="flex items-center gap-1">
                  <TextMono size="meta" variant="note">
                    {t("运行时配置", "Runtime config")}
                  </TextMono>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title={t("编辑运行时与模型配置", "Edit runtime and model config")}
                    aria-label={t("编辑运行时与模型配置", "Edit runtime and model config")}
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="size-3" />
                  </Button>
                </div>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>{t("运行时", "Runtime")}</DescriptionTerm>
                    <DescriptionDetails>
                      <Badge variant="information" appearance="soft">
                        {runtimeIcon ? (
                          <img
                            src={runtimeIcon}
                            alt=""
                            className="mr-1 inline size-3"
                          />
                        ) : null}
                        {runtimeLabel}
                        <Status
                          presence={runtime?.available ? "online" : "offline"}
                          size="xs"
                          className="ml-1.5 inline-flex"
                        />
                      </Badge>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("模型", "Model")}</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <Sparkles className="size-3.5 shrink-0" />
                      <span>{modelLabel}</span>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("思考强度", "Reasoning")}</DescriptionTerm>
                    <DescriptionDetails>
                      {effortLabel}
                      {agent.serviceTier ? ` · ${agent.serviceTier}` : ""}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("会话隔离", "Sessions")}</DescriptionTerm>
                    <DescriptionDetails className="space-y-1.5">
                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            { id: "none", label: t("不隔离", "No isolation") },
                            { id: "channel", label: t("按频道", "By channel") },
                            { id: "thread", label: t("按话题", "By thread") },
                          ] as const
                        ).map((opt) => {
                          const active = agent.sessionIsolation === opt.id;
                          return (
                            <Button
                              key={opt.id}
                              type="button"
                              size="xs"
                              data-testid={`profile-isolation-${opt.id}`}
                              variant={active ? "accent" : "outline"}
                              onClick={() => {
                                if (active) return;
                                void window.raftLocal
                                  .updateAgent({
                                    id: agent.id,
                                    sessionIsolation: opt.id,
                                  })
                                  .then(() =>
                                    window.raftLocal
                                      .inspectAgent(agent.id)
                                      .then(setInspect),
                                  );
                              }}
                            >
                              {opt.label}
                            </Button>
                          );
                        })}
                      </div>
                      <TextSans size="caption" variant="note">
                        {agent.sessionIsolation === "none"
                          ? t(
                              "全局共享同一会话（跨频道与话题）",
                              "Shared global session across channels & threads",
                            )
                          : agent.sessionIsolation === "thread"
                            ? t(
                                "按话题/任务独立隔离，顶层消息共享频道主会话",
                                "Isolated per thread/task; top-level shares channel session",
                              )
                            : t("按频道独立隔离", "Isolated per channel")}
                      </TextSans>
                      {(inspect?.sessions?.length ?? 0) > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {inspect!.sessions.map((sb) => (
                            <Badge
                              key={sb.scopeKey}
                              variant="default"
                              appearance="outline"
                              className="inline-flex max-w-full items-center gap-1"
                              title={`${sb.scopeKey} (${sb.nativeSessionId})`}
                            >
                              <span className="max-w-44 truncate">
                                {formatSessionBindingLabel(sb, t)}
                              </span>
                              <button
                                type="button"
                                className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
                                title={t("重置此会话", "Reset this session")}
                                onClick={() => {
                                  void window.raftLocal
                                    .resetAgentSession(agent.id, sb.scopeKey)
                                    .then(() =>
                                      window.raftLocal
                                        .inspectAgent(agent.id)
                                        .then(setInspect),
                                    );
                                }}
                              >
                                <RotateCcw className="size-2.5" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("工作目录", "Workspace")}</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <TextMono size="meta" className="break-all">
                        {agent.cwd}
                      </TextMono>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t("在访达中打开工作目录", "Open workspace in Finder")}
                        onClick={() =>
                          void window.raftLocal.openPathInFinder(agent.cwd)
                        }
                      >
                        <ExternalLink className="size-3" />
                      </Button>
                    </DescriptionDetails>
                  </DescriptionItem>
                </DescriptionList>

                <div className="flex flex-wrap gap-2 pt-3">
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="mr-1 size-3.5" />
                    {t("编辑配置", "Edit config")}
                  </Button>
                  <Button
                    variant="danger-outline"
                    size="md"
                    onClick={() => setDeletingAgentId(agent.id)}
                  >
                    <Trash2 className="mr-1 size-3.5" />
                    {t("删除 Agent", "Delete Agent")}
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
                  <EmptyStateTitle>
                    {t(
                      "暂无运行步骤，@提及该 Agent 后实时显示工具调用",
                      "No steps recorded yet. Tool calls stream here live when this Agent runs",
                    )}
                  </EmptyStateTitle>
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

        <TabsPanel value="usage" className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full" contentClassName="space-y-3 p-4">
            <Card>
              <CardContent className="space-y-3 p-4">
                <TextHeading level={4}>
                  {t(
                    "累计 Token 统计（本地 OAR 会话流）",
                    "Cumulative Token Usage (Local OAR Stream)",
                  )}
                </TextHeading>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>{t("输入 Token", "Input tokens")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.inputTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("输出 Token", "Output tokens")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.outputTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("思考 Token", "Reasoning tokens")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.reasoningTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("缓存命中", "Cache read")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.cacheReadTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>{t("缓存写入", "Cache write")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.cacheWriteTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  {(inspect?.usage.contextTokens ?? 0) > 0 ? (
                    <DescriptionItem>
                      <DescriptionTerm>
                        {t("上下文窗口", "Context window")}
                      </DescriptionTerm>
                      <DescriptionDetails>
                        <TextMono size="code">
                          {(inspect?.usage.contextTokens ?? 0).toLocaleString()}
                          {inspect?.usage.contextWindow
                            ? ` / ${inspect.usage.contextWindow.toLocaleString()}`
                            : ""}
                          {inspect?.usage.contextPercent != null
                            ? ` (${String(inspect.usage.contextPercent)}%)`
                            : ""}
                        </TextMono>
                      </DescriptionDetails>
                    </DescriptionItem>
                  ) : null}
                  <DescriptionItem>
                    <DescriptionTerm>{t("当前模型", "Active model")}</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">{modelLabel}</TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                </DescriptionList>
              </CardContent>
            </Card>
          </PanelScrollViewport>
        </TabsPanel>

        <TabsPanel value="workspace" className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full" contentClassName="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line-seam bg-fill-subtle p-3">
              <div className="min-w-0">
                <TextMono size="meta" variant="note">
                  {t("工作目录 (cwd)", "Working directory (cwd)")}
                </TextMono>
                <TextMono size="code" className="truncate">
                  {agent.cwd}
                </TextMono>
              </div>
              <Button
                size="xs"
                variant="outline"
                onClick={() => void window.raftLocal.openPathInFinder(agent.cwd)}
              >
                <ExternalLink className="mr-1 size-3.5" />
                {t("在访达打开", "Open in Finder")}
              </Button>
            </div>

            {(inspect?.workspaceEntries.length ?? 0) === 0 ? (
              <EmptyState className="py-10">
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <FolderOpen className="size-5" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>
                    {t("该工作目录当前为空", "This workspace folder is empty")}
                  </EmptyStateTitle>
                </EmptyStateContent>
              </EmptyState>
            ) : (
              <div className="divide-y divide-line-seam rounded-lg border border-line-seam">
                {inspect?.workspaceEntries.map((ent) => (
                  <div
                    key={ent.name}
                    className="flex items-center justify-between px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {ent.isDirectory ? (
                        <Folder className="size-4 shrink-0" />
                      ) : (
                        <FileText className="size-4 shrink-0" />
                      )}
                      <TextMono size="meta" className="truncate">
                        {ent.name}
                        {ent.isDirectory ? "/" : ""}
                      </TextMono>
                    </div>
                    <TextMono size="meta" variant="note">
                      {ent.isDirectory ? "DIR" : formatCompactBytes(ent.sizeBytes)}
                    </TextMono>
                  </div>
                ))}
              </div>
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
                  <EmptyStateTitle>
                    {t(
                      "暂无后台常驻任务（lraft proc）",
                      "No background jobs running (lraft proc)",
                    )}
                  </EmptyStateTitle>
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
                            {t("停止", "Stop")}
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
  const setEditingChannelId = useWorkspaceStore((s) => s.setEditingChannelId);
  const setDeletingChannelId = useWorkspaceStore((s) => s.setDeletingChannelId);
  const { t } = useI18n();

  const channel = channels.find((c) => c.id === activeChannelId);
  if (!channel) return null;
  const isGeneral = channel.id === "ch_general" || channel.slug === "general";

  const channelDescription =
    channel.description === DEFAULT_GENERAL_ZH_DESC
      ? t(
          DEFAULT_GENERAL_ZH_DESC,
          "Default shared channel for you and your local Agent team",
        )
      : channel.description || t("公共本地频道", "Shared local channel");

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
            <PanelTitle>
              {t("频道详情", "Details")} · #{channel.slug}
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions>
          <PanelAction
            aria-label={t("关闭", "Close")}
            title={t("关闭", "Close")}
            onClick={() => setRightColumn(null)}
          >
            <X className="size-4" />
          </PanelAction>
        </PanelActions>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="space-y-4 p-4">
          <div className="space-y-2">
            <TextHeading level={4}>#{channel.slug}</TextHeading>
            <TextSans size="small" variant="note">
              {channelDescription}
            </TextSans>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="xs"
                variant="outline"
                onClick={() => setEditingChannelId(channel.id)}
              >
                <Pencil className="mr-1 size-3.5" />
                {t("编辑频道", "Edit channel")}
              </Button>
              {!isGeneral ? (
                <Button
                  size="xs"
                  variant="danger-outline"
                  onClick={() => setDeletingChannelId(channel.id)}
                >
                  <Trash2 className="mr-1 size-3.5" />
                  {t("删除频道", "Delete channel")}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <TextMono size="meta" variant="note">
              {t("频道内的 Agent 成员", "Channel Agent members")}
            </TextMono>

            {agents.length === 0 ? (
              <TextSans size="small" variant="note">
                {t("还没有创建本地 Agent", "No local Agents created yet")}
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
