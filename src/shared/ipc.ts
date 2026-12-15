import type {
  ActivityFeedEntry,
  AgentActivityStep,
  AgentInspectInfo,
  AgentProfile,
  ArtifactDetail,
  ArtifactItem,
  ArtifactKind,
  ChannelInfo,
  ChatMessage,
  LiveAgentStream,
  ManagedProcInfo,
  MessageAttachmentItem,
  RuntimeAuthStatusInfo,
  RuntimeAvailability,
  RuntimeLoginProgressEvent,
  RuntimeLoginResultInfo,
  RuntimeModelCatalog,
  SearchHit,
  SessionIsolationLevel,
  TaskItem,
  TaskStatus,
  WorkspacePreferences,
  WorkspaceSnapshot,
} from "./models";

export interface CreateAgentInput {
  handle: string;
  name: string;
  avatarSeed?: string;
  description?: string;
  runtimeId: string;
  modelId?: string | null;
  effort?: string | null;
  serviceTier?: string | null;
  sessionIsolation?: SessionIsolationLevel;
  cwd?: string;
  systemPrompt?: string;
}

export interface UpdateAgentInput {
  id: string;
  handle?: string;
  name?: string;
  avatarSeed?: string;
  description?: string;
  runtimeId?: string;
  modelId?: string | null;
  effort?: string | null;
  serviceTier?: string | null;
  sessionIsolation?: SessionIsolationLevel;
  cwd?: string;
  systemPrompt?: string;
}

export interface CreateChannelInput {
  slug: string;
  name: string;
  description?: string;
  memberAgentIds?: string[];
}

export interface UpdateChannelInput {
  channelId: string;
  slug?: string;
  name?: string;
  description?: string;
}

export interface SaveAttachmentInput {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SendMessageInput {
  channelId: string;
  bodyMd: string;
  attachments?: MessageAttachmentItem[];
  threadRootId?: string | null;
  taskId?: string | null;
  createTask?: boolean;
}

export interface UpdateMessageInput {
  messageId: string;
  bodyMd: string;
}

export interface CreateTaskInput {
  channelId: string;
  title: string;
  description?: string;
  sourceMessageId?: string | null;
  assigneeId?: string | null;
  assigneeIds?: string[];
}

export interface UpdateTaskInput {
  taskId: string;
  title?: string;
  description?: string;
  status?: TaskStatus;
  assigneeId?: string | null;
  assigneeIds?: string[];
}

export interface PublishArtifactInput {
  channelId: string;
  artifactId?: string | null;
  title: string;
  kind: ArtifactKind;
  contentText: string;
  note?: string | null;
}

export interface CommentArtifactInput {
  artifactId: string;
  bodyMd: string;
}

export type WorkspacePushEvent =
  | { type: "snapshot"; snapshot: WorkspaceSnapshot }
  | { type: "message_added"; message: ChatMessage }
  | { type: "message_updated"; message: ChatMessage }
  | {
      type: "message_deleted";
      messageId: string;
      channelId: string;
      threadRootId: string | null;
      taskId: string | null;
    }
  | { type: "agent_updated"; agent: AgentProfile }
  | { type: "agent_step"; step: AgentActivityStep }
  | { type: "working_changed"; workingByChannel: Record<string, string[]> }
  | { type: "live_streams_updated"; liveStreams: LiveAgentStream[] }
  | { type: "task_updated"; task: TaskItem }
  | { type: "artifact_updated"; artifact: ArtifactItem }
  | { type: "artifact_deleted"; artifactId: string }
  | { type: "procs_updated"; procs: ManagedProcInfo[] }
  | { type: "runtime_login_progress"; progress: RuntimeLoginProgressEvent }
  | {
      type: "navigate_channel";
      channelId: string;
      threadRootId?: string | null;
      artifactId?: string | null;
    };

export interface RaftLocalApi {
  getSnapshot(): Promise<WorkspaceSnapshot>;
  refreshRuntimes(): Promise<RuntimeAvailability[]>;
  listRuntimeModels(runtimeId: string, cwd?: string): Promise<RuntimeModelCatalog>;
  getRuntimeAuthStatus(runtimeId: string): Promise<RuntimeAuthStatusInfo>;
  loginRuntime(runtimeId: string): Promise<RuntimeLoginResultInfo>;
  submitRuntimeLoginInput(runtimeId: string, value: string): Promise<void>;
  cancelRuntimeLogin(runtimeId: string): Promise<void>;
  logoutRuntime(runtimeId: string): Promise<RuntimeAuthStatusInfo>;
  openExternalUrl(url: string): Promise<void>;
  pickDirectory(): Promise<string | null>;

  saveAttachment(input: SaveAttachmentInput): Promise<MessageAttachmentItem>;
  pickAttachments(): Promise<MessageAttachmentItem[]>;
  openAttachmentPath(attachmentId: string): Promise<void>;

  createAgent(input: CreateAgentInput): Promise<AgentProfile>;
  updateAgent(input: UpdateAgentInput): Promise<AgentProfile>;
  stopAgent(agentId: string, scopeOrChannelId?: string): Promise<void>;
  resetAgentSession(agentId: string, scopeOrChannelId?: string): Promise<AgentProfile>;
  deleteAgent(agentId: string): Promise<void>;
  archiveAgent(agentId: string): Promise<void>;
  getAgentSteps(agentId: string): Promise<AgentActivityStep[]>;
  inspectAgent(agentId: string): Promise<AgentInspectInfo>;
  openPathInFinder(targetPath: string): Promise<void>;

  createChannel(input: CreateChannelInput): Promise<ChannelInfo>;
  updateChannel(input: UpdateChannelInput): Promise<ChannelInfo>;
  deleteChannel(channelId: string): Promise<void>;
  openDm(agentId: string): Promise<ChannelInfo>;
  setChannelMembers(channelId: string, agentIds: string[]): Promise<ChannelInfo>;
  markChannelRead(channelId: string): Promise<void>;

  listMessages(
    channelId: string,
    opts?: { threadRootId?: string | null; taskId?: string | null },
  ): Promise<ChatMessage[]>;
  sendMessage(input: SendMessageInput): Promise<ChatMessage>;
  updateMessage(input: UpdateMessageInput): Promise<ChatMessage>;
  deleteMessage(messageId: string): Promise<void>;
  resolveLoopBreaker(messageId: string, decision: "continue" | "stop"): Promise<void>;

  listTasks(channelId?: string | null): Promise<TaskItem[]>;
  createTask(input: CreateTaskInput): Promise<TaskItem>;
  updateTask(input: UpdateTaskInput): Promise<TaskItem>;
  deleteTask(taskId: string): Promise<void>;

  listArtifacts(channelId?: string | null): Promise<ArtifactItem[]>;
  getArtifact(artifactId: string): Promise<ArtifactDetail>;
  publishArtifact(input: PublishArtifactInput): Promise<ArtifactDetail>;
  commentArtifact(input: CommentArtifactInput): Promise<ArtifactDetail>;
  deleteArtifact(artifactId: string): Promise<void>;

  getActivityFeed(): Promise<ActivityFeedEntry[]>;
  markAllActivityRead(): Promise<void>;
  searchMessages(query: string, channelId?: string | null): Promise<SearchHit[]>;

  stopProc(procId: string): Promise<void>;
  setPreferences(patch: Partial<WorkspacePreferences>): Promise<WorkspacePreferences>;
  pickUserAvatar(): Promise<string | null>;

  subscribe(listener: (event: WorkspacePushEvent) => void): () => void;
}
