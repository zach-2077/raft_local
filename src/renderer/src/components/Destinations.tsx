import { useCallback, useEffect, useState } from "react";
import {
  ActivityInboxControls,
  ActivityInboxPanel,
  ActivityInboxViewport,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  EmptyStateActions,
  EmptyStateContent,
  EmptyStateIcon,
  EmptyStateTitle,
  Field,
  FieldLabel,
  InboxItem,
  InboxItemContent,
  InboxItemHeading,
  InboxItemLeading,
  InboxItemMessage,
  InboxItemSender,
  InboxItemTimestamp,
  InboxItemTitle,
  InboxItemTrailing,
  InboxItemTrigger,
  Input,
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelHeaderContent,
  PanelHeading,
  PanelScrollViewport,
  PanelTitle,
  SegmentedControl,
  SegmentedControlCount,
  SegmentedControlItem,
  SegmentedControlLabel,
  Spinner,
  Status,
  TaskBoardColumn,
  TaskBoardColumnBadge,
  TaskBoardColumnChevron,
  TaskBoardColumnCount,
  TaskBoardColumnEmpty,
  TaskBoardColumnEmptyIdle,
  TaskBoardColumnHeading,
  TaskBoardColumnItems,
  TaskBoardColumnPanel,
  TaskBoardColumnTrigger,
  TaskBoardRoot,
  TaskCard,
  TaskCardBody,
  TaskCardChannel,
  TaskCardMeta,
  TaskCardNumber,
  TaskCardRow,
  TaskCardStatus,
  TaskCardSubtitle,
  TaskCardTitle,
  TaskDndProvider,
  TaskDragOverlay,
  TaskDraggable,
  TaskDropPlaceholder,
  TaskDropZone,
  TasksPanelRoot,
  TasksPanelToolbar,
  TasksPanelToolbarGroup,
  TasksPanelViewport,
  TextHeading,
  TextMono,
  TextSans,
  useTheme,
  type ThemeMode,
} from "@botiverse/raft-ui";
import {
  Activity,
  AtSign,
  Bot,
  Check,
  CheckCheck,
  Cpu,
  Dices,
  ExternalLink,
  FileCode2,
  ListTodo,
  LogIn,
  MessageSquare,
  MessageSquareReply,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  ActivityFeedEntry,
  RuntimeAuthStatusInfo,
  RuntimeAvailability,
  TaskStatus,
  UiLanguage,
} from "@shared/models";
import { createPixelAvatarCandidates } from "@shared/pixel-avatar";
import {
  filterTasksByAssignee,
  resolveTaskAssigneeFilter,
  summarizeTaskAssigneeCounts,
  type TaskAssigneeFilter,
} from "@shared/task-filters";
import { ActorAvatar } from "./ActorAvatar";
import { useRuntimeSignIn } from "./RuntimeConfigFields";
import { useI18n } from "../i18n";
import { useWorkspaceStore } from "../store/workspace";

function formatActivityTitle(entry: ActivityFeedEntry, isZh: boolean): string {
  if (isZh) return entry.title;
  switch (entry.kind) {
    case "loop_paused":
      return `#${entry.channelSlug} · Agent loop paused`;
    case "mention":
      return entry.channelSlug.startsWith("dm-")
        ? entry.channelName
        : `#${entry.channelSlug} · Mentioned you`;
    case "thread_reply":
      return `#${entry.channelSlug} · Thread reply`;
    case "dm":
    case "artifact_update":
    case "task_assigned":
      return entry.title;
  }
}

function cleanActivityPreview(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function renderActivityKindIcon(kind: ActivityFeedEntry["kind"]) {
  switch (kind) {
    case "thread_reply":
      return <MessageSquareReply />;
    case "mention":
      return <AtSign />;
    case "artifact_update":
      return <FileCode2 />;
    case "task_assigned":
      return <ListTodo />;
    case "loop_paused":
      return <ShieldAlert />;
    case "dm":
    default:
      return <MessageSquare />;
  }
}

export function ActivityDestination() {
  const activityFeed = useWorkspaceStore((s) => s.activityFeed);
  const agents = useWorkspaceStore((s) => s.agents);
  const artifacts = useWorkspaceStore((s) => s.artifacts);
  const userName = useWorkspaceStore((s) => s.preferences.userName);
  const refreshActivity = useWorkspaceStore((s) => s.refreshActivity);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openThread = useWorkspaceStore((s) => s.openThread);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const { isZh, t } = useI18n();

  useEffect(() => {
    void refreshActivity();
  }, [refreshActivity]);

  const unreadCount = activityFeed.filter((x) => x.unread).length;
  const items =
    filter === "unread" ? activityFeed.filter((e) => e.unread) : activityFeed;

  return (
    <ActivityInboxPanel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>{t("动态", "Activity")}</span>
              <TextMono size="meta" variant="note">
                {t(`${String(unreadCount)} 未读`, `${String(unreadCount)} unread`)}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions className="app-no-drag">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              void window.raftLocal.markAllActivityRead().then(() => refreshActivity());
            }}
          >
            <CheckCheck className="size-3.5" />
            {t("全部标为已读", "Mark all as read")}
          </Button>
        </PanelActions>
      </PanelHeader>

      <ActivityInboxControls className="flex items-center justify-between border-b border-line-seam px-4 py-2">
        <SegmentedControl
          value={filter}
          onValueChange={(v) => setFilter(v as "all" | "unread")}
        >
          <SegmentedControlItem value="all">
            <SegmentedControlLabel>
              {t(`全部 (${String(activityFeed.length)})`, `All (${String(activityFeed.length)})`)}
            </SegmentedControlLabel>
          </SegmentedControlItem>
          <SegmentedControlItem value="unread">
            <SegmentedControlLabel>
              {t(`未读 (${String(unreadCount)})`, `Unread (${String(unreadCount)})`)}
            </SegmentedControlLabel>
          </SegmentedControlItem>
        </SegmentedControl>
      </ActivityInboxControls>

      <ActivityInboxViewport className="min-h-0 flex-1">
        {items.length === 0 ? (
          <EmptyState className="py-16">
            <EmptyStateContent>
              <EmptyStateIcon>
                <Activity className="size-6" />
              </EmptyStateIcon>
              <EmptyStateTitle>
                {t("没有待处理的动态", "No pending activity")}
              </EmptyStateTitle>
            </EmptyStateContent>
          </EmptyState>
        ) : (
          items.map((entry) => {
            const ag = agents.find(
              (a) => a.id === entry.authorId || a.handle === entry.authorId,
            );
            const authorLabel =
              entry.authorId === "me"
                ? userName.trim() || t("你", "You")
                : (ag?.name ?? entry.authorId);

            return (
              <InboxItem
                key={entry.id}
                data-unread={entry.unread ? "true" : undefined}
              >
                <InboxItemTrigger
                  onClick={() => {
                    void selectChannel(entry.channelId).then(() => {
                      if (
                        entry.artifactId &&
                        artifacts.some((a) => a.id === entry.artifactId)
                      ) {
                        void openArtifact(entry.artifactId);
                      } else if (entry.threadRootId) {
                        void openThread(entry.threadRootId);
                      }
                    });
                  }}
                />
                <InboxItemLeading>
                  <ActorAvatar actorId={entry.authorId} agents={agents} size="md" />
                </InboxItemLeading>
                <InboxItemContent>
                  <InboxItemHeading>
                    <InboxItemTitle>
                      {renderActivityKindIcon(entry.kind)}
                      <span>{formatActivityTitle(entry, isZh)}</span>
                    </InboxItemTitle>
                  </InboxItemHeading>
                  <InboxItemMessage>
                    <InboxItemSender>{authorLabel}: </InboxItemSender>
                    {cleanActivityPreview(entry.preview)}
                  </InboxItemMessage>
                </InboxItemContent>
                <InboxItemTrailing>
                  <InboxItemTimestamp>
                    {new Date(entry.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </InboxItemTimestamp>
                </InboxItemTrailing>
              </InboxItem>
            );
          })
        )}
      </ActivityInboxViewport>
    </ActivityInboxPanel>
  );
}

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

function stripMarkdownPreview(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)[#>*+-]+\s+/gm, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function TasksDestination() {
  const tasks = useWorkspaceStore((s) => s.tasks);
  const agents = useWorkspaceStore((s) => s.agents);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const setCreateTaskOpen = useWorkspaceStore((s) => s.setCreateTaskOpen);
  const { t } = useI18n();

  const [assigneeFilter, setAssigneeFilter] = useState<TaskAssigneeFilter>("all");
  const [view, setView] = useState<"list" | "board">("board");
  const [collapsedColumns, setCollapsedColumns] = useState<
    Partial<Record<TaskStatus, boolean>>
  >({});
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);

  const boardColumns: Array<{ id: TaskStatus; label: string }> = [
    { id: "backlog", label: t("待规划", "Backlog") },
    { id: "todo", label: t("待办", "Todo") },
    { id: "in_progress", label: t("进行中", "In progress") },
    { id: "in_review", label: t("审核中", "In review") },
    { id: "done", label: t("已完成", "Done") },
    { id: "closed", label: t("已关闭", "Closed") },
  ];

  const agentIds = agents.map((a) => a.id);
  const effectiveFilter = resolveTaskAssigneeFilter(assigneeFilter, agentIds);
  const counts = summarizeTaskAssigneeCounts(tasks, agentIds);
  const filtered = filterTasksByAssignee(tasks, effectiveFilter, agentIds);

  const draggingTask = draggingTaskId
    ? (filtered.find((item) => item.id === draggingTaskId) ?? null)
    : null;

  const openTaskInContext = async (taskId: string, channelId: string) => {
    await selectChannel(channelId);
    await openTaskDetail(taskId);
  };

  const renderAssigneeBadges = (assigneeIds: string[]) =>
    assigneeIds.map((aid) => {
      if (aid === "me") {
        return (
          <Badge key={aid} variant="you" appearance="soft">
            {t("你", "You")}
          </Badge>
        );
      }
      const ag = agents.find((a) => a.id === aid);
      return ag ? (
        <Badge key={aid} variant="information" appearance="soft">
          @{ag.handle}
        </Badge>
      ) : null;
    });

  const renderBoardTaskCard = (item: (typeof filtered)[number], isOverlay = false) => {
    const cleanDesc = item.description ? stripMarkdownPreview(item.description) : "";
    const showSubtitle =
      Boolean(cleanDesc) && cleanDesc.toLowerCase() !== item.title.trim().toLowerCase();

    return (
      <TaskCard
        data-testid={`board-task-card-${item.id}`}
        className={isOverlay ? "" : "cursor-pointer"}
        onClick={
          isOverlay
            ? undefined
            : () => {
                void openTaskInContext(item.id, item.channelId);
              }
        }
      >
        <TaskCardRow>
          <TaskCardStatus status={toRaftUiTaskStatus(item.status)} />
          <TaskCardBody>
            <TaskCardMeta>
              <TaskCardChannel>#{item.channelSlug}</TaskCardChannel>
              <TaskCardNumber>#{item.number}</TaskCardNumber>
            </TaskCardMeta>
            <TaskCardTitle>{item.title}</TaskCardTitle>
            {showSubtitle ? <TaskCardSubtitle>{cleanDesc}</TaskCardSubtitle> : null}
            {item.assigneeIds.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {renderAssigneeBadges(item.assigneeIds)}
              </div>
            ) : null}
          </TaskCardBody>
        </TaskCardRow>
      </TaskCard>
    );
  };

  return (
    <TasksPanelRoot className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>{t("任务", "Tasks")}</span>
              <TextMono size="meta" variant="note">
                {filtered.length}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions className="app-no-drag">
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="mr-1 size-3.5" />
            {t("新建任务", "New task")}
          </Button>
        </PanelActions>
      </PanelHeader>

      <TasksPanelToolbar className="flex items-center justify-between gap-3 border-b border-line-seam px-4 py-2">
        <TasksPanelToolbarGroup className="min-w-0 flex-1">
          <SegmentedControl
            value={effectiveFilter}
            onValueChange={(v) => {
              if (v) setAssigneeFilter(v);
            }}
          >
            <SegmentedControlItem value="all" data-testid="task-filter-all">
              <SegmentedControlLabel>{t("全部", "All")}</SegmentedControlLabel>
              <SegmentedControlCount>{counts.all}</SegmentedControlCount>
            </SegmentedControlItem>
            <SegmentedControlItem value="me" data-testid="task-filter-me">
              <SegmentedControlLabel>{t("我的", "Mine")}</SegmentedControlLabel>
              <SegmentedControlCount>{counts.me}</SegmentedControlCount>
            </SegmentedControlItem>
            <SegmentedControlItem value="unassigned" data-testid="task-filter-unassigned">
              <SegmentedControlLabel>{t("未指派", "Unassigned")}</SegmentedControlLabel>
              <SegmentedControlCount>{counts.unassigned}</SegmentedControlCount>
            </SegmentedControlItem>
            {agents.map((ag) => (
              <SegmentedControlItem
                key={ag.id}
                value={ag.id}
                data-testid={`task-filter-agent-${ag.handle}`}
              >
                <ActorAvatar actorId={ag.id} agents={agents} size="2xs" />
                <SegmentedControlLabel>@{ag.handle}</SegmentedControlLabel>
                <SegmentedControlCount>
                  {counts.byAgentId.get(ag.id) ?? 0}
                </SegmentedControlCount>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </TasksPanelToolbarGroup>

        <TasksPanelToolbarGroup className="shrink-0">
          <SegmentedControl
            value={view}
            onValueChange={(v) => setView(v as "list" | "board")}
          >
            <SegmentedControlItem value="board">
              <SegmentedControlLabel>{t("看板", "Board")}</SegmentedControlLabel>
            </SegmentedControlItem>
            <SegmentedControlItem value="list">
              <SegmentedControlLabel>{t("列表", "List")}</SegmentedControlLabel>
            </SegmentedControlItem>
          </SegmentedControl>
        </TasksPanelToolbarGroup>
      </TasksPanelToolbar>

      <TasksPanelViewport
        className="min-h-0 flex-1"
        orientation={filtered.length > 0 && view === "board" ? "both" : "vertical"}
        contentClassName={
          filtered.length === 0 ? "" : view === "board" ? "p-4" : "space-y-2 p-4"
        }
      >
        {filtered.length === 0 ? (
          <EmptyState className="py-20">
            <EmptyStateContent>
              <EmptyStateIcon>
                <ListTodo className="size-6" />
              </EmptyStateIcon>
              <EmptyStateTitle>
                {tasks.length === 0
                  ? t("暂无任务", "No tasks yet")
                  : t("当前筛选条件下没有任务", "No tasks match this filter")}
              </EmptyStateTitle>
              <EmptyStateActions>
                {tasks.length > 0 && effectiveFilter !== "all" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAssigneeFilter("all")}
                  >
                    {t(
                      `显示全部 (${String(counts.all)})`,
                      `Show all (${String(counts.all)})`,
                    )}
                  </Button>
                ) : null}
                <Button variant="primary" size="sm" onClick={() => setCreateTaskOpen(true)}>
                  {tasks.length === 0
                    ? t("新建第一个任务", "Create first task")
                    : t("新建任务", "New task")}
                </Button>
              </EmptyStateActions>
            </EmptyStateContent>
          </EmptyState>
        ) : view === "board" ? (
          <TaskDndProvider
            isDropAllowed={(activeId, _overId, overData) => {
              const targetStatus = overData?.["status"] as TaskStatus | undefined;
              if (!targetStatus) return false;
              const activeTask = filtered.find((item) => item.id === String(activeId));
              return Boolean(activeTask && activeTask.status !== targetStatus);
            }}
            onDragStart={(ev) => setDraggingTaskId(String(ev.active.id))}
            onDragEnd={() => setDraggingTaskId(null)}
            onDragCancel={() => setDraggingTaskId(null)}
            onMove={async ({ activeId, overData }) => {
              const nextStatus = overData?.["status"] as TaskStatus | undefined;
              if (!nextStatus) return;
              await window.raftLocal.updateTask({
                taskId: String(activeId),
                status: nextStatus,
              });
            }}
          >
            <TaskBoardRoot className="w-full gap-3">
              {boardColumns.map((col) => {
                const colTasks = filtered.filter((item) => item.status === col.id);
                const isCollapsed = Boolean(collapsedColumns[col.id]);
                const dropZoneId = `col:${col.id}`;

                return (
                  <TaskBoardColumn
                    key={col.id}
                    open={!isCollapsed}
                    onOpenChange={(nextOpen) =>
                      setCollapsedColumns((prev) => ({
                        ...prev,
                        [col.id]: !nextOpen,
                      }))
                    }
                    data-testid={`task-board-column-${col.id}`}
                    data-drop-collapsed={isCollapsed ? "true" : undefined}
                    className="w-[248px] rounded-lg border border-line-seam bg-fill-subtle p-2.5"
                    render={<TaskDropZone id={dropZoneId} data={{ status: col.id }} />}
                  >
                    <TaskBoardColumnTrigger className="px-1">
                      <TaskBoardColumnHeading>
                        <TaskBoardColumnBadge status={toRaftUiTaskStatus(col.id)}>
                          {col.label}
                        </TaskBoardColumnBadge>
                        <TaskBoardColumnCount>{colTasks.length}</TaskBoardColumnCount>
                      </TaskBoardColumnHeading>
                      <TaskBoardColumnChevron />
                    </TaskBoardColumnTrigger>

                    <TaskBoardColumnPanel>
                      {colTasks.length === 0 ? (
                        <>
                          <TaskBoardColumnEmpty className="bg-layer-canvas/50">
                            <TaskBoardColumnEmptyIdle>
                              {t("暂无任务", "No tasks")}
                            </TaskBoardColumnEmptyIdle>
                          </TaskBoardColumnEmpty>
                          <TaskDropPlaceholder id={dropZoneId} />
                        </>
                      ) : (
                        <TaskBoardColumnItems>
                          {colTasks.map((item) => (
                            <TaskDraggable key={item.id} id={item.id}>
                              {renderBoardTaskCard(item, false)}
                            </TaskDraggable>
                          ))}
                          <TaskDropPlaceholder id={dropZoneId} />
                        </TaskBoardColumnItems>
                      )}
                    </TaskBoardColumnPanel>
                  </TaskBoardColumn>
                );
              })}
            </TaskBoardRoot>

            <TaskDragOverlay>
              {draggingTask ? renderBoardTaskCard(draggingTask, true) : null}
            </TaskDragOverlay>
          </TaskDndProvider>
        ) : (
          filtered.map((item) => {
            const cleanDesc = item.description ? stripMarkdownPreview(item.description) : "";
            const showSubtitle =
              Boolean(cleanDesc) &&
              cleanDesc.toLowerCase() !== item.title.trim().toLowerCase();

            return (
              <TaskCard
                key={item.id}
                className="cursor-pointer"
                onClick={() => void openTaskInContext(item.id, item.channelId)}
              >
                <TaskCardRow>
                  <TaskCardStatus status={toRaftUiTaskStatus(item.status)} />
                  <TaskCardBody>
                    <TaskCardMeta className="flex flex-wrap items-center gap-2">
                      <TaskCardChannel>#{item.channelSlug}</TaskCardChannel>
                      <TaskCardNumber>#{item.number}</TaskCardNumber>
                      <Badge variant="default" appearance="outline">
                        {formatTaskStatusLabel(item.status, t)}
                      </Badge>
                      {renderAssigneeBadges(item.assigneeIds)}
                    </TaskCardMeta>
                    <TaskCardTitle>{item.title}</TaskCardTitle>
                    {showSubtitle ? <TaskCardSubtitle>{cleanDesc}</TaskCardSubtitle> : null}
                  </TaskCardBody>
                </TaskCardRow>
              </TaskCard>
            );
          })
        )}
      </TasksPanelViewport>
    </TasksPanelRoot>
  );
}

export function ArtifactsDestination() {
  const artifacts = useWorkspaceStore((s) => s.artifacts);
  const agents = useWorkspaceStore((s) => s.agents);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const setDeletingArtifactId = useWorkspaceStore((s) => s.setDeletingArtifactId);
  const { t } = useI18n();

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>{t("协作产物", "Artifacts")}</span>
              <TextMono size="meta" variant="note">
                {artifacts.length}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="grid grid-cols-2 gap-3 p-4">
          {artifacts.length === 0 ? (
            <div className="col-span-2 py-20">
              <EmptyState>
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <FileCode2 className="size-6" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>
                    {t(
                      "还没有本地协作产物。Agent 执行 lraft artifact publish 或点击频道右上角新建即可在此汇总",
                      "No local artifacts yet. Artifacts published via lraft artifact publish or the channel header appear here",
                    )}
                  </EmptyStateTitle>
                </EmptyStateContent>
              </EmptyState>
            </div>
          ) : (
            artifacts.map((art) => {
              const author =
                art.createdBy === "me"
                  ? t("你", "You")
                  : `@${agents.find((a) => a.id === art.createdBy)?.handle ?? art.createdBy}`;
              return (
                <Card
                  key={art.id}
                  data-testid={`artifact-card-${art.id}`}
                  className="cursor-pointer transition-colors hover:bg-fill-subtle"
                  onClick={() => {
                    void selectChannel(art.channelId).then(() => {
                      void openArtifact(art.id);
                    });
                  }}
                >
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate">{art.title}</span>
                      <Badge variant="accent" appearance="soft" className="shrink-0">
                        v{art.currentVersion}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Badge variant="default" appearance="outline" className="shrink-0">
                          {art.kind.toUpperCase()}
                        </Badge>
                        <TextMono size="meta" variant="note" className="truncate">
                          #{art.channelSlug} · {author}
                        </TextMono>
                      </div>
                      <TextMono size="meta" variant="note" className="shrink-0">
                        {new Date(art.updatedAt).toLocaleDateString()}
                      </TextMono>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          void selectChannel(art.channelId).then(() => {
                            void openArtifact(art.id);
                          });
                        }}
                      >
                        {t("打开预览", "Open preview")}
                      </Button>
                      <Button
                        size="xs"
                        variant="danger-outline"
                        data-testid={`delete-artifact-${art.id}`}
                        aria-label={t(`删除产物 ${art.title}`, `Delete artifact ${art.title}`)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingArtifactId(art.id);
                        }}
                      >
                        <Trash2 className="mr-1 size-3.5" />
                        {t("删除", "Delete")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}

function RuntimeStatusCard({
  rt,
  auth,
  refreshing,
  resolvedMode,
  onSignedIn,
}: {
  rt: RuntimeAvailability;
  auth: RuntimeAuthStatusInfo | null;
  refreshing: boolean;
  resolvedMode: string;
  onSignedIn: () => void;
}) {
  const { t } = useI18n();
  const {
    signingIn,
    progress,
    promptInput,
    setPromptInput,
    error,
    startSignIn,
    cancelSignIn,
    submitPrompt,
  } = useRuntimeSignIn(rt.id, () => onSignedIn());

  const iconSrc = resolvedMode === "dark" ? rt.iconDark : rt.iconLight;
  const needsSignIn = rt.available && Boolean(rt.canLogin) && auth?.state === "logged_out";

  let subtitle = t("未安装", "Not installed");
  if (refreshing) {
    subtitle = t("检测中…", "Checking…");
  } else if (rt.available) {
    if (needsSignIn) {
      subtitle = t("未登录", "Not signed in");
    } else if (auth?.state === "logged_in" && auth.accountLabel) {
      subtitle = `${rt.detail} · ${auth.accountLabel}`;
    } else {
      subtitle = rt.detail;
    }
  }

  return (
    <Card className={refreshing ? "opacity-75 transition-opacity" : "transition-opacity"}>
      <CardContent className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {iconSrc ? (
              <img src={iconSrc} alt="" className="size-4 shrink-0" />
            ) : (
              <Cpu className="size-4 shrink-0" />
            )}
            <div className="min-w-0">
              <TextSans size="small" className="truncate">
                {rt.label}
              </TextSans>
              <TextMono size="meta" variant="note" className="block truncate">
                {subtitle}
              </TextMono>
            </div>
          </div>

          {refreshing ? (
            <Spinner className="size-3.5 shrink-0" />
          ) : signingIn ? (
            <div className="flex shrink-0 items-center gap-1">
              {progress?.authUrl ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    if (progress.authUrl) {
                      void window.raftLocal.openExternalUrl(progress.authUrl);
                    }
                  }}
                >
                  <ExternalLink className="mr-1 size-3" />
                  {t("打开链接", "Open link")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-testid={`runtime-card-cancel-${rt.id}`}
                onClick={() => void cancelSignIn()}
              >
                <X className="mr-1 size-3" />
                {t("取消", "Cancel")}
              </Button>
            </div>
          ) : needsSignIn ? (
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="xs"
                data-testid={`runtime-card-signin-${rt.id}`}
                onClick={() => void startSignIn()}
              >
                <LogIn className="mr-1 size-3" />
                {t("登录", "Sign in")}
              </Button>
              <Status presence="offline" size="sm" />
            </div>
          ) : (
            <Status presence={rt.available ? "online" : "offline"} size="sm" />
          )}
        </div>

        {signingIn ? (
          <div className="space-y-1.5 border-t border-line-seam pt-2">
            <div className="flex items-center gap-1.5">
              <Spinner className="size-3 shrink-0" />
              <TextSans size="caption" variant="note">
                {progress?.instructions ??
                  t(
                    `正在等待浏览器完成 ${rt.label} 登录…`,
                    `Waiting for ${rt.label} browser sign-in…`,
                  )}
              </TextSans>
            </div>
            {progress?.userCode ? (
              <div className="flex items-center gap-1.5">
                <TextSans size="caption" variant="note">
                  {t("验证码：", "Code:")}
                </TextSans>
                <TextMono
                  size="meta"
                  className="rounded bg-fill-subtle px-1.5 py-0.5 font-semibold"
                >
                  {progress.userCode}
                </TextMono>
              </div>
            ) : null}
            {progress?.promptMessage ? (
              <div className="space-y-1">
                <TextSans size="caption" className="block font-medium">
                  {progress.promptMessage}
                </TextSans>
                <div className="flex items-center gap-1.5">
                  <Input
                    placeholder={
                      progress.promptPlaceholder ??
                      t("粘贴授权码…", "Paste authorization code…")
                    }
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void submitPrompt();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    size="xs"
                    disabled={!promptInput.trim()}
                    onClick={() => void submitPrompt()}
                  >
                    {t("提交", "Submit")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : error ? (
          <TextSans size="caption" className="block text-red-500">
            {error}
          </TextSans>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function AgentsDestination() {
  const agents = useWorkspaceStore((s) => s.agents);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const { resolvedMode } = useTheme();
  const { t } = useI18n();

  const [refreshingRuntimes, setRefreshingRuntimes] = useState(false);
  const [refreshSuccessInfo, setRefreshSuccessInfo] = useState<{
    ready: number;
    total: number;
  } | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [authByRuntime, setAuthByRuntime] = useState<
    Record<string, RuntimeAuthStatusInfo>
  >({});

  const refreshRuntimeAuth = useCallback((rtId: string) => {
    void window.raftLocal
      .getRuntimeAuthStatus(rtId)
      .then((info) => {
        setAuthByRuntime((prev) => ({ ...prev, [rtId]: info }));
      })
      .catch(() => {
        // Ignore background auth probe error
      });
  }, []);

  useEffect(() => {
    for (const rt of runtimes) {
      if (rt.available && rt.canLogin) {
        refreshRuntimeAuth(rt.id);
      }
    }
  }, [runtimes, refreshRuntimeAuth]);

  const handleRefreshRuntimes = async () => {
    if (refreshingRuntimes) return;
    setRefreshingRuntimes(true);
    setRefreshSuccessInfo(null);
    try {
      const [list] = await Promise.all([
        window.raftLocal.refreshRuntimes(),
        new Promise((resolve) => window.setTimeout(resolve, 320)),
      ]);
      for (const rt of list) {
        if (rt.available && rt.canLogin) {
          refreshRuntimeAuth(rt.id);
        }
      }
      const ready = list.filter((rt) => rt.available).length;
      setLastCheckedAt(Date.now());
      setRefreshSuccessInfo({ ready, total: list.length });
      window.setTimeout(() => {
        setRefreshSuccessInfo(null);
      }, 2400);
    } finally {
      setRefreshingRuntimes(false);
    }
  };

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>{t("本地 Agent 与运行时", "Local Agents & Runtimes")}</span>
              <TextMono size="meta" variant="note">
                {t(
                  `${String(agents.length)} 个 Agent`,
                  `${String(agents.length)} agent${agents.length === 1 ? "" : "s"}`,
                )}
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions className="app-no-drag">
          {agents.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void Promise.all(
                  agents.map((ag, idx) => {
                    const [seed] = createPixelAvatarCandidates(
                      `${ag.handle}-${String(idx)}`,
                      1,
                    );
                    return window.raftLocal.updateAgent({
                      id: ag.id,
                      avatarSeed: seed ?? `${ag.handle}-${String(Date.now())}`,
                    });
                  }),
                );
              }}
            >
              <Dices className="size-3.5" />
              {t("重随全部头像", "Reroll all avatars")}
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            data-testid="refresh-runtimes-btn"
            disabled={refreshingRuntimes}
            onClick={() => void handleRefreshRuntimes()}
          >
            {refreshingRuntimes ? (
              <>
                <RefreshCw className="size-3.5 animate-spin" />
                {t("正在检测…", "Checking…")}
              </>
            ) : refreshSuccessInfo ? (
              <>
                <Check className="size-3.5" />
                {t(
                  `已更新 (${String(refreshSuccessInfo.ready)}/${String(refreshSuccessInfo.total)} 可用)`,
                  `Updated (${String(refreshSuccessInfo.ready)}/${String(refreshSuccessInfo.total)} ready)`,
                )}
              </>
            ) : (
              <>
                <RefreshCw className="size-3.5" />
                {t("重新检测运行时", "Refresh runtimes")}
              </>
            )}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateAgentOpen(true)}
          >
            <Plus className="size-3.5" />
            {t("添加本地 Agent", "Add local Agent")}
          </Button>
        </PanelActions>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="space-y-6 p-5">
          <div className="space-y-2.5">
            <TextHeading level={4}>
              {t("你的本地 Agent 团队", "Your local Agent team")}
            </TextHeading>
            {agents.length === 0 ? (
              <EmptyState className="rounded-lg border border-line-seam py-12">
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <Bot className="size-6" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>
                    {t("还没有添加本地 Agent", "No local Agents added yet")}
                  </EmptyStateTitle>
                  <EmptyStateActions>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setCreateAgentOpen(true)}
                    >
                      {t(
                        "立即创建（支持 Claude Code / Grok / Cursor / Codex 等）",
                        "Create Agent (supports Claude Code, Cursor, Grok, Codex, Antigravity, Pi)",
                      )}
                    </Button>
                  </EmptyStateActions>
                </EmptyStateContent>
              </EmptyState>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {agents.map((ag) => (
                  <Card key={ag.id}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <ActorAvatar
                            actorId={ag.id}
                            agents={agents}
                            size="lg"
                            showPresence
                          />
                          <div>
                            <div className="flex items-center gap-1">
                              <TextHeading level={4}>{ag.name}</TextHeading>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title={t("随机换一个像素头像", "Reroll pixel avatar")}
                                aria-label={t("随机换一个像素头像", "Reroll pixel avatar")}
                                onClick={() => {
                                  const [nextSeed] = createPixelAvatarCandidates(
                                    ag.handle,
                                    1,
                                  );
                                  if (nextSeed) {
                                    void window.raftLocal.updateAgent({
                                      id: ag.id,
                                      avatarSeed: nextSeed,
                                    });
                                  }
                                }}
                              >
                                <Dices className="size-3.5" />
                              </Button>
                            </div>
                            <TextMono size="meta" variant="note">
                              @{ag.handle} · {ag.runtimeId}
                              {ag.modelId ? ` · ${ag.modelId}` : ""}
                              {ag.effort ? ` (${ag.effort})` : ""}
                              {" · "}
                              {ag.sessionIsolation === "none"
                                ? t("不隔离", "No isolation")
                                : ag.sessionIsolation === "thread"
                                  ? t("按话题隔离", "By thread")
                                  : t("按频道隔离", "By channel")}
                            </TextMono>
                          </div>
                        </div>
                        <Badge
                          variant={ag.status === "working" ? "busy" : "default"}
                          appearance="soft"
                        >
                          {ag.status}
                        </Badge>
                      </div>

                      <TextSans size="small" variant="note">
                        {ag.description ||
                          t("通用本地开发协作 Agent", "General local coding Agent")}
                      </TextSans>

                      <TextMono size="meta" variant="note" className="truncate">
                        cwd: {ag.cwd}
                      </TextMono>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="md"
                            variant="default"
                            onClick={() => {
                              void window.raftLocal.openDm(ag.id).then((dm) => {
                                void selectChannel(dm.id);
                              });
                            }}
                          >
                            <MessageSquare className="mr-1 size-3.5" />
                            {t("私信", "Message")}
                          </Button>
                          <Button
                            size="md"
                            variant="outline"
                            onClick={() => setEditingAgentId(ag.id)}
                          >
                            <Pencil className="mr-1 size-3.5" />
                            {t("编辑配置", "Edit config")}
                          </Button>
                          <Button
                            size="md"
                            variant="outline"
                            onClick={() => {
                              void openAgentProfile(ag.id);
                            }}
                          >
                            {t("资料与步骤", "Profile & steps")}
                          </Button>
                        </div>

                        <Button
                          size="md"
                          variant="danger-outline"
                          onClick={() => setDeletingAgentId(ag.id)}
                        >
                          <Trash2 className="mr-1 size-3.5" />
                          {t("删除", "Delete")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <TextHeading level={4}>
                {t(
                  `支持的 ${String(runtimes.length)} 款本地运行时`,
                  `${String(runtimes.length)} Supported Local Runtimes`,
                )}
              </TextHeading>
              {refreshingRuntimes ? (
                <TextMono size="meta" variant="note">
                  {t("正在探测本机 CLI…", "Probing local CLIs…")}
                </TextMono>
              ) : lastCheckedAt ? (
                <TextMono size="meta" variant="note">
                  {t(
                    `上次检测 ${new Date(lastCheckedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`,
                    `Checked ${new Date(lastCheckedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`,
                  )}
                </TextMono>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {runtimes.map((rt) => (
                <RuntimeStatusCard
                  key={rt.id}
                  rt={rt}
                  auth={authByRuntime[rt.id] ?? null}
                  refreshing={refreshingRuntimes}
                  resolvedMode={resolvedMode}
                  onSignedIn={() => refreshRuntimeAuth(rt.id)}
                />
              ))}
            </div>
          </div>
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}

export function SettingsDestination() {
  const dataDir = useWorkspaceStore((s) => s.dataDir);
  const agents = useWorkspaceStore((s) => s.agents);
  const procs = useWorkspaceStore((s) => s.procs);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const { mode, setMode } = useTheme();
  const { t } = useI18n();

  const [nameDraft, setNameDraft] = useState(preferences.userName);
  const isPresetFont = ["system", "modern", "serif", "mono"].includes(
    preferences.fontFamily,
  );
  const [customFontDraft, setCustomFontDraft] = useState(
    isPresetFont ? "" : preferences.fontFamily,
  );
  const [pixelCandidates, setPixelCandidates] = useState<string[]>(() =>
    createPixelAvatarCandidates(preferences.userName || "me", 6),
  );

  useEffect(() => {
    setNameDraft(preferences.userName);
  }, [preferences.userName]);

  useEffect(() => {
    const preset = ["system", "modern", "serif", "mono"].includes(
      preferences.fontFamily,
    );
    setCustomFontDraft(preset ? "" : preferences.fontFamily);
  }, [preferences.fontFamily]);

  const runningCount = procs.filter((p) => p.status === "running").length;
  const hasCustomAvatar = Boolean(
    preferences.userAvatarImageUrl || preferences.userAvatarSeed,
  );

  const commitUserName = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed !== preferences.userName) {
      void window.raftLocal.setPreferences({ userName: trimmed });
    }
  };

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle>{t("设置", "Settings")}</PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="max-w-2xl space-y-5 p-6">
          <Card>
            <CardHeader>
              <CardTitle>
                {t("个人资料与头像", "Your Profile & Avatar")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center gap-4">
                <ActorAvatar actorId="me" agents={agents} size="xl" showPresence />
                <div className="min-w-0 flex-1 space-y-2">
                  <TextSans size="small" variant="note">
                    {t(
                      "上传本地图片或选择像素头像，所有频道与线程消息将实时更新。",
                      "Upload a local image or pick a pixel avatar. Updates live across all channels and threads.",
                    )}
                  </TextSans>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="upload-user-avatar"
                      onClick={() => {
                        void window.raftLocal.pickUserAvatar();
                      }}
                    >
                      <Upload className="size-3.5" />
                      {t("上传本地图片", "Upload image")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="reroll-user-pixel-avatar"
                      onClick={() => {
                        const next = createPixelAvatarCandidates(
                          nameDraft || "me",
                          6,
                        );
                        setPixelCandidates(next);
                        if (next[0]) {
                          void window.raftLocal.setPreferences({
                            userAvatarSeed: next[0],
                            userAvatarImageUrl: null,
                          });
                        }
                      }}
                    >
                      <Dices className="size-3.5" />
                      {t("随机像素头像", "Random pixel avatar")}
                    </Button>
                    {hasCustomAvatar ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void window.raftLocal.setPreferences({
                            userAvatarSeed: null,
                            userAvatarImageUrl: null,
                          });
                        }}
                      >
                        <RotateCcw className="size-3.5" />
                        {t("恢复默认字母", "Reset to initials")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <TextMono size="meta" variant="note">
                  {t("点选像素头像", "Pick a pixel avatar")}
                </TextMono>
                <div className="flex flex-wrap items-center gap-2">
                  {pixelCandidates.map((cand) => {
                    const selected =
                      !preferences.userAvatarImageUrl &&
                      preferences.userAvatarSeed === cand;
                    return (
                      <button
                        key={cand}
                        type="button"
                        data-testid="user-pixel-option"
                        onClick={() => {
                          void window.raftLocal.setPreferences({
                            userAvatarSeed: cand,
                            userAvatarImageUrl: null,
                          });
                        }}
                        className={`cursor-pointer rounded-full p-0.5 transition-transform hover:scale-105 ${
                          selected
                            ? "ring-2 ring-line-strong"
                            : "opacity-75 hover:opacity-100"
                        }`}
                      >
                        <ActorAvatar
                          actorId="preview"
                          agents={[]}
                          seedOverride={cand}
                          size="md"
                          humanShape
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <Field className="max-w-xs">
                <FieldLabel>{t("显示名称", "Display name")}</FieldLabel>
                <Input
                  value={nameDraft}
                  placeholder={t("你 / You", "You")}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => commitUserName(nameDraft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("界面语言 / Language", "Language / 界面语言")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-2">
              <TextSans size="small" variant="note">
                {t(
                  "切换应用界面的显示语言，自动保存在本机配置中。",
                  "Choose the display language for RaftLocal. Saved automatically on this Mac.",
                )}
              </TextSans>
              <SegmentedControl
                value={preferences.language}
                onValueChange={(v) => {
                  void window.raftLocal.setPreferences({
                    language: (v === "en" ? "en" : "zh") as UiLanguage,
                  });
                }}
              >
                <SegmentedControlItem value="zh" data-testid="lang-zh">
                  <SegmentedControlLabel>简体中文</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="en" data-testid="lang-en">
                  <SegmentedControlLabel>English</SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {t("频道 @提及 回复方式", "Channel @Mention Reply Mode")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-2">
              <TextSans size="small" variant="note">
                {t(
                  "在公共频道中 @提及 本地 Agent 时，默认在该消息的线程 (Thread) 中回复，避免多智能体讨论刷屏主频道（1:1 私聊保持直接回复）。",
                  "When @mentioning a local Agent in a shared channel, reply inside that message's thread by default to keep the main channel clean (1:1 DMs remain direct).",
                )}
              </TextSans>
              <SegmentedControl
                value={preferences.replyInThread ? "thread" : "channel"}
                onValueChange={(v) => {
                  void window.raftLocal.setPreferences({
                    replyInThread: v === "thread",
                  });
                }}
              >
                <SegmentedControlItem value="thread">
                  <SegmentedControlLabel>
                    {t("默认在线程中回复", "Reply in thread")}
                  </SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="channel">
                  <SegmentedControlLabel>
                    {t("直接在主频道回复", "Reply in channel")}
                  </SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {t("外观主题 (Raft Design System)", "Appearance (Raft Design System)")}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              <SegmentedControl
                value={mode}
                onValueChange={(v) => setMode(v as ThemeMode)}
              >
                <SegmentedControlItem value="light">
                  <SegmentedControlLabel>{t("浅色", "Light")}</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="dark">
                  <SegmentedControlLabel>{t("深色", "Dark")}</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="system">
                  <SegmentedControlLabel>{t("跟随系统", "System")}</SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("字体与字号", "Font & Font Size")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-2">
              <div className="space-y-2">
                <TextSans size="small" variant="note">
                  {t(
                    "选择预设字体或输入本机已安装字体名称；支持快捷键 ⌘+ / ⌘- / ⌘0 调整字号。",
                    "Pick a font preset or enter any installed macOS font name. Shortcuts ⌘+ / ⌘- / ⌘0 adjust font size.",
                  )}
                </TextSans>
                <SegmentedControl
                  value={isPresetFont ? preferences.fontFamily : "custom"}
                  onValueChange={(v) => {
                    if (v !== "custom") {
                      setCustomFontDraft("");
                      void window.raftLocal.setPreferences({ fontFamily: v });
                    }
                  }}
                >
                  <SegmentedControlItem value="system" data-testid="font-system">
                    <SegmentedControlLabel>
                      {t("系统默认", "System")}
                    </SegmentedControlLabel>
                  </SegmentedControlItem>
                  <SegmentedControlItem value="modern" data-testid="font-modern">
                    <SegmentedControlLabel>
                      {t("现代无衬线", "Modern")}
                    </SegmentedControlLabel>
                  </SegmentedControlItem>
                  <SegmentedControlItem value="serif" data-testid="font-serif">
                    <SegmentedControlLabel>
                      {t("人文衬线", "Serif")}
                    </SegmentedControlLabel>
                  </SegmentedControlItem>
                  <SegmentedControlItem value="mono" data-testid="font-mono">
                    <SegmentedControlLabel>
                      {t("全等宽", "Monospace")}
                    </SegmentedControlLabel>
                  </SegmentedControlItem>
                  {!isPresetFont ? (
                    <SegmentedControlItem value="custom">
                      <SegmentedControlLabel>
                        {preferences.fontFamily}
                      </SegmentedControlLabel>
                    </SegmentedControlItem>
                  ) : null}
                </SegmentedControl>
              </div>

              <Field className="max-w-xs">
                <FieldLabel>
                  {t("自定义本机字体（可选）", "Custom installed font (optional)")}
                </FieldLabel>
                <Input
                  value={customFontDraft}
                  placeholder="LXGW WenKai / Berkeley Mono"
                  onChange={(e) => setCustomFontDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = customFontDraft.trim();
                    void window.raftLocal.setPreferences({
                      fontFamily: trimmed || "system",
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                />
              </Field>

              <div className="space-y-2">
                <TextMono size="meta" variant="note">
                  {t(
                    `字号大小 (${String(preferences.fontSize)}px)`,
                    `Font size (${String(preferences.fontSize)}px)`,
                  )}
                </TextMono>
                <SegmentedControl
                  value={String(preferences.fontSize)}
                  onValueChange={(v) => {
                    const next = Number(v);
                    if (Number.isFinite(next)) {
                      void window.raftLocal.setPreferences({ fontSize: next });
                    }
                  }}
                >
                  {Array.from(new Set([12, 13, 14, 15, 16, 18, preferences.fontSize]))
                    .sort((a, b) => a - b)
                    .map((sz) => (
                      <SegmentedControlItem
                        key={sz}
                        value={String(sz)}
                        data-testid={`fontsize-${String(sz)}`}
                      >
                        <SegmentedControlLabel>{`${String(sz)}px`}</SegmentedControlLabel>
                      </SegmentedControlItem>
                    ))}
                </SegmentedControl>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {t(
                  "macOS 系统通知与 Dock 未读角标",
                  "macOS Notifications & Dock Unread Badge",
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-2">
              <TextSans size="small" variant="note">
                {t(
                  "当窗口处于后台时，本地 Agent 回复消息、发布产物或运行报错可弹出 macOS 原生通知（点击通知直达对应频道）；Dock 图标也会同步显示总未读数。",
                  "Show native macOS notifications when RaftLocal is in the background and a local Agent replies, publishes an artifact, or hits an error. Dock icon also displays total unread count.",
                )}
              </TextSans>
              <SegmentedControl
                value={preferences.desktopNotifications ? "on" : "off"}
                onValueChange={(v) => {
                  void window.raftLocal.setPreferences({
                    desktopNotifications: v === "on",
                  });
                }}
              >
                <SegmentedControlItem value="on">
                  <SegmentedControlLabel>
                    {t("开启系统通知", "Enable notifications")}
                  </SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="off">
                  <SegmentedControlLabel>
                    {t("关闭系统通知", "Disable notifications")}
                  </SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("100% 本地数据存储", "100% Local Data Storage")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-2">
              <TextSans size="small" variant="note">
                {t(
                  "全部频道记录、任务、Artifacts 多版本文件与 Agent 原始会话日志均保存在以下本机目录（无任何云端服务端）：",
                  "All channels, tasks, multi-version artifacts, and raw Agent session logs are stored locally on this Mac with zero cloud backend:",
                )}
              </TextSans>
              <div className="rounded-md border border-line-seam bg-fill-subtle p-2.5">
                <TextMono size="code">{dataDir}</TextMono>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                {t(
                  `运行中的后台常驻进程 (${String(runningCount)})`,
                  `Running Background Processes (${String(runningCount)})`,
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-2">
              {procs.length === 0 ? (
                <TextSans size="small" variant="note">
                  {t(
                    "当前没有由本地 Agent 启动的后台服务。",
                    "No background processes started by local Agents.",
                  )}
                </TextSans>
              ) : (
                procs.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded border border-line-seam p-2"
                  >
                    <div>
                      <TextMono size="code">{p.name}</TextMono>
                      <TextMono size="meta" variant="note">
                        {p.command}
                      </TextMono>
                    </div>
                    {p.status === "running" ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => void window.raftLocal.stopProc(p.id)}
                      >
                        {t("停止", "Stop")}
                      </Button>
                    ) : (
                      <Badge variant="default" appearance="soft">
                        {p.status}
                      </Badge>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}
