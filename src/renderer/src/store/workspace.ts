import { create } from "zustand";
import type {
  ActivityFeedEntry,
  AgentActivityStep,
  AgentProfile,
  ArtifactDetail,
  ArtifactItem,
  ChannelInfo,
  ChatMessage,
  ManagedProcInfo,
  RuntimeAvailability,
  TaskItem,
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
  | { kind: "task_detail"; taskId: string }
  | { kind: "artifact"; artifactId: string }
  | { kind: "agent_profile"; agentId: string }
  | { kind: "channel_details" }
  | null;

interface WorkspaceState {
  ready: boolean;
  dataDir: string;
  destination: RailDestination;
  activeChannelId: string | null;
  rightColumn: RightColumnState;

  agents: AgentProfile[];
  channels: ChannelInfo[];
  tasks: TaskItem[];
  artifacts: ArtifactItem[];
  runtimes: RuntimeAvailability[];
  workingByChannel: Record<string, string[]>;
  procs: ManagedProcInfo[];

  messagesByChannel: Record<string, ChatMessage[]>;
  threadMessagesByRoot: Record<string, ChatMessage[]>;
  taskMessagesByTask: Record<string, ChatMessage[]>;
  stepsByAgent: Record<string, AgentActivityStep[]>;
  artifactDetails: Record<string, ArtifactDetail>;
  activityFeed: ActivityFeedEntry[];

  searchOpen: boolean;
  createAgentOpen: boolean;
  editingAgentId: string | null;
  deletingAgentId: string | null;
  createChannelOpen: boolean;
  createTaskOpen: boolean;
  composerAsTask: boolean;

  init(): Promise<() => void>;
  setDestination(dest: RailDestination): void;
  selectChannel(channelId: string): Promise<void>;
  setRightColumn(col: RightColumnState): void;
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
  setCreateTaskOpen(open: boolean): void;
  setComposerAsTask(val: boolean): void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  ready: false,
  dataDir: "",
  destination: "chat",
  activeChannelId: null,
  rightColumn: null,

  agents: [],
  channels: [],
  tasks: [],
  artifacts: [],
  runtimes: [],
  workingByChannel: {},
  procs: [],

  messagesByChannel: {},
  threadMessagesByRoot: {},
  taskMessagesByTask: {},
  stepsByAgent: {},
  artifactDetails: {},
  activityFeed: [],

  searchOpen: false,
  createAgentOpen: false,
  editingAgentId: null,
  deletingAgentId: null,
  createChannelOpen: false,
  createTaskOpen: false,
  composerAsTask: false,

  async init() {
    const snap = await window.raftLocal.getSnapshot();
    const defaultChannel =
      snap.channels.find((c) => c.slug === "general") ?? snap.channels[0] ?? null;

    set({
      ready: true,
      dataDir: snap.dataDir,
      agents: snap.agents,
      channels: snap.channels,
      tasks: snap.tasks,
      artifacts: snap.artifacts,
      runtimes: snap.runtimes,
      workingByChannel: snap.workingByChannel,
      procs: snap.procs,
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
          rc?.kind === "agent_profile" && !s.agents.some((a) => a.id === rc.agentId)
            ? null
            : rc;
        const currEditing = get().editingAgentId;
        const currDeleting = get().deletingAgentId;
        set({
          dataDir: s.dataDir,
          agents: s.agents,
          channels: s.channels,
          tasks: s.tasks,
          artifacts: s.artifacts,
          runtimes: s.runtimes,
          workingByChannel: s.workingByChannel,
          procs: s.procs,
          activeChannelId: stillExists ? currActive : (s.channels[0]?.id ?? null),
          rightColumn: nextRightColumn,
          editingAgentId:
            currEditing && s.agents.some((a) => a.id === currEditing) ? currEditing : null,
          deletingAgentId:
            currDeleting && s.agents.some((a) => a.id === currDeleting) ? currDeleting : null,
        });
      } else if (ev.type === "message_added" || ev.type === "message_updated") {
        const m = ev.message;
        if (m.taskId) {
          void window.raftLocal
            .listMessages(m.channelId, { taskId: m.taskId })
            .then((msgs) => {
              set((state) => ({
                taskMessagesByTask: { ...state.taskMessagesByTask, [m.taskId!]: msgs },
              }));
            });
        } else if (m.threadRootId) {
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
        }

        if (get().destination === "chat" && get().activeChannelId === m.channelId) {
          void window.raftLocal.markChannelRead(m.channelId);
        }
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
      } else if (ev.type === "artifact_updated") {
        set((state) => {
          const exists = state.artifacts.some((a) => a.id === ev.artifact.id);
          const nextArts = exists
            ? state.artifacts.map((a) => (a.id === ev.artifact.id ? ev.artifact : a))
            : [ev.artifact, ...state.artifacts];
          return { artifacts: nextArts };
        });
        void window.raftLocal.getArtifact(ev.artifact.id).then((detail) => {
          set((state) => ({
            artifactDetails: { ...state.artifactDetails, [detail.id]: detail },
          }));
        });
      } else if (ev.type === "procs_updated") {
        set({ procs: ev.procs });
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
    set({ rightColumn: col });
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
    const task = get().tasks.find((t) => t.id === taskId);
    set({ rightColumn: { kind: "task_detail", taskId } });
    if (task) {
      const msgs = await window.raftLocal.listMessages(task.channelId, { taskId: task.id });
      set((state) => ({
        taskMessagesByTask: { ...state.taskMessagesByTask, [task.id]: msgs },
      }));
    }
  },

  async openArtifact(artifactId) {
    set({ rightColumn: { kind: "artifact", artifactId } });
    const detail = await window.raftLocal.getArtifact(artifactId);
    set((state) => ({
      artifactDetails: { ...state.artifactDetails, [artifactId]: detail },
    }));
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
  setCreateTaskOpen(open) {
    set({ createTaskOpen: open });
  },
  setComposerAsTask(val) {
    set({ composerAsTask: val });
  },
}));
