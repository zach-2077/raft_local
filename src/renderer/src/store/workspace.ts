import { create } from "zustand";
import type {
  ActivityFeedEntry,
  AgentActivityStep,
  AgentProfile,
  ArtifactDetail,
  ArtifactItem,
  ChannelInfo,
  ChatMessage,
  LiveAgentStream,
  ManagedProcInfo,
  RuntimeAvailability,
  TaskItem,
  WorkspacePreferences,
} from "@shared/models";

export type RailDestination =
  | "chat"
  | "activity"
  | "tasks"
  | "artifacts"
  | "agents"
  | "settings";

export type RightColumnState =
  | { kind: "thread"; rootMessageId: string }
  | { kind: "channel_tasks" }
  | { kind: "artifact"; artifactId: string }
  | { kind: "agent_profile"; agentId: string }
  | { kind: "channel_details" }
  | null;

interface WorkspaceState {
  ready: boolean;
  dataDir: string;
  computerName: string;
  destination: RailDestination;
  activeChannelId: string | null;
  rightColumn: RightColumnState;
  rightColumnExpanded: boolean;

  agents: AgentProfile[];
  channels: ChannelInfo[];
  tasks: TaskItem[];
  artifacts: ArtifactItem[];
  runtimes: RuntimeAvailability[];
  workingByChannel: Record<string, string[]>;
  liveStreams: LiveAgentStream[];
  procs: ManagedProcInfo[];
  preferences: WorkspacePreferences;

  messagesByChannel: Record<string, ChatMessage[]>;
  threadMessagesByRoot: Record<string, ChatMessage[]>;
  stepsByAgent: Record<string, AgentActivityStep[]>;
  artifactDetails: Record<string, ArtifactDetail>;
  activityFeed: ActivityFeedEntry[];

  searchOpen: boolean;
  createAgentOpen: boolean;
  editingAgentId: string | null;
  deletingAgentId: string | null;
  createChannelOpen: boolean;
  editingChannelId: string | null;
  deletingChannelId: string | null;
  inviteChannelAgentsId: string | null;
  createTaskOpen: boolean;
  createArtifactOpen: boolean;
  deletingArtifactId: string | null;
  composerAsTask: boolean;

  init(): Promise<() => void>;
  setDestination(dest: RailDestination): void;
  selectChannel(channelId: string): Promise<void>;
  setRightColumn(col: RightColumnState): void;
  setRightColumnExpanded(expanded: boolean): void;
  openThread(rootMessageId: string): Promise<void>;
  openTaskDetail(taskId: string): Promise<void>;
  openArtifact(artifactId: string): Promise<void>;
  openAgentProfile(agentId: string): Promise<void>;
  refreshActivity(): Promise<void>;
  loadChannelMessages(channelId: string): Promise<void>;

  setSearchOpen(open: boolean): void;
  setCreateAgentOpen(open: boolean): void;
  setEditingAgentId(agentId: string | null): void;
  setDeletingAgentId(agentId: string | null): void;
  setCreateChannelOpen(open: boolean): void;
  setEditingChannelId(channelId: string | null): void;
  setDeletingChannelId(channelId: string | null): void;
  setInviteChannelAgentsId(channelId: string | null): void;
  setCreateTaskOpen(open: boolean): void;
  setCreateArtifactOpen(open: boolean): void;
  setDeletingArtifactId(artifactId: string | null): void;
  setComposerAsTask(val: boolean): void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  ready: false,
  dataDir: "",
  computerName: "Local Mac",
  destination: "chat",
  activeChannelId: null,
  rightColumn: null,
  rightColumnExpanded: false,

  agents: [],
  channels: [],
  tasks: [],
  artifacts: [],
  runtimes: [],
  workingByChannel: {},
  liveStreams: [],
  procs: [],
  preferences: {
    desktopNotifications: true,
    language: "zh",
    replyInThread: true,
    userName: "",
    userAvatarSeed: null,
    userAvatarImageUrl: null,
    fontFamily: "system",
    fontSize: 14,
  },

  messagesByChannel: {},
  threadMessagesByRoot: {},
  stepsByAgent: {},
  artifactDetails: {},
  activityFeed: [],

  searchOpen: false,
  createAgentOpen: false,
  editingAgentId: null,
  deletingAgentId: null,
  createChannelOpen: false,
  editingChannelId: null,
  deletingChannelId: null,
  inviteChannelAgentsId: null,
  createTaskOpen: false,
  createArtifactOpen: false,
  deletingArtifactId: null,
  composerAsTask: false,

  async init() {
    const snap = await window.raftLocal.getSnapshot();
    const defaultChannel =
      snap.channels.find((c) => c.slug === "general") ?? snap.channels[0] ?? null;

    set({
      ready: true,
      dataDir: snap.dataDir,
      computerName: snap.computerName,
      agents: snap.agents,
      channels: snap.channels,
      tasks: snap.tasks,
      artifacts: snap.artifacts,
      runtimes: snap.runtimes,
      workingByChannel: snap.workingByChannel,
      liveStreams: snap.liveStreams,
      procs: snap.procs,
      preferences: snap.preferences,
      activeChannelId: defaultChannel?.id ?? null,
    });

    if (defaultChannel) {
      await get().loadChannelMessages(defaultChannel.id);
    }

    const unsubscribe = window.raftLocal.subscribe((ev) => {
      if (ev.type === "snapshot") {
        const s = ev.snapshot;
        const currActive = get().activeChannelId;
        const stillExists = s.channels.some((c) => c.id === currActive);
        const rc = get().rightColumn;
        const nextRightColumn =
          (rc?.kind === "agent_profile" && !s.agents.some((a) => a.id === rc.agentId)) ||
          (rc?.kind === "artifact" && !s.artifacts.some((a) => a.id === rc.artifactId))
            ? null
            : rc;
        const currEditing = get().editingAgentId;
        const currDeleting = get().deletingAgentId;
        const currEditCh = get().editingChannelId;
        const currDelCh = get().deletingChannelId;
        const currInviteCh = get().inviteChannelAgentsId;
        const currDelArtifact = get().deletingArtifactId;
        const validArtifactIds = new Set(s.artifacts.map((a) => a.id));
        const prevArtifactDetails = get().artifactDetails;
        const nextArtifactDetails: Record<string, ArtifactDetail> = {};
        for (const [id, detail] of Object.entries(prevArtifactDetails)) {
          if (validArtifactIds.has(id)) {
            nextArtifactDetails[id] = detail;
          }
        }
        const nextActiveChannelId = stillExists ? currActive : (s.channels[0]?.id ?? null);
        set({
          dataDir: s.dataDir,
          computerName: s.computerName,
          agents: s.agents,
          channels: s.channels,
          tasks: s.tasks,
          artifacts: s.artifacts,
          artifactDetails: nextArtifactDetails,
          runtimes: s.runtimes,
          workingByChannel: s.workingByChannel,
          liveStreams: s.liveStreams,
          procs: s.procs,
          preferences: s.preferences,
          activeChannelId: nextActiveChannelId,
          rightColumn: nextRightColumn,
          ...(nextRightColumn === null ? { rightColumnExpanded: false } : {}),
          editingAgentId:
            currEditing && s.agents.some((a) => a.id === currEditing) ? currEditing : null,
          deletingAgentId:
            currDeleting && s.agents.some((a) => a.id === currDeleting) ? currDeleting : null,
          editingChannelId:
            currEditCh && s.channels.some((c) => c.id === currEditCh) ? currEditCh : null,
          deletingChannelId:
            currDelCh && s.channels.some((c) => c.id === currDelCh) ? currDelCh : null,
          inviteChannelAgentsId:
            currInviteCh && s.channels.some((c) => c.id === currInviteCh)
              ? currInviteCh
              : null,
          deletingArtifactId:
            currDelArtifact && validArtifactIds.has(currDelArtifact)
              ? currDelArtifact
              : null,
        });
        if (nextActiveChannelId && nextActiveChannelId !== currActive) {
          void get().loadChannelMessages(nextActiveChannelId);
        }
      } else if (ev.type === "message_added" || ev.type === "message_updated") {
        const m = ev.message;
        if (m.threadRootId) {
          void window.raftLocal
            .listMessages(m.channelId, { threadRootId: m.threadRootId })
            .then((msgs) => {
              set((state) => ({
                threadMessagesByRoot: {
                  ...state.threadMessagesByRoot,
                  [m.threadRootId!]: msgs,
                },
              }));
            });
          void get().loadChannelMessages(m.channelId);
        } else {
          void get().loadChannelMessages(m.channelId);
          // Also refresh thread panel if this message is an open thread root
          if (get().threadMessagesByRoot[m.id]) {
            void window.raftLocal
              .listMessages(m.channelId, { threadRootId: m.id })
              .then((msgs) => {
                set((state) => ({
                  threadMessagesByRoot: { ...state.threadMessagesByRoot, [m.id]: msgs },
                }));
              });
          }
        }

        if (get().destination === "chat" && get().activeChannelId === m.channelId) {
          void window.raftLocal.markChannelRead(m.channelId);
        }
      } else if (ev.type === "message_deleted") {
        const rc = get().rightColumn;
        if (rc?.kind === "thread" && rc.rootMessageId === ev.messageId) {
          set({ rightColumn: null });
        }
        if (ev.threadRootId) {
          void window.raftLocal
            .listMessages(ev.channelId, { threadRootId: ev.threadRootId })
            .then((msgs) => {
              set((state) => ({
                threadMessagesByRoot: {
                  ...state.threadMessagesByRoot,
                  [ev.threadRootId!]: msgs,
                },
              }));
            });
        }
        void get().loadChannelMessages(ev.channelId);
      } else if (ev.type === "agent_updated") {
        set((state) => ({
          agents: state.agents.map((a) => (a.id === ev.agent.id ? ev.agent : a)),
        }));
      } else if (ev.type === "agent_step") {
        const { step } = ev;
        set((state) => {
          const prev = state.stepsByAgent[step.agentId] ?? [];
          return {
            stepsByAgent: {
              ...state.stepsByAgent,
              [step.agentId]: [...prev.slice(-250), step],
            },
          };
        });
      } else if (ev.type === "working_changed") {
        set({ workingByChannel: ev.workingByChannel });
      } else if (ev.type === "live_streams_updated") {
        set({ liveStreams: ev.liveStreams });
      } else if (ev.type === "task_updated") {
        set((state) => {
          const exists = state.tasks.some((t) => t.id === ev.task.id);
          const nextTasks = exists
            ? state.tasks.map((t) => (t.id === ev.task.id ? ev.task : t))
            : [ev.task, ...state.tasks];
          return { tasks: nextTasks };
        });
        const activeCh = get().activeChannelId;
        if (activeCh) void get().loadChannelMessages(activeCh);
        const rootId = ev.task.sourceMessageId;
        if (rootId && get().threadMessagesByRoot[rootId]) {
          void window.raftLocal
            .listMessages(ev.task.channelId, { threadRootId: rootId })
            .then((msgs) => {
              set((state) => ({
                threadMessagesByRoot: {
                  ...state.threadMessagesByRoot,
                  [rootId]: msgs,
                },
              }));
            });
        }
      } else if (ev.type === "artifact_updated") {
        set((state) => {
          const exists = state.artifacts.some((a) => a.id === ev.artifact.id);
          const nextArts = exists
            ? state.artifacts.map((a) => (a.id === ev.artifact.id ? ev.artifact : a))
            : [ev.artifact, ...state.artifacts];
          return { artifacts: nextArts };
        });
        void window.raftLocal
          .getArtifact(ev.artifact.id)
          .then((detail) => {
            set((state) => ({
              artifactDetails: { ...state.artifactDetails, [detail.id]: detail },
            }));
          })
          .catch(() => {
            // Artifact may have been deleted concurrently.
          });
      } else if (ev.type === "artifact_deleted") {
        set((state) => {
          const nextDetails = { ...state.artifactDetails };
          delete nextDetails[ev.artifactId];
          const closingRight =
            state.rightColumn?.kind === "artifact" &&
            state.rightColumn.artifactId === ev.artifactId;
          return {
            artifacts: state.artifacts.filter((a) => a.id !== ev.artifactId),
            artifactDetails: nextDetails,
            deletingArtifactId:
              state.deletingArtifactId === ev.artifactId ? null : state.deletingArtifactId,
            ...(closingRight
              ? { rightColumn: null, rightColumnExpanded: false }
              : {}),
          };
        });
      } else if (ev.type === "procs_updated") {
        set({ procs: ev.procs });
      } else if (ev.type === "navigate_channel") {
        void get()
          .selectChannel(ev.channelId)
          .then(() => {
            if (ev.artifactId) {
              void get().openArtifact(ev.artifactId);
            } else if (ev.threadRootId) {
              void get().openThread(ev.threadRootId);
            }
          });
      }
    });

    return unsubscribe;
  },

  setDestination(dest) {
    set({ destination: dest });
    if (dest === "activity") {
      void get().refreshActivity();
    }
  },

  async selectChannel(channelId) {
    set({ destination: "chat", activeChannelId: channelId });
    const rc = get().rightColumn;
    if (rc?.kind === "thread" || rc?.kind === "channel_details") {
      set({ rightColumn: null });
    }
    await get().loadChannelMessages(channelId);
    await window.raftLocal.markChannelRead(channelId);
  },

  setRightColumn(col) {
    set({
      rightColumn: col,
      ...(col === null ? { rightColumnExpanded: false } : {}),
    });
  },

  setRightColumnExpanded(expanded) {
    set({ rightColumnExpanded: expanded });
  },

  async openThread(rootMessageId) {
    const chId = get().activeChannelId;
    set({ rightColumn: { kind: "thread", rootMessageId } });
    if (chId) {
      const msgs = await window.raftLocal.listMessages(chId, { threadRootId: rootMessageId });
      set((state) => ({
        threadMessagesByRoot: { ...state.threadMessagesByRoot, [rootMessageId]: msgs },
      }));
    }
  },

  async openTaskDetail(taskId) {
    let task = get().tasks.find((t) => t.id === taskId);
    if (!task) {
      const all = await window.raftLocal.listTasks();
      task = all.find((t) => t.id === taskId);
    }
    if (!task?.sourceMessageId) return;
    if (get().activeChannelId !== task.channelId) {
      await get().selectChannel(task.channelId);
    }
    await get().openThread(task.sourceMessageId);
  },

  async openArtifact(artifactId) {
    set({ rightColumn: { kind: "artifact", artifactId } });
    try {
      const detail = await window.raftLocal.getArtifact(artifactId);
      set((state) => ({
        artifactDetails: { ...state.artifactDetails, [artifactId]: detail },
      }));
    } catch {
      set((state) => {
        const nextDetails = { ...state.artifactDetails };
        delete nextDetails[artifactId];
        const closingRight =
          state.rightColumn?.kind === "artifact" &&
          state.rightColumn.artifactId === artifactId;
        return {
          artifactDetails: nextDetails,
          ...(closingRight
            ? { rightColumn: null, rightColumnExpanded: false }
            : {}),
        };
      });
    }
  },

  async openAgentProfile(agentId) {
    set({ rightColumn: { kind: "agent_profile", agentId } });
    const steps = await window.raftLocal.getAgentSteps(agentId);
    set((state) => ({
      stepsByAgent: { ...state.stepsByAgent, [agentId]: steps },
    }));
  },

  async refreshActivity() {
    const feed = await window.raftLocal.getActivityFeed();
    set({ activityFeed: feed });
  },

  async loadChannelMessages(channelId) {
    const msgs = await window.raftLocal.listMessages(channelId);
    set((state) => ({
      messagesByChannel: { ...state.messagesByChannel, [channelId]: msgs },
    }));
  },

  setSearchOpen(open) {
    set({ searchOpen: open });
  },
  setCreateAgentOpen(open) {
    set({ createAgentOpen: open });
  },
  setEditingAgentId(agentId) {
    set({ editingAgentId: agentId });
  },
  setDeletingAgentId(agentId) {
    set({ deletingAgentId: agentId });
  },
  setCreateChannelOpen(open) {
    set({ createChannelOpen: open });
  },
  setEditingChannelId(channelId) {
    set({ editingChannelId: channelId });
  },
  setDeletingChannelId(channelId) {
    set({ deletingChannelId: channelId });
  },
  setInviteChannelAgentsId(channelId) {
    set({ inviteChannelAgentsId: channelId });
  },
  setCreateTaskOpen(open) {
    set({ createTaskOpen: open });
  },
  setCreateArtifactOpen(open) {
    set({ createArtifactOpen: open });
  },
  setDeletingArtifactId(artifactId) {
    set({ deletingArtifactId: artifactId });
  },
  setComposerAsTask(val) {
    set({ composerAsTask: val });
  },
}));
