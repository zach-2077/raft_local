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
  ChatMessage,
  TaskStatus,
} from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";
import { ChatComposer } from "./ChatComposer";
import { MarkdownView } from "./MarkdownView";
import { MessageStream } from "./MessageStream";
import { useWorkspaceStore } from "../store/workspace";

const ARTIFACT_PORTHOLE_CONFIG = presets.artifact({
  egress: LIBRARY_CDNS,
});

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_IDS: string[] = [];
const EMPTY_STEPS: AgentActivityStep[] = [];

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
    (s) => s.threadMessagesByRoot[rootMessageId] ?? EMPTY_MESSAGES,
  );
  const allLiveStreams = useWorkspaceStore((s) => s.liveStreams);
  const workingIds = useWorkspaceStore((s) =>
    s.activeChannelId ? (s.workingByChannel[s.activeChannelId] ?? EMPTY_IDS) : EMPTY_IDS,
  );
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);

  const rootMsg = threadMessages[0] ?? null;
  const replies = threadMessages.slice(1);
  const threadStreams = allLiveStreams.filter(
    (st) => st.threadRootId === rootMessageId && st.taskId === null,
  );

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

          {replies.length > 0 || threadStreams.length > 0 ? (
            <MessageStream
              messages={replies}
              agents={agents}
              liveStreams={threadStreams}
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
  const taskMessages = useWorkspaceStore(
    (s) => s.taskMessagesByTask[taskId] ?? EMPTY_MESSAGES,
  );
  const allLiveStreams = useWorkspaceStore((s) => s.liveStreams);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);

  const task = tasks.find((t) => t.id === taskId);
  const [editingTask, setEditingTask] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");

  useEffect(() => {
    if (task) {
      setEditTitle(task.title);
      setEditDesc(task.description);
    }
  }, [task?.id, task?.title, task?.description]);

  if (!task) return null;

  const taskStreams = allLiveStreams.filter((st) => st.taskId === task.id);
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
            aria-label="编辑任务"
            title="编辑任务标题与描述"
            onClick={() => setEditingTask((v) => !v)}
          >
            <Pencil className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="删除任务"
            title="删除任务"
            onClick={() => {
              void window.raftLocal.deleteTask(task.id).then(() => {
                setRightColumn({ kind: "channel_tasks" });
              });
            }}
          >
            <Trash2 className="size-4" />
          </PanelAction>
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

        {editingTask ? (
          <div className="space-y-2 pt-1">
            <Input
              placeholder="任务标题"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
            <Textarea
              rows={3}
              placeholder="详细描述（支持 Markdown）"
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
                      taskId: task.id,
                      title: editTitle,
                      description: editDesc,
                    })
                    .then(() => setEditingTask(false));
                }}
              >
                保存任务
              </Button>
              <Button
                size="xs"
                variant="outline"
                onClick={() => setEditingTask(false)}
              >
                取消
              </Button>
            </div>
          </div>
        ) : task.description ? (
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
            liveStreams={taskStreams}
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
          onSend={async (bodyMd, _asTask, attachments) => {
            await window.raftLocal.sendMessage({
              channelId: task.channelId,
              taskId: task.id,
              bodyMd,
              attachments,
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
            aria-label="在线编辑新版本"
            title="在线编辑并保存新版本"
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
            aria-label="删除产物"
            title="删除该产物"
            onClick={() => {
              void window.raftLocal.deleteArtifact(detail.id).then(() => {
                setRightColumn(null);
              });
            }}
          >
            <Trash2 className="size-4" />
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
        {viewMode === "edit" ? (
          <PanelScrollViewport className="h-full" contentClassName="space-y-3 p-4">
            <Input
              placeholder="产物标题"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
            />
            <Textarea
              rows={14}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
            />
            <Input
              placeholder="版本变更备注（可选）"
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
                保存为 v{detail.currentVersion + 1}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode("preview")}
              >
                取消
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

interface TurnSummaryEntry {
  id: string;
  startedAt: number;
  toolCount: number;
  summaryText: string;
  failed: boolean;
}

function summarizeRecentTurns(steps: readonly AgentActivityStep[]): TurnSummaryEntry[] {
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
        ? `ran ${String(toolCount)} tool${toolCount > 1 ? "s" : ""} (${uniqueTools.join(", ")})`
        : current.endDetail && current.endDetail !== "done"
          ? current.endDetail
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

  const agent = agents.find((a) => a.id === agentId);
  const [tab, setTab] = useState<"profile" | "activity" | "usage" | "workspace" | "jobs">(
    "profile",
  );
  const [inspect, setInspect] = useState<AgentInspectInfo | null>(null);

  useEffect(() => {
    if (!agentId) return;
    void window.raftLocal.inspectAgent(agentId).then(setInspect);
  }, [agentId, steps.length, tab]);

  if (!agent) return null;

  const runtime = runtimes.find((r) => r.id === agent.runtimeId) ?? null;
  const runtimeLabel = runtime?.label ?? agent.runtimeId;
  const runtimeIcon = runtime
    ? resolvedMode === "dark"
      ? runtime.iconDark
      : runtime.iconLight
    : undefined;

  const activeStream = liveStreams.find((s) => s.agentId === agent.id) ?? null;
  const activeStreamChannel = activeStream
    ? channels.find((c) => c.id === activeStream.channelId)
    : null;
  const recentTurns = summarizeRecentTurns(steps);
  const agentProcs = procs.filter((p) => p.agentId === agent.id);
  const effortLabel = agent.effort
    ? agent.effort.charAt(0).toUpperCase() + agent.effort.slice(1)
    : "Default";
  const modelLabel =
    agent.modelId ?? inspect?.usage.reportedModel ?? "Default (CLI)";

  return (
    <ProfilePanel className="flex h-full flex-col border-l border-line-seam">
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
            aria-label="发私信"
            title="打开 1:1 私聊"
            onClick={() => {
              void window.raftLocal.openDm(agent.id).then((dm) => {
                void selectChannel(dm.id);
              });
            }}
          >
            <MessageSquare className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="停止 Agent"
            title="停止当前回合"
            disabled={agent.status !== "working"}
            onClick={() => void window.raftLocal.stopAgent(agent.id)}
          >
            <Square className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label="重置会话"
            title="重置原生会话上下文"
            onClick={() => void window.raftLocal.resetAgentSession(agent.id)}
          >
            <RotateCcw className="size-4" />
          </PanelAction>
          <PanelAction
            aria-label={expanded ? "退出全宽视图" : "展开全宽视图"}
            title={expanded ? "收起为右侧分栏" : "展开为全宽视图"}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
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
        onValueChange={(v) =>
          setTab(v as "profile" | "activity" | "usage" | "workspace" | "jobs")
        }
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-line-seam px-3 py-2">
          <TabsList variant="default">
            <TabsTab value="profile">
              <Bot className="size-3.5" />
              Profile
            </TabsTab>
            <TabsTab value="activity">
              <Activity className="size-3.5" />
              Activity
            </TabsTab>
            <TabsTab value="usage">
              <BarChart3 className="size-3.5" />
              Usage
            </TabsTab>
            <TabsTab value="workspace">
              <FolderOpen className="size-3.5" />
              Workspace
            </TabsTab>
            <TabsTab value="jobs">
              <Play className="size-3.5" />
              Jobs{agentProcs.length > 0 ? ` (${String(agentProcs.length)})` : ""}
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
                      title="编辑 Agent"
                      aria-label="编辑 Agent"
                      onClick={() => setEditingAgentId(agent.id)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </div>
                  <TextMono size="meta" variant="note">
                    @{agent.handle}
                  </TextMono>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant="default" appearance="soft">
                      Agent
                    </Badge>
                    <Badge variant="information" appearance="soft">
                      {runtimeIcon ? (
                        <img
                          src={runtimeIcon}
                          alt=""
                          className="mr-1 inline size-3"
                        />
                      ) : null}
                      {runtimeLabel}
                    </Badge>
                    {agent.status === "working" ? (
                      <Badge variant="busy" appearance="soft">
                        Working
                      </Badge>
                    ) : agent.status === "error" ? (
                      <Badge variant="danger" appearance="soft">
                        Error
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
                      Recent activity
                    </TextMono>
                    <ChevronRight className="size-3.5" />
                  </button>

                  {activeStream ? (
                    <div className="space-y-1 rounded-md border border-line-seam bg-fill-subtle p-2.5">
                      <div className="flex items-center gap-2">
                        <Badge variant="busy" appearance="soft">
                          {activeStream.activeToolTitle || "Thinking…"}
                        </Badge>
                        {activeStreamChannel ? (
                          <TextMono size="meta" variant="note">
                            #{activeStreamChannel.slug}
                          </TextMono>
                        ) : null}
                      </div>
                      {activeStream.activeToolDetail ? (
                        <TextMono size="meta" variant="note" className="truncate">
                          {activeStream.activeToolDetail}
                        </TextMono>
                      ) : null}
                    </div>
                  ) : null}

                  {recentTurns.length === 0 && !activeStream ? (
                    <TextSans size="small" variant="note">
                      还没有运行记录，在频道或私聊中 @{agent.handle} 即可开始工作。
                    </TextSans>
                  ) : (
                    <div className="space-y-2">
                      {recentTurns.map((t) => (
                        <div
                          key={t.id}
                          className="flex flex-wrap items-baseline gap-2 text-sm"
                        >
                          <TextMono size="meta" variant="note" className="shrink-0">
                            {new Date(t.startedAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </TextMono>
                          <TextSans size="small" variant="note" className="min-w-0 flex-1">
                            {t.summaryText}
                          </TextSans>
                          {t.failed ? (
                            <Badge variant="warning" appearance="soft">
                              Ended with an error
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
                    Description
                  </TextMono>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="编辑描述"
                    aria-label="编辑描述"
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="size-3" />
                  </Button>
                </div>
                <TextSans size="small" variant={agent.description ? "default" : "note"}>
                  {agent.description || "No description"}
                </TextSans>
              </ProfilePanelSection>

              <ProfilePanelSection className="space-y-2 border-t border-line-seam pt-4">
                <TextMono size="meta" variant="note">
                  Info
                </TextMono>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>Role</DescriptionTerm>
                    <DescriptionDetails>Member</DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Computer</DescriptionTerm>
                    <DescriptionDetails>{computerName}</DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Computer status</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <Status
                        presence={runtime?.available ? "online" : "offline"}
                        size="xs"
                      />
                      <span>{runtime?.available ? "Online" : "Offline"}</span>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Runtime version</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="meta">{runtime?.detail ?? "Unknown"}</TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Created</DescriptionTerm>
                    <DescriptionDetails>
                      {new Date(agent.createdAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Creator</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <ActorAvatar actorId="me" agents={agents} size="2xs" />
                      <span>You</span>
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
                    Runtime config
                  </TextMono>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="编辑运行时与模型配置"
                    aria-label="编辑运行时与模型配置"
                    onClick={() => setEditingAgentId(agent.id)}
                  >
                    <Pencil className="size-3" />
                  </Button>
                </div>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>Runtime</DescriptionTerm>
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
                    <DescriptionTerm>Model</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <Sparkles className="size-3.5 shrink-0" />
                      <span>{modelLabel}</span>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Reasoning</DescriptionTerm>
                    <DescriptionDetails>
                      {effortLabel}
                      {agent.serviceTier ? ` · ${agent.serviceTier}` : ""}
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Workspace</DescriptionTerm>
                    <DescriptionDetails className="flex items-center gap-1.5">
                      <TextMono size="meta" className="break-all">
                        {agent.cwd}
                      </TextMono>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="在访达中打开工作目录"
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

        <TabsPanel value="usage" className="min-h-0 flex-1">
          <PanelScrollViewport className="h-full" contentClassName="space-y-3 p-4">
            <Card>
              <CardContent className="space-y-3 p-4">
                <TextHeading level={4}>累计 Token 统计（本地 OAR 会话流）</TextHeading>
                <DescriptionList>
                  <DescriptionItem>
                    <DescriptionTerm>Input tokens</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.inputTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Output tokens</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.outputTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Reasoning tokens</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.reasoningTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Cache read</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.cacheReadTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Cache write</DescriptionTerm>
                    <DescriptionDetails>
                      <TextMono size="code">
                        {(inspect?.usage.cacheWriteTokens ?? 0).toLocaleString()}
                      </TextMono>
                    </DescriptionDetails>
                  </DescriptionItem>
                  <DescriptionItem>
                    <DescriptionTerm>Active model</DescriptionTerm>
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
                  工作目录 (cwd)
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
                在访达打开
              </Button>
            </div>

            {(inspect?.workspaceEntries.length ?? 0) === 0 ? (
              <EmptyState className="py-10">
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <FolderOpen className="size-5" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>该工作目录当前为空</EmptyStateTitle>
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
  const setEditingChannelId = useWorkspaceStore((s) => s.setEditingChannelId);
  const setDeletingChannelId = useWorkspaceStore((s) => s.setDeletingChannelId);

  const channel = channels.find((c) => c.id === activeChannelId);
  if (!channel) return null;
  const isGeneral = channel.id === "ch_general" || channel.slug === "general";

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
          <div className="space-y-2">
            <TextHeading level={4}>#{channel.slug}</TextHeading>
            <TextSans size="small" variant="note">
              {channel.description || "公共本地频道"}
            </TextSans>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="xs"
                variant="outline"
                onClick={() => setEditingChannelId(channel.id)}
              >
                <Pencil className="mr-1 size-3.5" />
                编辑频道
              </Button>
              {!isGeneral ? (
                <Button
                  size="xs"
                  variant="danger-outline"
                  onClick={() => setDeletingChannelId(channel.id)}
                >
                  <Trash2 className="mr-1 size-3.5" />
                  删除频道
                </Button>
              ) : null}
            </div>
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
