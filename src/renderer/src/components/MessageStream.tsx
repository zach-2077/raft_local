import { useState } from "react";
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
  MessageRepliesSummary,
  Spinner,
  Textarea,
  TextMono,
  TextSans,
} from "@botiverse/raft-ui";
import {
  Bot,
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

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDay(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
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
  showThreadButton = true,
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
  showThreadButton?: boolean;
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

  if (messages.length === 0 && liveStreams.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <EmptyState>
          <EmptyStateContent>
            <EmptyStateIcon>
              <MessageSquare className="size-6" />
            </EmptyStateIcon>
            <EmptyStateTitle>
              还没有消息，输入 @agent 即可唤醒本地 Agent 协作（支持 ⌘V 粘贴截图）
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

  return (
    <MessageList className="py-3">
      {messages.map((msg) => {
        const day = formatDay(msg.createdAt);
        const showDayDivider = day !== lastDay;
        lastDay = day;

        const isMe = msg.authorId === "me";
        const agent = isMe
          ? null
          : agents.find((a) => a.id === msg.authorId || a.handle === msg.authorId);
        const senderName = isMe ? "You" : (agent?.name ?? msg.authorId);
        const isEditing = editingId === msg.id;

        const imageAttachments = (msg.attachments ?? []).filter((a) => a.isImage);
        const fileAttachments = (msg.attachments ?? []).filter((a) => !a.isImage);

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
                      if (agent && onOpenAgent) onOpenAgent(agent.id);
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
                <MessageItemHeader>
                  <MessageItemSenderGroup>
                    <MessageItemSenderButton
                      onClick={() => {
                        if (agent && onOpenAgent) onOpenAgent(agent.id);
                      }}
                    >
                      {senderName}
                    </MessageItemSenderButton>
                    <MessageItemSenderBadges>
                      {isMe ? (
                        <Badge variant="you" appearance="soft">
                          You
                        </Badge>
                      ) : (
                        <>
                          <Badge variant="default" appearance="soft">
                            <Bot className="mr-1 inline size-3" />
                            Agent
                          </Badge>
                          {agent ? (
                            <Badge variant="default" appearance="outline">
                              {agent.runtimeId}
                            </Badge>
                          ) : null}
                        </>
                      )}
                    </MessageItemSenderBadges>
                  </MessageItemSenderGroup>
                  <MessageItemTime
                    dateTime={new Date(msg.createdAt).toISOString()}
                    title={new Date(msg.createdAt).toLocaleString()}
                  >
                    {formatTime(msg.createdAt)}
                    {msg.editedAt ? " (已编辑)" : ""}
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
                          保存 (⌘↵)
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setEditingId(null)}
                        >
                          取消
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
                        title={`点击打开 ${att.fileName}`}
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
                            连续自动对话保护已触发
                          </MessageActionCardHeaderTitle>
                          <MessageActionCardHeaderDescription>
                            {helperText(
                              `暂停唤醒：${msg.actionCard.pausedMentions.map((h) => `@${h}`).join(" ")}`,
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
                              继续 4 轮
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onResolveLoopBreaker?.(msg.id, "stop")}
                            >
                              保持停止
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
                                ? "已批准继续 4 轮"
                                : "已停止自动接力"}
                            </Badge>
                          </div>
                        )}
                      </MessageActionCardContent>
                    </MessageActionCard>
                  </MessageItemEmbedded>
                ) : null}

                {msg.actionCard?.kind === "artifact_published" ? (
                  <MessageItemEmbedded className="mt-2 max-w-md">
                    <MessageActionCard>
                      <MessageActionCardContent>
                        <MessageActionCardHeader>
                          <MessageActionCardHeaderTitle>
                            <FileCode2 className="mr-1.5 inline size-4" />
                            {msg.actionCard.title}{" "}
                            <Badge variant="accent" appearance="soft">
                              v{msg.actionCard.version}
                            </Badge>
                          </MessageActionCardHeaderTitle>
                          <MessageActionCardHeaderDescription>
                            {helperText(
                              `${msg.actionCard.artifactKind.toUpperCase()} 产物${msg.actionCard.note ? ` · ${msg.actionCard.note}` : ""}`,
                              { why: "audience", about: "artifact revision" },
                            )}
                          </MessageActionCardHeaderDescription>
                        </MessageActionCardHeader>
                        <MessageActionCardActions>
                          <Button
                            variant="default"
                            size="sm"
                            onClick={() => {
                              if (msg.actionCard?.kind === "artifact_published") {
                                onOpenArtifact?.(msg.actionCard.artifactId);
                              }
                            }}
                          >
                            在侧栏打开预览
                          </Button>
                        </MessageActionCardActions>
                      </MessageActionCardContent>
                    </MessageActionCard>
                  </MessageItemEmbedded>
                ) : null}

                {msg.replyCount > 0 || msg.linkedTasks.length > 0 ? (
                  <MessageItemFooter className="mt-1.5 flex flex-wrap items-center gap-2">
                    {showThreadButton && msg.replyCount > 0 ? (
                      <MessageReplies onClick={() => onOpenThread?.(msg.id)}>
                        <MessageRepliesSummary>
                          {msg.replyCount} 条线程回复
                        </MessageRepliesSummary>
                      </MessageReplies>
                    ) : null}

                    {msg.linkedTasks.map((t) => (
                      <Badge
                        key={t.id}
                        variant={
                          t.status === "done"
                            ? "success"
                            : t.status === "in_progress"
                              ? "busy"
                              : "default"
                        }
                        appearance="soft"
                        className="cursor-pointer"
                        onClick={() => onOpenTask?.(t.id)}
                      >
                        <ListTodo className="mr-1 inline size-3" />
                        <TextMono size="meta">{t.ref}</TextMono>
                        <span className="ml-1 max-w-44 truncate">{t.title}</span>
                      </Badge>
                    ))}
                  </MessageItemFooter>
                ) : null}
              </MessageItemContent>

              <MessageItemToolbar className="opacity-0 transition-opacity group-hover:opacity-100">
                {msg.bodyMd ? (
                  <MessageItemToolbarButton
                    aria-label="复制消息内容"
                    title="复制消息内容"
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
                    aria-label="编辑消息"
                    title="编辑消息"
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
                    aria-label="在线程中回复"
                    title="在线程中回复"
                    onClick={() => onOpenThread(msg.id)}
                  >
                    <MessageSquareReply className="size-3.5" />
                  </MessageItemToolbarButton>
                ) : null}
                {onCreateTaskFromMessage ? (
                  <MessageItemToolbarButton
                    aria-label="转为任务"
                    title="从此消息创建任务"
                    onClick={() => onCreateTaskFromMessage(msg)}
                  >
                    <ListTodo className="size-3.5" />
                  </MessageItemToolbarButton>
                ) : null}
                <MessageItemToolbarButton
                  aria-label="删除消息"
                  title="删除消息"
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
              <MessageItemHeader>
                <MessageItemSenderGroup>
                  <MessageItemSenderButton
                    onClick={() => {
                      if (agent && onOpenAgent) onOpenAgent(agent.id);
                    }}
                  >
                    {senderName}
                  </MessageItemSenderButton>
                  <MessageItemSenderBadges>
                    <Badge variant="busy" appearance="soft">
                      <Spinner className="mr-1 inline size-3" />
                      实时生成中
                    </Badge>
                    {agent ? (
                      <Badge variant="default" appearance="outline">
                        {agent.runtimeId}
                      </Badge>
                    ) : null}
                  </MessageItemSenderBadges>
                </MessageItemSenderGroup>

                <Button
                  size="compact"
                  variant="danger-outline"
                  onClick={() => void window.raftLocal.stopAgent(stream.agentId)}
                >
                  <Square className="mr-1 size-2.5" />
                  停止
                </Button>
              </MessageItemHeader>

              <MessageItemBody className="space-y-1.5">
                {stream.activeToolTitle ? (
                  <div className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-line-seam bg-fill-subtle px-2.5 py-1">
                    <Spinner className="size-3 shrink-0" />
                    <TextMono size="meta" className="shrink-0">
                      {stream.activeToolTitle}
                    </TextMono>
                    {stream.activeToolDetail ? (
                      <TextMono
                        size="meta"
                        variant="note"
                        className="max-w-md truncate"
                      >
                        {stream.activeToolDetail}
                      </TextMono>
                    ) : null}
                  </div>
                ) : null}

                {showStreamingMd ? (
                  <MarkdownView
                    content={stream.streamingText}
                    agents={agents}
                    onClickAgent={onOpenAgent}
                  />
                ) : !stream.activeToolTitle ? (
                  <TextSans size="small" variant="note">
                    正在思考并准备回复…
                  </TextSans>
                ) : null}
              </MessageItemBody>
            </MessageItemContent>
          </MessageItem>
        );
      })}
    </MessageList>
  );
}
