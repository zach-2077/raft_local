import { useEffect, useState } from "react";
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
  InboxItem,
  InboxItemBody,
  InboxItemContent,
  InboxItemHeading,
  InboxItemLeading,
  InboxItemMessage,
  InboxItemTimestamp,
  InboxItemTitle,
  InboxItemTrigger,
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelHeaderContent,
  PanelHeading,
  PanelScrollViewport,
  PanelTitle,
  SegmentedControl,
  SegmentedControlItem,
  SegmentedControlLabel,
  Status,
  TaskBoardColumn,
  TaskBoardColumnCount,
  TaskBoardColumnHeading,
  TaskBoardColumnItems,
  TaskBoardColumnPanel,
  TaskBoardRoot,
  TaskCard,
  TaskCardBody,
  TaskCardChannel,
  TaskCardMeta,
  TaskCardNumber,
  TaskCardRow,
  TaskCardStatus,
  TaskCardTitle,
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
  Bot,
  CheckCheck,
  Cpu,
  FileCode2,
  ListTodo,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { TaskStatus } from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";
import { useWorkspaceStore } from "../store/workspace";

const BOARD_COLUMNS: Array<{ id: TaskStatus; label: string }> = [
  { id: "todo", label: "Todo" },
  { id: "in_progress", label: "In progress" },
  { id: "done", label: "Done" },
  { id: "backlog", label: "Backlog" },
];

export function ActivityDestination() {
  const activityFeed = useWorkspaceStore((s) => s.activityFeed);
  const agents = useWorkspaceStore((s) => s.agents);
  const refreshActivity = useWorkspaceStore((s) => s.refreshActivity);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openThread = useWorkspaceStore((s) => s.openThread);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const [filter, setFilter] = useState<"all" | "unread">("all");

  useEffect(() => {
    void refreshActivity();
  }, [refreshActivity]);

  const items =
    filter === "unread" ? activityFeed.filter((e) => e.unread) : activityFeed;

  return (
    <ActivityInboxPanel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>Activity</span>
              <TextMono size="meta" variant="note">
                {activityFeed.filter((x) => x.unread).length} unread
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
            <CheckCheck className="mr-1 size-3.5" />
            全部标为已读
          </Button>
        </PanelActions>
      </PanelHeader>

      <ActivityInboxControls className="flex items-center justify-between border-b border-line-seam px-4 py-2">
        <SegmentedControl
          value={filter}
          onValueChange={(v) => setFilter(v as "all" | "unread")}
        >
          <SegmentedControlItem value="all">
            <SegmentedControlLabel>All ({activityFeed.length})</SegmentedControlLabel>
          </SegmentedControlItem>
          <SegmentedControlItem value="unread">
            <SegmentedControlLabel>
              Unread ({activityFeed.filter((e) => e.unread).length})
            </SegmentedControlLabel>
          </SegmentedControlItem>
        </SegmentedControl>
      </ActivityInboxControls>

      <ActivityInboxViewport className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="divide-y divide-line-seam">
          {items.length === 0 ? (
            <EmptyState className="py-16">
              <EmptyStateContent>
                <EmptyStateIcon>
                  <Activity className="size-6" />
                </EmptyStateIcon>
                <EmptyStateTitle>没有待处理的动态</EmptyStateTitle>
              </EmptyStateContent>
            </EmptyState>
          ) : (
            items.map((entry) => (
              <InboxItem key={entry.id}>
                <InboxItemTrigger
                  onClick={() => {
                    void selectChannel(entry.channelId).then(() => {
                      if (entry.artifactId) {
                        void openArtifact(entry.artifactId);
                      } else if (entry.threadRootId) {
                        void openThread(entry.threadRootId);
                      }
                    });
                  }}
                >
                  <InboxItemLeading>
                    <ActorAvatar actorId={entry.authorId} agents={agents} size="sm" />
                  </InboxItemLeading>
                  <InboxItemContent>
                    <InboxItemHeading>
                      <InboxItemTitle className="flex items-center gap-2">
                        <span>{entry.title}</span>
                        {entry.unread ? <Status variant="accent" size="xs" /> : null}
                      </InboxItemTitle>
                      <InboxItemTimestamp>
                        {new Date(entry.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </InboxItemTimestamp>
                    </InboxItemHeading>
                    <InboxItemBody>
                      <InboxItemMessage>{entry.preview}</InboxItemMessage>
                    </InboxItemBody>
                  </InboxItemContent>
                </InboxItemTrigger>
              </InboxItem>
            ))
          )}
        </PanelScrollViewport>
      </ActivityInboxViewport>
    </ActivityInboxPanel>
  );
}

export function TasksDestination() {
  const tasks = useWorkspaceStore((s) => s.tasks);
  const agents = useWorkspaceStore((s) => s.agents);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const setCreateTaskOpen = useWorkspaceStore((s) => s.setCreateTaskOpen);

  const [scope, setScope] = useState<"all" | "mine">("all");
  const [view, setView] = useState<"list" | "board">("board");

  const filtered = tasks.filter(
    (t) => scope === "all" || t.assigneeId === "me" || t.creatorId === "me",
  );

  const openTaskInContext = async (taskId: string, channelId: string) => {
    await selectChannel(channelId);
    await openTaskDetail(taskId);
  };

  return (
    <TasksPanelRoot className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>Tasks</span>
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
            New task
          </Button>
        </PanelActions>
      </PanelHeader>

      <TasksPanelToolbar className="flex items-center justify-between border-b border-line-seam px-4 py-2">
        <TasksPanelToolbarGroup>
          <SegmentedControl
            value={scope}
            onValueChange={(v) => setScope(v as "all" | "mine")}
          >
            <SegmentedControlItem value="all">
              <SegmentedControlLabel>All ({tasks.length})</SegmentedControlLabel>
            </SegmentedControlItem>
            <SegmentedControlItem value="mine">
              <SegmentedControlLabel>Mine</SegmentedControlLabel>
            </SegmentedControlItem>
          </SegmentedControl>
        </TasksPanelToolbarGroup>

        <TasksPanelToolbarGroup>
          <SegmentedControl
            value={view}
            onValueChange={(v) => setView(v as "list" | "board")}
          >
            <SegmentedControlItem value="board">
              <SegmentedControlLabel>Board</SegmentedControlLabel>
            </SegmentedControlItem>
            <SegmentedControlItem value="list">
              <SegmentedControlLabel>List</SegmentedControlLabel>
            </SegmentedControlItem>
          </SegmentedControl>
        </TasksPanelToolbarGroup>
      </TasksPanelToolbar>

      <TasksPanelViewport className="min-h-0 flex-1">
        {filtered.length === 0 ? (
          <EmptyState className="py-20">
            <EmptyStateContent>
              <EmptyStateIcon>
                <ListTodo className="size-6" />
              </EmptyStateIcon>
              <EmptyStateTitle>暂无任务</EmptyStateTitle>
              <EmptyStateActions>
                <Button variant="primary" size="sm" onClick={() => setCreateTaskOpen(true)}>
                  新建第一个任务
                </Button>
              </EmptyStateActions>
            </EmptyStateContent>
          </EmptyState>
        ) : view === "board" ? (
          <PanelScrollViewport
            className="h-full"
            orientation="both"
            contentClassName="p-4"
          >
            <TaskBoardRoot className="grid grid-cols-4 gap-3">
              {BOARD_COLUMNS.map((col) => {
                const colTasks = filtered.filter((t) => t.status === col.id);
                return (
                  <TaskBoardColumn key={col.id}>
                    <TaskBoardColumnHeading className="mb-2 flex items-center justify-between px-1">
                      <TextMono size="meta">{col.label}</TextMono>
                      <TaskBoardColumnCount>{colTasks.length}</TaskBoardColumnCount>
                    </TaskBoardColumnHeading>
                    <TaskBoardColumnPanel>
                      <TaskBoardColumnItems className="space-y-2">
                        {colTasks.map((t) => {
                          const ag = agents.find((a) => a.id === t.assigneeId);
                          return (
                            <TaskCard
                              key={t.id}
                              className="cursor-pointer"
                              onClick={() => void openTaskInContext(t.id, t.channelId)}
                            >
                              <TaskCardRow>
                                <TaskCardStatus
                                  status={
                                    t.status === "in_progress" ? "in-progress" : t.status
                                  }
                                />
                                <TaskCardBody>
                                  <TaskCardTitle>{t.title}</TaskCardTitle>
                                  <TaskCardMeta className="flex items-center gap-1.5">
                                    <TaskCardChannel>#{t.channelSlug}</TaskCardChannel>
                                    <TaskCardNumber>#{t.number}</TaskCardNumber>
                                    {ag ? (
                                      <Badge variant="information" appearance="soft">
                                        @{ag.handle}
                                      </Badge>
                                    ) : t.assigneeId === "me" ? (
                                      <Badge variant="you" appearance="soft">
                                        You
                                      </Badge>
                                    ) : null}
                                  </TaskCardMeta>
                                </TaskCardBody>
                              </TaskCardRow>
                            </TaskCard>
                          );
                        })}
                      </TaskBoardColumnItems>
                    </TaskBoardColumnPanel>
                  </TaskBoardColumn>
                );
              })}
            </TaskBoardRoot>
          </PanelScrollViewport>
        ) : (
          <PanelScrollViewport className="h-full" contentClassName="space-y-2 p-4">
            {filtered.map((t) => {
              const ag = agents.find((a) => a.id === t.assigneeId);
              return (
                <TaskCard
                  key={t.id}
                  className="cursor-pointer"
                  onClick={() => void openTaskInContext(t.id, t.channelId)}
                >
                  <TaskCardRow>
                    <TaskCardStatus
                      status={t.status === "in_progress" ? "in-progress" : t.status}
                    />
                    <TaskCardBody>
                      <TaskCardTitle>{t.title}</TaskCardTitle>
                      <TaskCardMeta className="flex items-center gap-2">
                        <TaskCardChannel>#{t.channelSlug}</TaskCardChannel>
                        <TaskCardNumber>#{t.number}</TaskCardNumber>
                        <Badge variant="default" appearance="outline">
                          {t.status}
                        </Badge>
                        {ag ? (
                          <Badge variant="information" appearance="soft">
                            @{ag.handle}
                          </Badge>
                        ) : null}
                      </TaskCardMeta>
                    </TaskCardBody>
                  </TaskCardRow>
                </TaskCard>
              );
            })}
          </PanelScrollViewport>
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

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>Artifacts</span>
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
                    还没有本地协作产物。Agent 执行 lraft artifact publish 或点击频道右上角新建即可在此汇总
                  </EmptyStateTitle>
                </EmptyStateContent>
              </EmptyState>
            </div>
          ) : (
            artifacts.map((art) => {
              const author =
                art.createdBy === "me"
                  ? "You"
                  : `@${agents.find((a) => a.id === art.createdBy)?.handle ?? art.createdBy}`;
              return (
                <Card
                  key={art.id}
                  className="cursor-pointer transition-colors hover:bg-fill-subtle"
                  onClick={() => {
                    void selectChannel(art.channelId).then(() => {
                      void openArtifact(art.id);
                    });
                  }}
                >
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-2">
                      <span className="truncate">{art.title}</span>
                      <Badge variant="accent" appearance="soft">
                        v{art.currentVersion}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="default" appearance="outline">
                        {art.kind.toUpperCase()}
                      </Badge>
                      <TextMono size="meta" variant="note">
                        #{art.channelSlug} · {author}
                      </TextMono>
                    </div>
                    <TextMono size="meta" variant="note">
                      {new Date(art.updatedAt).toLocaleDateString()}
                    </TextMono>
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

export function AgentsDestination() {
  const agents = useWorkspaceStore((s) => s.agents);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openAgentProfile = useWorkspaceStore((s) => s.openAgentProfile);
  const { resolvedMode } = useTheme();

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle className="flex items-center gap-2">
              <span>Local Agents & Runtimes</span>
              <TextMono size="meta" variant="note">
                {agents.length} agents
              </TextMono>
            </PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
        <PanelActions className="app-no-drag">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void window.raftLocal.refreshRuntimes()}
          >
            <RefreshCw className="mr-1 size-3.5" />
            重新检测运行时
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateAgentOpen(true)}
          >
            <Plus className="mr-1 size-3.5" />
            添加本地 Agent
          </Button>
        </PanelActions>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="space-y-6 p-5">
          <div className="space-y-2.5">
            <TextHeading level={4}>你的本地 Agent 团队</TextHeading>
            {agents.length === 0 ? (
              <EmptyState className="rounded-lg border border-line-seam py-12">
                <EmptyStateContent>
                  <EmptyStateIcon>
                    <Bot className="size-6" />
                  </EmptyStateIcon>
                  <EmptyStateTitle>还没有添加本地 Agent</EmptyStateTitle>
                  <EmptyStateActions>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setCreateAgentOpen(true)}
                    >
                      立即创建（支持 Claude Code / Antigravity / Cursor 等）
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
                            <TextHeading level={4}>{ag.name}</TextHeading>
                            <TextMono size="meta" variant="note">
                              @{ag.handle} · {ag.runtimeId}
                              {ag.modelId ? ` · ${ag.modelId}` : ""}
                              {ag.effort ? ` (${ag.effort})` : ""}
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
                        {ag.description || "通用本地开发协作 Agent"}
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
                            私信
                          </Button>
                          <Button
                            size="md"
                            variant="outline"
                            onClick={() => setEditingAgentId(ag.id)}
                          >
                            <Pencil className="mr-1 size-3.5" />
                            编辑配置
                          </Button>
                          <Button
                            size="md"
                            variant="outline"
                            onClick={() => {
                              void openAgentProfile(ag.id);
                            }}
                          >
                            步骤日志
                          </Button>
                        </div>

                        <Button
                          size="md"
                          variant="danger-outline"
                          onClick={() => setDeletingAgentId(ag.id)}
                        >
                          <Trash2 className="mr-1 size-3.5" />
                          删除
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <TextHeading level={4}>支持的 5 款本地运行时</TextHeading>
            <div className="grid grid-cols-2 gap-2.5">
              {runtimes.map((rt) => {
                const iconSrc = resolvedMode === "dark" ? rt.iconDark : rt.iconLight;
                return (
                  <Card key={rt.id}>
                    <CardContent className="flex items-center justify-between p-3">
                      <div className="flex items-center gap-2.5">
                        {iconSrc ? (
                          <img src={iconSrc} alt="" className="size-4 shrink-0" />
                        ) : (
                          <Cpu className="size-4 shrink-0" />
                        )}
                        <div>
                          <TextSans size="small">{rt.label}</TextSans>
                          <TextMono size="meta" variant="note">
                            {rt.detail}
                          </TextMono>
                        </div>
                      </div>
                      <Status presence={rt.available ? "online" : "offline"} size="sm" />
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </PanelScrollViewport>
      </PanelBody>
    </Panel>
  );
}

export function SettingsDestination() {
  const dataDir = useWorkspaceStore((s) => s.dataDir);
  const procs = useWorkspaceStore((s) => s.procs);
  const preferences = useWorkspaceStore((s) => s.preferences);
  const { mode, setMode } = useTheme();

  return (
    <Panel className="flex h-full flex-col">
      <PanelHeader>
        <PanelHeaderContent>
          <PanelHeading>
            <PanelTitle>Settings</PanelTitle>
          </PanelHeading>
        </PanelHeaderContent>
      </PanelHeader>

      <PanelBody className="min-h-0 flex-1">
        <PanelScrollViewport className="h-full" contentClassName="max-w-2xl space-y-5 p-6">
          <Card>
            <CardHeader>
              <CardTitle>外观主题 (Raft Design System)</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              <SegmentedControl
                value={mode}
                onValueChange={(v) => setMode(v as ThemeMode)}
              >
                <SegmentedControlItem value="light">
                  <SegmentedControlLabel>Light</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="dark">
                  <SegmentedControlLabel>Dark</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="system">
                  <SegmentedControlLabel>System</SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>macOS 系统通知与 Dock 未读角标</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-2">
              <TextSans size="small" variant="note">
                当窗口处于后台时，本地 Agent 回复消息、发布产物或运行报错可弹出 macOS 原生通知（点击通知直达对应频道）；Dock 图标也会同步显示总未读数。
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
                  <SegmentedControlLabel>开启系统通知</SegmentedControlLabel>
                </SegmentedControlItem>
                <SegmentedControlItem value="off">
                  <SegmentedControlLabel>关闭系统通知</SegmentedControlLabel>
                </SegmentedControlItem>
              </SegmentedControl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>100% 本地数据存储</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-2">
              <TextSans size="small" variant="note">
                全部频道记录、任务、Artifacts 多版本文件与 Agent 原始会话日志均保存在以下本机目录（无任何云端服务端）：
              </TextSans>
              <div className="rounded-md border border-line-seam bg-fill-subtle p-2.5">
                <TextMono size="code">{dataDir}</TextMono>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>运行中的后台常驻进程 ({procs.filter((p) => p.status === "running").length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-2">
              {procs.length === 0 ? (
                <TextSans size="small" variant="note">
                  当前没有由本地 Agent 启动的后台服务。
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
                        Stop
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
