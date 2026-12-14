import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentProfile, ChannelInfo } from "@shared/models";

export interface UseCreateTaskFormStateParams {
  open: boolean;
  activeChannelId: string | null;
  channels: ChannelInfo[];
  agents: AgentProfile[];
}

export function useCreateTaskFormState({
  open,
  activeChannelId,
  channels,
  agents,
}: UseCreateTaskFormStateParams) {
  const publicChannels = useMemo(
    () => channels.filter((c) => c.kind === "channel"),
    [channels],
  );
  const [channelId, setChannelId] = useState<string>(() =>
    activeChannelId && publicChannels.some((c) => c.id === activeChannelId)
      ? activeChannelId
      : (publicChannels[0]?.id ?? "ch_general"),
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;

    const currentIsValid = publicChannels.some((c) => c.id === channelId);
    if (justOpened || (publicChannels.length > 0 && !currentIsValid)) {
      const nextChannelId =
        activeChannelId && publicChannels.some((c) => c.id === activeChannelId)
          ? activeChannelId
          : (publicChannels[0]?.id ?? "ch_general");
      setChannelId(nextChannelId);
    }
  }, [open, activeChannelId, publicChannels, channelId]);

  const selectedChannel = useMemo(
    () => publicChannels.find((c) => c.id === channelId) ?? publicChannels[0] ?? null,
    [publicChannels, channelId],
  );
  const effectiveChannelId = selectedChannel?.id ?? channelId;

  const channelAgents = useMemo(
    () =>
      agents.filter((a) => Boolean(selectedChannel?.memberIds.includes(a.id))),
    [agents, selectedChannel],
  );

  useEffect(() => {
    setAssigneeIds((prev) => {
      const filtered = prev.filter(
        (id) => id === "me" || channelAgents.some((a) => a.id === id),
      );
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [channelAgents]);

  const toggleCreateAssignee = (actorId: string) => {
    setAssigneeIds((prev) =>
      prev.includes(actorId) ? prev.filter((id) => id !== actorId) : [...prev, actorId],
    );
  };

  return {
    publicChannels,
    channelId,
    effectiveChannelId,
    setChannelId,
    selectedChannel,
    channelAgents,
    title,
    setTitle,
    description,
    setDescription,
    assigneeIds,
    setAssigneeIds,
    toggleCreateAssignee,
  };
}
