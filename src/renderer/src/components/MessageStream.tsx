import { useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  EmptyState,
  EmptyStateContent,
  EmptyStateIcon,
  EmptyStateTitle,
  helperText,
  MessageActionCard,
  MessageActionCardActions,
  MessageActionCardContent,
  MessageActionCardHeader,
  MessageActionCardHeaderDescription,
  MessageActionCardHeaderTitle,
  MessageAttachmentCard,
  MessageAttachmentGroup,
  MessageAttachmentMeta,
  MessageAttachmentTitle,
  MessageItem,
  MessageItemAvatarSlot,
  MessageItemBody,
  MessageItemContent,
  MessageItemEmbedded,
  MessageItemFooter,
  MessageItemGutter,
  MessageItemHeader,
  MessageItemSenderBadges,
  MessageItemSenderButton,
  MessageItemSenderGroup,
  MessageItemTime,
  MessageItemToolbar,
  MessageItemToolbarButton,
  MessageList,
  MessageListDateDivider,
  MessageReplies,
  MessageRepliesItem,
  MessageRepliesItemContent,
  MessageRepliesItemSender,
  MessageRepliesItemTime,
  MessageRepliesSummary,
  MessageRepliesSummaryItem,
  Spinner,
  Textarea,
  TextMono,
  TextSans,
  useTheme,
} from "@botiverse/raft-ui";
import {
  Check,
  Copy,
  FileCode2,
  FileText,
  ListTodo,
  MessageSquare,
  MessageSquareReply,
  Pencil,
  ShieldAlert,
  Square,
  Trash2,
} from "lucide-react";
import type { AgentProfile, ChatMessage, LiveAgentStream } from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";
import { MarkdownView } from "./MarkdownView";
import { useI18n } from "../i18n";
import { useWorkspaceStore } from "../store/workspace";

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDay(ts: number, isZh: boolean): string {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return isZh ? "今天" : "Today";
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return isZh ? "昨天" : "Yesterday";
  return d.toLocaleDateString();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MessageStream({
  messages,
  agents,
  liveStreams = [],
  threadLiveStreams = [],
  showThreadButton = true,
  bare = false,
  showEmptyState = true,
  headerContent,
  footerContent,
  onOpenThread,
  onOpenAgent,
  onOpenArtifact,
  onOpenTask,
  onCreateTaskFromMessage,
  onResolveLoopBreaker,
}: {
  messages: ChatMessage[];
  agents: AgentProfile[];
  liveStreams?: LiveAgentStream[];
  threadLiveStreams?: LiveAgentStream[];
  showThreadButton?: boolean;
  bare?: boolean;
  showEmptyState?: boolean;
  headerContent?: ReactNode;
  footerContent?: ReactNode;
  onOpenThread?: (messageId: string) => void;
  onOpenAgent?: (agentId: string) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onCreateTaskFromMessage?: (message: ChatMessage) => void;
  onResolveLoopBreaker?: (messageId: string, decision: "continue" | "stop") => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const userName = useWorkspaceStore((s) => s.preferences.userName);
  const artifacts = useWorkspaceStore((s) => s.artifacts);
  const setDeletingArtifactId = useWorkspaceStore((s) => s.setDeletingArtifactId);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const setDestination = useWorkspaceStore((s) => s.setDestination);
  const { resolvedMode } = useTheme();
  const { isZh, t } = useI18n();

  const renderAgentIdentityBadges = (agent: AgentProfile | null | undefined) => {
    if (!agent) return null;
    const rt = runtimes.find((r) => r.id === agent.runtimeId) ?? null;
    const rtLabel = rt?.label ?? agent.runtimeId;
    const rtIcon = rt
      ? resolvedMode === "dark"
        ? rt.iconDark
        : rt.iconLight
      : undefined;
    const modelLabel =
      agent.modelId && agent.modelId !== "default"
        ? agent.modelId
        : (agent.reportedModel ?? null);

    return (
      <>
        {rtIcon ? (
          <img
            src={rtIcon}
            alt={rtLabel}
            title={rtLabel}
            className="size-3.5 shrink-0"
          />
        ) : (
          <Badge variant="default" appearance="soft">
            {rtLabel}
          </Badge>
        )}
        {modelLabel ? (
          <Badge variant="default" appearance="outline">
            {modelLabel}
          </Badge>
        ) : null}
      </>
    );
  };

  if (showEmptyState && !bare && messages.length === 0 && liveStreams.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <EmptyState>
          <EmptyStateContent>
            <EmptyStateIcon>
              <MessageSquare className="size-6" />
            </EmptyStateIcon>
            <EmptyStateTitle>
              {t(
                "还没有消息，输入 @agent 唤醒频道内的本地 Agent 协作（支持 ⌘V 粘贴截图）",
                "No messages yet. Type @agent to wake a channel Agent (supports ⌘V screenshot paste)",
              )}
            </EmptyStateTitle>
          </EmptyStateContent>
        </EmptyState>
      </div>
    );
  }

  const handleCopy = (msg: ChatMessage) => {
    void navigator.clipboard?.writeText(msg.bodyMd);
    setCopiedId(msg.id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === msg.id ? null : curr));
    }, 1500);
  };

  const commitEdit = async (messageId: string) => {
    if (savingEdit) return;
    setSavingEdit(true);
    try {
      await window.raftLocal.updateMessage({
        messageId,
        bodyMd: editingBody,
      });
      setEditingId(null);
      setEditingBody("");
    } finally {
      setSavingEdit(false);
    }
  };

  let lastDay = "";

  const itemsContent = (
    <>
      {headerContent}
      {messages.map((msg) => {
        const day = formatDay(msg.createdAt, isZh);
        const showDayDivider = !bare && day !== lastDay;
        lastDay = day;

        const isMe = msg.authorId === "me";
        const agent = isMe
          ? null
          : agents.find((a) => a.id === msg.authorId || a.handle === msg.authorId);
        const meLabel = userName.trim() || t("你", "You");
        const senderName = isMe ? meLabel : (agent?.name ?? msg.authorId);
        const isEditing = editingId === msg.id;

        const imageAttachments = (msg.attachments ?? []).filter((a) => a.isImage);
        const fileAttachments = (msg.attachments ?? []).filter((a) => !a.isImage);
        const activeThreadStreams = showThreadButton
          ? threadLiveStreams.filter((st) => st.threadRootId === msg.id)
          : [];
        const hasThreadSummary =
          showThreadButton && (msg.replyCount > 0 || activeThreadStreams.length > 0);

        return (
          <div key={msg.id}>
            {showDayDivider ? <MessageListDateDivider>{day}</MessageListDateDivider> : null}
            <MessageItem className="group relative px-4 py-1.5">
              <MessageItemGutter>
                <MessageItemAvatarSlot>
                  <button
                    type="button"
                    className="cursor-pointer"
                    onClick={() => {
                      if (isMe) {
                        setDestination("settings");
                      } else if (agent && onOpenAgent) {
                        onOpenAgent(agent.id);
                      }
                    }}
                  >
                    <ActorAvatar
                      actorId={msg.authorId}
                      agents={agents}
                      size="md"
                      showPresence={!isMe}
                    />
                  </button>
                </MessageItemAvatarSlot>
              </MessageItemGutter>

              <MessageItemContent>
                <MessageItemHeader className="items-center py-0.5">
                  <MessageItemSenderGroup className="items-center">
                    <MessageItemSenderButton
                      onClick={() => {
                        if (isMe) {
                          setDestination("settings");
                        } else if (agent && onOpenAgent) {
                          onOpenAgent(agent.id);
                        }
                      }}
                    >
                      {senderName}
                    </MessageItemSenderButton>
                    <MessageItemSenderBadges>
                      {isMe ? (
                        <Badge variant="you" appearance="soft">
                          {t("你", "You")}
                        </Badge>
                      ) : (
                        renderAgentIdentityBadges(agent)
                      )}
                    </MessageItemSenderBadges>
                  </MessageItemSenderGroup>
                  <MessageItemTime
                    dateTime={new Date(msg.createdAt).toISOString()}
                    title={new Date(msg.createdAt).toLocaleString()}
                  >
                    {formatTime(msg.createdAt)}
                    {msg.editedAt ? t(" (已编辑)", " (edited)") : ""}
                  </MessageItemTime>
                </MessageItemHeader>

                <MessageItemBody>
                  {isEditing ? (
                    <div className="mt-1 max-w-2xl space-y-2">
                      <Textarea
                        rows={3}
                        value={editingBody}
                        onChange={(e) => setEditingBody(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setEditingId(null);
                          } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            void commitEdit(msg.id);
                          }
                        }}
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="xs"
                          variant="primary"
                          loading={savingEdit}
                          disabled={!editingBody.trim() && (msg.attachments?.length ?? 0) === 0}
                          onClick={() => void commitEdit(msg.id)}
                        >
                          {t("保存 (⌘↵)", "Save (⌘↵)")}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                        >
                          {t("取消", "Cancel")}
                        </Button>
                      </div>
                    </div>
                  ) : msg.bodyMd ? (
                    <MarkdownView
                      content={msg.bodyMd}
                      agents={agents}
                      onClickAgent={onOpenAgent}
                    />
                  ) : null}
                </MessageItemBody>

                {imageAttachments.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {imageAttachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        title={t(`点击打开 ${att.fileName}`, `Open ${att.fileName}`)}
                        onClick={() => void window.raftLocal.openAttachmentPath(att.id)}
                        className="group/img relative cursor-pointer overflow-hidden rounded-lg border border-line-seam bg-fill-subtle"
                      >
                        <img
                          src={att.mediaUrl}
                          alt={att.fileName}
                          className="max-h-64 max-w-sm object-contain"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}

                {fileAttachments.length > 0 ? (
                  <MessageAttachmentGroup className="mt-2 max-w-md space-y-1.5">
                    {fileAttachments.map((att) => (
                      <MessageAttachmentCard
                        key={att.id}
                        className="cursor-pointer"
                        onClick={() => void window.raftLocal.openAttachmentPath(att.id)}
                      >
                        <div className="flex items-center gap-2">
                          <FileText className="size-4 shrink-0" />
                          <MessageAttachmentTitle className="truncate">
                            {att.fileName}
                          </MessageAttachmentTitle>
                        </div>
                        <MessageAttachmentMeta>
                          {formatBytes(att.sizeBytes)}
                        </MessageAttachmentMeta>
                      </MessageAttachmentCard>
                    ))}
                  </MessageAttachmentGroup>
                ) : null}

                {msg.actionCard?.kind === "loop_breaker" ? (
                  <MessageItemEmbedded className="mt-2 max-w-lg">
                    <MessageActionCard>
                      <MessageActionCardContent>
                        <MessageActionCardHeader>
                          <MessageActionCardHeaderTitle>
                            <ShieldAlert className="mr-1.5 inline size-4" />
                            {t("连续自动对话保护已触发", "Automated turn limit reached")}
                          </MessageActionCardHeaderTitle>
                          <MessageActionCardHeaderDescription>
                            {helperText(
                              t(
                                `暂停唤醒：${msg.actionCard.pausedMentions.map((h) => `@${h}`).join(" ")}`,
                                `Paused waking: ${msg.actionCard.pausedMentions.map((h) => `@${h}`).join(" ")}`,
                              ),
                              { why: "recovery", about: "loop breaker" },
                            )}
                          </MessageActionCardHeaderDescription>
                        </MessageActionCardHeader>
                        {msg.actionCard.resolved === null ? (
                          <MessageActionCardActions>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => onResolveLoopBreaker?.(msg.id, "continue")}
                            >
                              {t("继续 4 轮", "Continue 4 turns")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onResolveLoopBreaker?.(msg.id, "stop")}
                            >
                              {t("保持停止", "Stay paused")}
                            </Button>
                          </MessageActionCardActions>
                        ) : (
                          <div className="px-3 pb-2">
                            <Badge
                              variant={
                                msg.actionCard.resolved === "continued" ? "success" : "default"
                              }
                              appearance="soft"
                            >
                              {msg.actionCard.resolved === "continued"
                                ? t("已批准继续 4 轮", "Approved 4 more turns")
                                : t("已停止自动接力", "Stopped automated handoff")}
                            </Badge>
                          </div>
                        )}
                      </MessageActionCardContent>
                    </MessageActionCard>
                  </MessageItemEmbedded>
                ) : null}

                {msg.actionCard?.kind === "artifact_published"
                  ? (() => {
                      const card = msg.actionCard;
                      const artifactExists = artifacts.some(
                        (a) => a.id === card.artifactId,
                      );
                      return (
                        <MessageItemEmbedded className="mt-2 max-w-md">
                          <MessageActionCard>
                            <MessageActionCardContent>
                              <MessageActionCardHeader>
                                <MessageActionCardHeaderTitle>
                                  <FileCode2 className="mr-1.5 inline size-4" />
                                  {card.title}{" "}
                                  <Badge variant="accent" appearance="soft">
                                    v{card.version}
                                  </Badge>
                                </MessageActionCardHeaderTitle>
                                <MessageActionCardHeaderDescription>
                                  {helperText(
                                    `${card.artifactKind.toUpperCase()} ${t("产物", "artifact")}${card.note ? ` · ${card.note}` : ""}`,
                                    { why: "audience", about: "artifact revision" },
                                  )}
                                </MessageActionCardHeaderDescription>
                              </MessageActionCardHeader>
                              {artifactExists ? (
                                <MessageActionCardActions>
                                  <Button
                                    variant="default"
                                    size="sm"
                                    onClick={() => onOpenArtifact?.(card.artifactId)}
                                  >
                                    {t("在侧栏打开预览", "Open preview in panel")}
                                  </Button>
                                  <Button
                                    variant="danger-outline"
                                    size="sm"
                                    onClick={() => setDeletingArtifactId(card.artifactId)}
                                  >
                                    <Trash2 className="mr-1 size-3.5" />
                                    {t("删除产物", "Delete artifact")}
                                  </Button>
                                </MessageActionCardActions>
                              ) : (
                                <div className="px-3 pb-2">
                                  <Badge variant="default" appearance="soft">
                                    {t("该产物已删除", "Artifact deleted")}
                                  </Badge>
                                </div>
                              )}
                            </MessageActionCardContent>
                          </MessageActionCard>
                        </MessageItemEmbedded>
                      );
                    })()
                  : null}

                {hasThreadSummary || msg.linkedTasks.length > 0 ? (
                  <MessageItemFooter className="mt-1.5 flex flex-col items-start gap-2">
                    {hasThreadSummary ? (
                      <MessageReplies onClick={() => onOpenThread?.(msg.id)}>
                        <MessageRepliesSummary>
                          <MessageRepliesSummaryItem className="gap-1.5">
                            <span className="inline-flex w-[19px] shrink-0 items-center justify-center">
                              <MessageSquareReply className="size-3.5" />
                            </span>
                            <span>
                              {msg.replyCount > 0
                                ? t(
                                    `${String(msg.replyCount)} 条线程回复`,
                                    `${String(msg.replyCount)} thread ${msg.replyCount === 1 ? "reply" : "replies"}`,
                                  )
                                : t("正在线程中回复…", "Replying in thread…")}
                            </span>
                          </MessageRepliesSummaryItem>
                        </MessageRepliesSummary>

                        {(msg.recentReplies ?? []).map((rep) => {
                          const repAgent =
                            rep.authorId === "me"
                              ? null
                              : agents.find(
                                  (a) => a.id === rep.authorId || a.handle === rep.authorId,
                                );
                          const repSender =
                            rep.authorId === "me"
                              ? meLabel
                              : (repAgent?.name ?? rep.authorId);
                          const cleanRepPreview = (rep.preview || "")
                            .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
                            .replace(/\*\*([^*]+)\*\*/g, "$1");
                          return (
                            <MessageRepliesItem
                              key={rep.id}
                              className="min-h-5 items-center"
                            >
                              <ActorAvatar
                                actorId={rep.authorId}
                                agents={agents}
                                size="2xs"
                              />
                              <MessageRepliesItemSender className="leading-5">
                                {repSender}
                              </MessageRepliesItemSender>
                              <MessageRepliesItemContent className="leading-5">
                                {cleanRepPreview || t("（附件消息）", "(Attachment)")}
                              </MessageRepliesItemContent>
                              <MessageRepliesItemTime
                                className="leading-5"
                                dateTime={new Date(rep.createdAt).toISOString()}
                              >
                                {formatTime(rep.createdAt)}
                              </MessageRepliesItemTime>
                            </MessageRepliesItem>
                          );
                        })}

                        {activeThreadStreams.map((st) => {
                          const stAgent = agents.find((a) => a.id === st.agentId);
                          const stName = stAgent?.name ?? st.agentId;
                          const stPreview =
                            (!st.repliedViaCli && st.streamingText.trim()) ||
                            st.activeToolTitle ||
                            t("正在思考并准备回复…", "Thinking…");
                          return (
                            <MessageRepliesItem
                              key={st.turnId}
                              className="min-h-5 items-center"
                            >
                              <ActorAvatar
                                actorId={st.agentId}
                                agents={agents}
                                size="2xs"
                              />
                              <MessageRepliesItemSender className="leading-5">
                                {stName}
                              </MessageRepliesItemSender>
                              <MessageRepliesItemContent className="leading-5">
                                {stPreview
                                  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
                                  .replace(/\*\*([^*]+)\*\*/g, "$1")
                                  .replace(/\s+/g, " ")
                                  .slice(0, 120)}
                              </MessageRepliesItemContent>
                              <Spinner className="ml-auto size-3 shrink-0" />
                            </MessageRepliesItem>
                          );
                        })}
                      </MessageReplies>
                    ) : null}

                    {msg.linkedTasks.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {msg.linkedTasks.map((tItem) => (
                          <Badge
                            key={tItem.id}
                            data-testid="message-task-badge"
                            variant={
                              tItem.status === "done"
                                ? "success"
                                : tItem.status === "in_progress"
                                  ? "busy"
                                  : tItem.status === "in_review"
                                    ? "information"
                                    : "default"
                            }
                            appearance="soft"
                            className="cursor-pointer"
                            onClick={() => onOpenTask?.(tItem.id)}
                          >
                            <ListTodo className="mr-1 inline size-3" />
                            <TextMono size="meta">{tItem.ref}</TextMono>
                            <span className="ml-1 max-w-44 truncate">{tItem.title}</span>
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </MessageItemFooter>
                ) : null}
              </MessageItemContent>

              <MessageItemToolbar className="opacity-0 transition-opacity group-hover:opacity-100">
                {msg.bodyMd ? (
                  <MessageItemToolbarButton
                    aria-label={t("复制消息内容", "Copy message")}
                    title={t("复制消息内容", "Copy message")}
                    onClick={() => handleCopy(msg)}
                  >
                    {copiedId === msg.id ? (
                      <Check className="size-3.5" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </MessageItemToolbarButton>
                ) : null}
                {isMe ? (
                  <MessageItemToolbarButton
                    aria-label={t("编辑消息", "Edit message")}
                    title={t("编辑消息", "Edit message")}
                    onClick={() => {
                      setEditingId(msg.id);
                      setEditingBody(msg.bodyMd);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </MessageItemToolbarButton>
                ) : null}
                {showThreadButton && onOpenThread ? (
                  <MessageItemToolbarButton
                    data-testid="reply-in-thread"
                    aria-label={t("在线程中回复", "Reply in thread")}
                    title={t("在线程中回复", "Reply in thread")}
                    onClick={() => onOpenThread(msg.id)}
                  >
                    <MessageSquareReply className="size-3.5" />
                  </MessageItemToolbarButton>
                ) : null}
                {onCreateTaskFromMessage ? (
                  <MessageItemToolbarButton
                    aria-label={t("转为任务", "Create task")}
                    title={t("从此消息创建任务", "Create task from message")}
                    onClick={() => onCreateTaskFromMessage(msg)}
                  >
                    <ListTodo className="size-3.5" />
                  </MessageItemToolbarButton>
                ) : null}
                <MessageItemToolbarButton
                  aria-label={t("删除消息", "Delete message")}
                  title={t("删除消息", "Delete message")}
                  onClick={() => void window.raftLocal.deleteMessage(msg.id)}
                >
                  <Trash2 className="size-3.5" />
                </MessageItemToolbarButton>
              </MessageItemToolbar>
            </MessageItem>
          </div>
        );
      })}

      {liveStreams.map((stream) => {
        const agent = agents.find((a) => a.id === stream.agentId);
        const senderName = agent?.name ?? stream.agentId;
        const showStreamingMd =
          !stream.repliedViaCli && stream.streamingText.trim().length > 0;

        return (
          <MessageItem key={stream.turnId} className="px-4 py-2">
            <MessageItemGutter>
              <MessageItemAvatarSlot>
                <button
                  type="button"
                  className="cursor-pointer"
                  onClick={() => {
                    if (agent && onOpenAgent) onOpenAgent(agent.id);
                  }}
                >
                  <ActorAvatar
                    actorId={stream.agentId}
                    agents={agents}
                    size="md"
                    showPresence
                  />
                </button>
              </MessageItemAvatarSlot>
            </MessageItemGutter>

            <MessageItemContent>
              <MessageItemHeader className="items-center py-0.5">
                <MessageItemSenderGroup className="items-center">
                  <MessageItemSenderButton
                    onClick={() => {
                      if (agent && onOpenAgent) onOpenAgent(agent.id);
                    }}
                  >
                    {senderName}
                  </MessageItemSenderButton>
                  <MessageItemSenderBadges>
                    {renderAgentIdentityBadges(agent)}
                  </MessageItemSenderBadges>
                </MessageItemSenderGroup>

                <Button
                  size="compact"
                  variant="danger-outline"
                  onClick={() =>
                    void window.raftLocal.stopAgent(
                      stream.agentId,
                      stream.sessionScopeKey,
                    )
                  }
                >
                  <Square className="size-2.5" />
                  {t("停止", "Stop")}
                </Button>
              </MessageItemHeader>

              <MessageItemBody className="space-y-1.5">
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line-seam bg-fill-subtle px-2.5 py-1">
                  <Spinner className="size-3 shrink-0" />
                  <TextMono size="meta" className="shrink-0">
                    {stream.activeToolTitle ??
                      (showStreamingMd
                        ? t("实时生成中", "Generating")
                        : t("思考中", "Thinking"))}
                  </TextMono>
                  {stream.activeToolDetail ? (
                    <TextMono
                      size="meta"
                      variant="note"
                      className="max-w-md truncate"
                    >
                      {stream.activeToolDetail.replace(/\*\*/g, "")}
                    </TextMono>
                  ) : null}
                </div>

                {showStreamingMd ? (
                  <MarkdownView
                    content={stream.streamingText}
                    agents={agents}
                    onClickAgent={onOpenAgent}
                  />
                ) : null}
              </MessageItemBody>
            </MessageItemContent>
          </MessageItem>
        );
      })}
      {footerContent}
    </>
  );

  if (bare) {
    return itemsContent;
  }

  return <MessageList className="py-3">{itemsContent}</MessageList>;
}
