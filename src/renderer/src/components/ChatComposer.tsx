import { useRef, useState } from "react";
import {
  Button,
  Composer,
  ComposerActions,
  ComposerAttachment,
  ComposerAttachmentBody,
  ComposerAttachmentFile,
  ComposerAttachmentImage,
  ComposerAttachmentMeta,
  ComposerAttachmentRemove,
  ComposerAttachments,
  ComposerAttachmentTitle,
  ComposerDropOverlay,
  ComposerDropOverlayPrompt,
  ComposerInput,
  ComposerMeta,
  ComposerRoot,
  ComposerSubmit,
  ComposerSuggestionAside,
  ComposerSuggestionContent,
  ComposerSuggestionGroup,
  ComposerSuggestionGroupLabel,
  ComposerSuggestionIcon,
  ComposerSuggestionList,
  ComposerSuggestionMeta,
  ComposerSuggestionOption,
  ComposerSuggestionTitle,
  ComposerToolbar,
  Status,
  TextSans,
  useComposerSuggestions,
} from "@botiverse/raft-ui";
import {
  AtSign,
  FileText,
  ListTodo,
  Paperclip,
  SendHorizontal,
  Square,
  X,
} from "lucide-react";
import { detectMentionTrigger, filterMentionAgents } from "@shared/mentions";
import type { AgentProfile, MessageAttachmentItem } from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";
import { useI18n } from "../i18n";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatComposer({
  placeholder,
  agents,
  workingAgentIds = [],
  allowCreateAsTask = false,
  asTask = false,
  onToggleAsTask,
  onSend,
  onOpenAgent,
}: {
  placeholder: string;
  agents: AgentProfile[];
  workingAgentIds?: string[];
  allowCreateAsTask?: boolean;
  asTask?: boolean;
  onToggleAsTask?: (val: boolean) => void;
  onSend: (
    bodyMd: string,
    asTask: boolean,
    attachments: MessageAttachmentItem[],
  ) => Promise<void>;
  onOpenAgent?: (agentId: string) => void;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<MessageAttachmentItem[]>([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const composerBoxRef = useRef<HTMLDivElement | null>(null);
  const { isZh, t } = useI18n();

  const suggestions = useComposerSuggestions<AgentProfile>({
    value: text,
    onValueChange: setText,
    detectTrigger: detectMentionTrigger,
    getItems: (match) => filterMentionAgents(agents, match.query),
    getItemText: (item) => `@${item.handle} `,
  });

  const workingAgents = workingAgentIds
    .map((id) => agents.find((a) => a.id === id))
    .filter((a): a is AgentProfile => Boolean(a));

  const ingestFileList = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const saved: MessageAttachmentItem[] = [];
    for (const file of arr) {
      const buf = await file.arrayBuffer();
      const fallbackName = file.type.startsWith("image/")
        ? `screenshot-${String(Date.now())}.png`
        : "attachment";
      const item = await window.raftLocal.saveAttachment({
        fileName: file.name || fallbackName,
        mimeType: file.type || "application/octet-stream",
        bytes: new Uint8Array(buf),
      });
      saved.push(item);
    }
    if (saved.length > 0) {
      setAttachments((prev) => [...prev, ...saved]);
    }
  };

  const triggerMentionAtCaret = () => {
    const el = suggestions.inputRef.current;
    if (!el) return;
    el.focus();
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? start;
    const before = text.slice(0, start);
    if (before.endsWith("@")) {
      el.setSelectionRange(start, start);
      el.dispatchEvent(new Event("select", { bubbles: true }));
      return;
    }
    const needSpace = before.length > 0 && !/[\s([{"'，。！？、：；]$/.test(before);
    const insertStr = `${needSpace ? " " : ""}@`;
    const nextVal = `${before}${insertStr}${text.slice(end)}`;
    const nextCaret = before.length + insertStr.length;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(el, nextVal);
      el.setSelectionRange(nextCaret, nextCaret);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      setText(nextVal);
    }
  };

  const canSend = Boolean(text.trim() || attachments.length > 0) && !sending;

  const handleSubmit = async () => {
    const body = text.trim();
    if ((!body && attachments.length === 0) || sending) return;
    setSending(true);
    try {
      await onSend(body, asTask, attachments);
      suggestions.clear();
      setAttachments([]);
      if (asTask && onToggleAsTask) {
        onToggleAsTask(false);
      }
    } finally {
      setSending(false);
    }
  };

  const workingListText = workingAgents
    .map((a) => `@${a.handle}`)
    .join(isZh ? "、" : ", ");

  return (
    <div
      ref={composerBoxRef}
      className="relative w-full min-w-0 flex-1"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragging(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
        }
      }}
      onDragLeave={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragging(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          dragDepthRef.current = 0;
          setDragging(false);
          void ingestFileList(e.dataTransfer.files);
        }
      }}
    >
      {workingAgents.length > 0 ? (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <Status presence="busy" size="sm" />
            <TextSans size="small" variant="note">
              {t(`${workingListText} 正在工作…`, `${workingListText} working…`)}
            </TextSans>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {workingAgents.map((a) => (
              <div key={a.id} className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => onOpenAgent?.(a.id)}
                >
                  {t("查看步骤", "View steps")}
                </Button>
                <Button
                  type="button"
                  variant="danger-outline"
                  size="xs"
                  onClick={() => void window.raftLocal.stopAgent(a.id)}
                >
                  <Square className="mr-1 size-3" />
                  {t(`停止 @${a.handle}`, `Stop @${a.handle}`)}
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {suggestions.open ? (
        <ComposerSuggestionList
          anchor={composerBoxRef}
          {...suggestions.getListProps({
            "aria-label": t("提及频道内 Agent", "Mention channel Agent"),
          })}
        >
          <ComposerSuggestionGroup>
            <ComposerSuggestionGroupLabel>
              {t(
                "频道内的本地 Agent（↑↓ 选择，Enter 或 Tab 补全）",
                "Channel Agents (↑↓ to select, Enter or Tab to complete)",
              )}
            </ComposerSuggestionGroupLabel>
            {suggestions.items.map((ag, index) => (
              <ComposerSuggestionOption
                key={ag.id}
                {...suggestions.getOptionProps(ag, index)}
              >
                <ComposerSuggestionIcon variant="avatar">
                  <ActorAvatar
                    actorId={ag.id}
                    agents={agents}
                    size="2xs"
                    showPresence
                  />
                </ComposerSuggestionIcon>
                <ComposerSuggestionContent>
                  <ComposerSuggestionTitle>@{ag.handle}</ComposerSuggestionTitle>
                  <ComposerSuggestionMeta>
                    {ag.name !== ag.handle ? ag.name : (ag.description || "")}
                  </ComposerSuggestionMeta>
                </ComposerSuggestionContent>
                <ComposerSuggestionAside>
                  <ComposerSuggestionMeta variant="code">
                    {ag.runtimeId}
                    {ag.modelId ? ` · ${ag.modelId}` : ""}
                  </ComposerSuggestionMeta>
                </ComposerSuggestionAside>
              </ComposerSuggestionOption>
            ))}
          </ComposerSuggestionGroup>
        </ComposerSuggestionList>
      ) : null}

      <ComposerRoot
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <Composer className="relative">
          {dragging ? (
            <ComposerDropOverlay>
              <ComposerDropOverlayPrompt>
                {t(
                  "松开鼠标添加图片或文件附件",
                  "Drop images or files to attach",
                )}
              </ComposerDropOverlayPrompt>
            </ComposerDropOverlay>
          ) : null}

          {attachments.length > 0 ? (
            <ComposerAttachments className="flex flex-wrap gap-2 px-3 pt-2.5">
              {attachments.map((att) => (
                <ComposerAttachment key={att.id}>
                  {att.isImage ? (
                    <ComposerAttachmentImage>
                      <img
                        src={att.mediaUrl}
                        alt={att.fileName}
                        className="size-full object-cover"
                      />
                    </ComposerAttachmentImage>
                  ) : (
                    <ComposerAttachmentFile>
                      <FileText className="size-4" />
                    </ComposerAttachmentFile>
                  )}
                  <ComposerAttachmentBody>
                    <ComposerAttachmentTitle>{att.fileName}</ComposerAttachmentTitle>
                    <ComposerAttachmentMeta>
                      {formatBytes(att.sizeBytes)}
                    </ComposerAttachmentMeta>
                  </ComposerAttachmentBody>
                  <ComposerAttachmentRemove
                    aria-label={t(`移除 ${att.fileName}`, `Remove ${att.fileName}`)}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                  >
                    <X className="size-3" />
                  </ComposerAttachmentRemove>
                </ComposerAttachment>
              ))}
            </ComposerAttachments>
          ) : null}

          <ComposerInput
            placeholder={placeholder}
            rows={2}
            className="w-full"
            wrapperClassName="max-h-44 w-full"
            onPaste={(e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              const files: File[] = [];
              for (const item of Array.from(items)) {
                if (item.kind === "file") {
                  const file = item.getAsFile();
                  if (file) files.push(file);
                }
              }
              if (files.length > 0) {
                e.preventDefault();
                void ingestFileList(files);
              }
            }}
            {...suggestions.getInputProps({
              onKeyDown: (e) => {
                if (suggestions.open) {
                  return;
                }
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  void handleSubmit();
                }
              },
            })}
          />
          <ComposerToolbar>
            <ComposerMeta className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                title={t(
                  "选择图片或文件（也支持 ⌘V 粘贴截图或拖拽文件）",
                  "Attach images or files (also supports ⌘V paste or drag & drop)",
                )}
                onClick={() => {
                  void window.raftLocal.pickAttachments().then((picked) => {
                    if (picked.length > 0) {
                      setAttachments((prev) => [...prev, ...picked]);
                    }
                  });
                }}
              >
                <Paperclip className="mr-1 size-3.5" />
                {t("附件", "Attach")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={agents.length === 0}
                title={
                  agents.length === 0
                    ? t(
                        "当前频道尚未邀请 Agent，请先邀请成员加入频道",
                        "No Agents in this channel yet — invite an Agent first",
                      )
                    : t("提及频道内的 Agent", "Mention an Agent in this channel")
                }
                onClick={triggerMentionAtCaret}
              >
                <AtSign className="mr-1 size-3.5" />
                {t("提及 Agent", "Mention Agent")}
              </Button>
              {allowCreateAsTask ? (
                <Button
                  type="button"
                  variant={asTask ? "accent" : "ghost"}
                  size="xs"
                  onClick={() => onToggleAsTask?.(!asTask)}
                >
                  <ListTodo className="mr-1 size-3.5" />
                  {t("同时建任务", "Create task")}
                </Button>
              ) : null}
            </ComposerMeta>
            <ComposerActions>
              <ComposerSubmit
                size="sm"
                disabled={!canSend}
                loading={sending}
                loadingLabel={t("发送中", "Sending")}
              >
                <SendHorizontal className="mr-1 size-3.5" />
                {t("发送", "Send")}
              </ComposerSubmit>
            </ComposerActions>
          </ComposerToolbar>
        </Composer>
      </ComposerRoot>
    </div>
  );
}
