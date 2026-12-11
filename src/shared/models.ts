export const SUPPORTED_RUNTIME_IDS = [
  "claude",
  "cursor",
  "grok",
  "codex",
  "antigravity",
  "pi",
] as const;

export const DEFAULT_AGENT_CWD_TEMPLATE = "~/.raft_local/agent/{agent_id}";

export type SupportedRuntimeId = (typeof SUPPORTED_RUNTIME_IDS)[number];

export type ActorId = "me" | string;

export type AgentRunStatus = "idle" | "working" | "stuck" | "stopped" | "error";

export const SESSION_ISOLATION_LEVELS = ["none", "channel", "thread"] as const;

export type SessionIsolationLevel = (typeof SESSION_ISOLATION_LEVELS)[number];

export function normalizeSessionIsolation(raw: unknown): SessionIsolationLevel {
  if (raw === "none" || raw === "channel" || raw === "thread") {
    return raw;
  }
  return "channel";
}

export function resolveAgentSessionScopeKey(
  isolation: SessionIsolationLevel,
  context?: {
    channelId?: string | null;
    threadRootId?: string | null;
    taskId?: string | null;
  },
): string {
  if (isolation === "none" || !context?.channelId) {
    return "global";
  }
  if (isolation === "channel") {
    return `channel:${context.channelId}`;
  }
  if (context.threadRootId) {
    return `thread:${context.channelId}:${context.threadRootId}`;
  }
  if (context.taskId) {
    return `task:${context.channelId}:${context.taskId}`;
  }
  return `channel:${context.channelId}`;
}

export interface AgentProfile {
  id: string;
  handle: string;
  name: string;
  avatarSeed: string;
  description: string;
  runtimeId: string;
  modelId: string | null;
  reportedModel?: string | null;
  effort: string | null;
  serviceTier: string | null;
  sessionIsolation: SessionIsolationLevel;
  cwd: string;
  systemPrompt: string;
  nativeSessionId: string | null;
  status: AgentRunStatus;
  statusDetail: string | null;
  archivedAt: number | null;
  createdAt: number;
}

export type ChannelKind = "channel" | "dm";

export interface ChannelInfo {
  id: string;
  kind: ChannelKind;
  slug: string;
  name: string;
  description: string;
  dmAgentId: string | null;
  announcementArtifactId: string | null;
  consecutiveAgentTurns: number;
  unreadCount: number;
  mentionCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: number | null;
  memberIds: ActorId[];
  archivedAt: number | null;
  createdAt: number;
}

export interface LoopBreakerCard {
  kind: "loop_breaker";
  pausedMentions: string[];
  sourceMessageId: string;
  threadRootId: string | null;
  resolved: "continued" | "stopped" | null;
}

export interface ArtifactCardRef {
  kind: "artifact_published";
  artifactId: string;
  title: string;
  artifactKind: ArtifactKind;
  version: number;
  note: string | null;
}

export type MessageActionCardData = LoopBreakerCard | ArtifactCardRef;

export interface TaskBadgeSummary {
  id: string;
  number: number;
  ref: string;
  title: string;
  status: TaskStatus;
  assigneeId: ActorId | null;
  assigneeIds: ActorId[];
}

export interface MessageAttachmentItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  filePath: string;
  mediaUrl: string;
  isImage: boolean;
}

export interface ThreadReplyPreview {
  id: string;
  authorId: ActorId;
  preview: string;
  createdAt: number;
}

export interface ChatMessage {
  seq: number;
  id: string;
  channelId: string;
  threadRootId: string | null;
  taskId: string | null;
  authorId: ActorId;
  bodyMd: string;
  mentions: string[];
  attachments: MessageAttachmentItem[];
  actionCard: MessageActionCardData | null;
  replyCount: number;
  replyAuthorIds: ActorId[];
  lastReplyAt: number | null;
  recentReplies: ThreadReplyPreview[];
  linkedTasks: TaskBadgeSummary[];
  editedAt: number | null;
  createdAt: number;
}

export const TASK_STATUSES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "closed",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export function normalizeTaskStatus(raw: unknown): TaskStatus {
  if (typeof raw === "string") {
    const cleaned = raw.trim().toLowerCase().replace(/-/g, "_");
    if ((TASK_STATUSES as readonly string[]).includes(cleaned)) {
      return cleaned as TaskStatus;
    }
  }
  throw new Error(
    `Invalid task status "${String(raw)}". Expected one of: ${TASK_STATUSES.join(", ")}`,
  );
}

export interface TaskItem {
  id: string;
  channelId: string;
  channelSlug: string;
  number: number;
  ref: string;
  sourceMessageId: string;
  title: string;
  description: string;
  status: TaskStatus;
  creatorId: ActorId;
  assigneeId: ActorId | null;
  assigneeIds: ActorId[];
  replyCount: number;
  updatedAt: number;
  createdAt: number;
}

export type ArtifactKind = "markdown" | "html";

export interface ArtifactVersionInfo {
  artifactId: string;
  version: number;
  filePath: string;
  contentText: string;
  note: string | null;
  authorId: ActorId;
  createdAt: number;
}

export interface ArtifactComment {
  id: string;
  artifactId: string;
  version: number;
  authorId: ActorId;
  bodyMd: string;
  createdAt: number;
}

export interface ArtifactItem {
  id: string;
  channelId: string;
  channelSlug: string;
  title: string;
  kind: ArtifactKind;
  currentVersion: number;
  createdBy: ActorId;
  settled: boolean;
  updatedAt: number;
  createdAt: number;
}

export interface ArtifactDetail extends ArtifactItem {
  versions: ArtifactVersionInfo[];
  comments: ArtifactComment[];
}

export interface AgentActivityStep {
  id: string;
  agentId: string;
  kind: "thinking" | "tool_start" | "tool_end" | "text" | "turn_start" | "turn_end" | "error";
  title: string;
  detail: string;
  createdAt: number;
}

export interface ManagedProcInfo {
  id: string;
  agentId: string;
  name: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: "running" | "stopped" | "exited";
  exitCode: number | null;
  startedAt: number;
  endedAt: number | null;
  recentLog: string;
}

export interface RuntimeAvailability {
  id: string;
  label: string;
  available: boolean;
  detail: string;
  canLogin?: boolean;
  iconLight?: string;
  iconDark?: string;
}

export interface RuntimeAuthStatusInfo {
  runtimeId: string;
  canLogin: boolean;
  canLogout: boolean;
  state: "logged_in" | "logged_out" | "unknown" | "unavailable";
  accountLabel: string | null;
  detail: string | null;
}

export interface RuntimeLoginResultInfo {
  runtimeId: string;
  status: "logged_in" | "cancelled" | "failed" | "unsupported";
  accountLabel: string | null;
  detail: string | null;
}

export interface RuntimeLoginProgressEvent {
  runtimeId: string;
  authUrl: string | null;
  userCode: string | null;
  instructions: string | null;
  promptMessage: string | null;
  promptPlaceholder: string | null;
}

export interface RuntimeModelOption {
  id: string;
  displayName: string;
  providerName: string | null;
  resolvedId: string | null;
  isDefault: boolean;
  effortLevels: string[];
  defaultEffort: string | null;
  serviceTiers: string[];
  defaultServiceTier: string | null;
  disabledReason: string | null;
}

export interface RuntimeModelCatalog {
  runtimeId: string;
  status: "ok" | "unauthenticated" | "unavailable" | "unsupported";
  detail: string | null;
  models: RuntimeModelOption[];
}

export interface ActivityFeedEntry {
  id: string;
  kind: "mention" | "thread_reply" | "dm" | "task_assigned" | "loop_paused" | "artifact_update";
  channelId: string;
  channelSlug: string;
  channelName: string;
  threadRootId: string | null;
  taskId: string | null;
  artifactId: string | null;
  messageId: string | null;
  authorId: ActorId;
  title: string;
  preview: string;
  unread: boolean;
  createdAt: number;
}

export interface SearchHit {
  messageId: string;
  seq: number;
  channelId: string;
  channelSlug: string;
  channelName: string;
  threadRootId: string | null;
  authorId: ActorId;
  snippet: string;
  bodyMd: string;
  createdAt: number;
}

export interface LiveAgentStream {
  turnId: string;
  agentId: string;
  channelId: string;
  threadRootId: string | null;
  taskId: string | null;
  sessionScopeKey: string;
  streamingText: string;
  activeToolTitle: string | null;
  activeToolDetail: string | null;
  repliedViaCli: boolean;
  startedAt: number;
  updatedAt: number;
}

export type UiLanguage = "zh" | "en";

export interface WorkspacePreferences {
  desktopNotifications: boolean;
  language: UiLanguage;
  replyInThread: boolean;
  userName: string;
  userAvatarSeed: string | null;
  userAvatarImageUrl: string | null;
  fontFamily: string;
  fontSize: number;
}

export type AgentSessionScopeKind = "global" | "channel" | "thread" | "task";

export interface AgentSessionBinding {
  scopeKey: string;
  scopeKind: AgentSessionScopeKind;
  channelId: string | null;
  channelSlug: string | null;
  channelKind: ChannelKind | null;
  threadRootId: string | null;
  threadPreview: string | null;
  taskId: string | null;
  taskRef: string | null;
  nativeSessionId: string;
  updatedAt: number;
}

export interface AgentInspectInfo {
  usage: {
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    contextTokens: number | null;
    contextWindow: number | null;
    contextPercent: number | null;
    reportedModel: string | null;
  };
  workspaceEntries: Array<{
    name: string;
    isDirectory: boolean;
    sizeBytes: number;
    updatedAt: number;
  }>;
  sessions: AgentSessionBinding[];
}

export interface WorkspaceSnapshot {
  dataDir: string;
  computerName: string;
  agents: AgentProfile[];
  channels: ChannelInfo[];
  tasks: TaskItem[];
  artifacts: ArtifactItem[];
  runtimes: RuntimeAvailability[];
  workingByChannel: Record<string, string[]>;
  liveStreams: LiveAgentStream[];
  procs: ManagedProcInfo[];
  preferences: WorkspacePreferences;
}
