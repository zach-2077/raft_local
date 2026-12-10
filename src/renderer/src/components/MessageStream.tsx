import {
  Badge,
  Button,
  EmptyState,
  EmptyStateContent,
  EmptyStateIcon,
  EmptyStateTitle,
  MessageActionCard,
  MessageActionCardActions,
  MessageActionCardContent,
  MessageActionCardHeader,
  MessageActionCardHeaderDescription,
  MessageActionCardHeaderTitle,
  helperText,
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
  TextMono,
} from "@botiverse/raft-ui";
import {
  Bot,
  FileCode2,
  ListTodo,
  MessageSquare,
  MessageSquareReply,
  ShieldAlert,
} from "lucide-react";
import type { AgentProfile, ChatMessage } from "@shared/models";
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

export function MessageStream({
  messages,
  agents,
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
  showThreadButton?: boolean;
  onOpenThread?: (messageId: string) => void;
  onOpenAgent?: (agentId: string) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onCreateTaskFromMessage?: (message: ChatMessage) => void;
  onResolveLoopBreaker?: (messageId: string, decision: "continue" | "stop") => void;
}) {
  if (messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <EmptyState>
          <EmptyStateContent>
            <EmptyStateIcon>
              <MessageSquare className="size-6" />
            </EmptyStateIcon>
            <EmptyStateTitle>还没有消息，输入 @agent 即可唤醒本地 Agent 协作</EmptyStateTitle>
          </EmptyStateContent>
        </EmptyState>
      </div>
    );
  }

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
                  </MessageItemTime>
                </MessageItemHeader>

                <MessageItemBody>
                  <MarkdownView
                    content={msg.bodyMd}
                    agents={agents}
                    onClickAgent={onOpenAgent}
                  />
                </MessageItemBody>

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
              </MessageItemToolbar>
            </MessageItem>
          </div>
        );
      })}
    </MessageList>
  );
}
