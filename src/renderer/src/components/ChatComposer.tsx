import { useRef, useState } from "react";
import {
  Button,
  Composer,
  ComposerActions,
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
import { AtSign, ListTodo, SendHorizontal } from "lucide-react";
import { detectMentionTrigger, filterMentionAgents } from "@shared/mentions";
import type { AgentProfile } from "@shared/models";
import { ActorAvatar } from "./ActorAvatar";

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
  onSend: (bodyMd: string, asTask: boolean) => Promise<void>;
  onOpenAgent?: (agentId: string) => void;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const composerBoxRef = useRef<HTMLDivElement | null>(null);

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

  const handleSubmit = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await onSend(body, asTask);
      suggestions.clear();
      if (asTask && onToggleAsTask) {
        onToggleAsTask(false);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div ref={composerBoxRef} className="relative w-full min-w-0 flex-1">
      {workingAgents.length > 0 ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-2 px-1">
          <Status presence="busy" size="sm" />
          <TextSans size="small" variant="note">
            {workingAgents.map((a) => `@${a.handle}`).join("、")} 正在工作…
          </TextSans>
          {workingAgents.map((a) => (
            <Button
              key={a.id}
              variant="ghost"
              size="xs"
              onClick={() => onOpenAgent?.(a.id)}
            >
              查看步骤
            </Button>
          ))}
        </div>
      ) : null}

      {suggestions.open ? (
        <ComposerSuggestionList
          anchor={composerBoxRef}
          {...suggestions.getListProps({ "aria-label": "提及本地 Agent" })}
        >
          <ComposerSuggestionGroup>
            <ComposerSuggestionGroupLabel>
              本地 Agent（↑↓ 选择，Enter 或 Tab 补全）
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
        <Composer>
          <ComposerInput
            placeholder={placeholder}
            rows={2}
            className="w-full"
            wrapperClassName="max-h-44 w-full"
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
                onClick={triggerMentionAtCaret}
              >
                <AtSign className="mr-1 size-3.5" />
                提及 Agent
              </Button>
              {allowCreateAsTask ? (
                <Button
                  type="button"
                  variant={asTask ? "accent" : "ghost"}
                  size="xs"
                  onClick={() => onToggleAsTask?.(!asTask)}
                >
                  <ListTodo className="mr-1 size-3.5" />
                  同时建任务
                </Button>
              ) : null}
            </ComposerMeta>
            <ComposerActions>
              <ComposerSubmit
                size="sm"
                disabled={!text.trim() || sending}
                loading={sending}
                loadingLabel="发送中"
              >
                <SendHorizontal className="mr-1 size-3.5" />
                发送
              </ComposerSubmit>
            </ComposerActions>
          </ComposerToolbar>
        </Composer>
      </ComposerRoot>
    </div>
  );
}
