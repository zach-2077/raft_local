import { contextBridge, ipcRenderer } from "electron";
import type { RaftLocalApi, WorkspacePushEvent } from "@shared/ipc";

const PUSH_CHANNEL = "raftlocal:push";

const api: RaftLocalApi = {
  getSnapshot: () => ipcRenderer.invoke("raftlocal:getSnapshot"),
  refreshRuntimes: () => ipcRenderer.invoke("raftlocal:refreshRuntimes"),
  listRuntimeModels: (runtimeId, cwd) =>
    ipcRenderer.invoke("raftlocal:listRuntimeModels", runtimeId, cwd),
  getRuntimeAuthStatus: (runtimeId) =>
    ipcRenderer.invoke("raftlocal:getRuntimeAuthStatus", runtimeId),
  loginRuntime: (runtimeId) => ipcRenderer.invoke("raftlocal:loginRuntime", runtimeId),
  submitRuntimeLoginInput: (runtimeId, value) =>
    ipcRenderer.invoke("raftlocal:submitRuntimeLoginInput", runtimeId, value),
  cancelRuntimeLogin: (runtimeId) =>
    ipcRenderer.invoke("raftlocal:cancelRuntimeLogin", runtimeId),
  logoutRuntime: (runtimeId) => ipcRenderer.invoke("raftlocal:logoutRuntime", runtimeId),
  openExternalUrl: (url) => ipcRenderer.invoke("raftlocal:openExternalUrl", url),
  pickDirectory: () => ipcRenderer.invoke("raftlocal:pickDirectory"),

  saveAttachment: (input) => ipcRenderer.invoke("raftlocal:saveAttachment", input),
  pickAttachments: () => ipcRenderer.invoke("raftlocal:pickAttachments"),
  openAttachmentPath: (attachmentId) =>
    ipcRenderer.invoke("raftlocal:openAttachmentPath", attachmentId),

  createAgent: (input) => ipcRenderer.invoke("raftlocal:createAgent", input),
  updateAgent: (input) => ipcRenderer.invoke("raftlocal:updateAgent", input),
  stopAgent: (agentId, scopeOrChannelId) =>
    ipcRenderer.invoke("raftlocal:stopAgent", agentId, scopeOrChannelId),
  resetAgentSession: (agentId, scopeOrChannelId) =>
    ipcRenderer.invoke("raftlocal:resetAgentSession", agentId, scopeOrChannelId),
  deleteAgent: (agentId) => ipcRenderer.invoke("raftlocal:deleteAgent", agentId),
  archiveAgent: (agentId) => ipcRenderer.invoke("raftlocal:archiveAgent", agentId),
  getAgentSteps: (agentId) => ipcRenderer.invoke("raftlocal:getAgentSteps", agentId),
  inspectAgent: (agentId) => ipcRenderer.invoke("raftlocal:inspectAgent", agentId),
  openPathInFinder: (targetPath) =>
    ipcRenderer.invoke("raftlocal:openPathInFinder", targetPath),

  createChannel: (input) => ipcRenderer.invoke("raftlocal:createChannel", input),
  updateChannel: (input) => ipcRenderer.invoke("raftlocal:updateChannel", input),
  deleteChannel: (channelId) => ipcRenderer.invoke("raftlocal:deleteChannel", channelId),
  openDm: (agentId) => ipcRenderer.invoke("raftlocal:openDm", agentId),
  setChannelMembers: (channelId, agentIds) =>
    ipcRenderer.invoke("raftlocal:setChannelMembers", channelId, agentIds),
  markChannelRead: (channelId) => ipcRenderer.invoke("raftlocal:markChannelRead", channelId),

  listMessages: (channelId, opts) =>
    ipcRenderer.invoke("raftlocal:listMessages", channelId, opts),
  sendMessage: (input) => ipcRenderer.invoke("raftlocal:sendMessage", input),
  updateMessage: (input) => ipcRenderer.invoke("raftlocal:updateMessage", input),
  deleteMessage: (messageId) => ipcRenderer.invoke("raftlocal:deleteMessage", messageId),
  resolveLoopBreaker: (messageId, decision) =>
    ipcRenderer.invoke("raftlocal:resolveLoopBreaker", messageId, decision),

  listTasks: (channelId) => ipcRenderer.invoke("raftlocal:listTasks", channelId),
  createTask: (input) => ipcRenderer.invoke("raftlocal:createTask", input),
  updateTask: (input) => ipcRenderer.invoke("raftlocal:updateTask", input),
  deleteTask: (taskId) => ipcRenderer.invoke("raftlocal:deleteTask", taskId),

  listArtifacts: (channelId) => ipcRenderer.invoke("raftlocal:listArtifacts", channelId),
  getArtifact: (artifactId) => ipcRenderer.invoke("raftlocal:getArtifact", artifactId),
  publishArtifact: (input) => ipcRenderer.invoke("raftlocal:publishArtifact", input),
  commentArtifact: (input) => ipcRenderer.invoke("raftlocal:commentArtifact", input),
  deleteArtifact: (artifactId) => ipcRenderer.invoke("raftlocal:deleteArtifact", artifactId),

  getActivityFeed: () => ipcRenderer.invoke("raftlocal:getActivityFeed"),
  markAllActivityRead: () => ipcRenderer.invoke("raftlocal:markAllActivityRead"),
  searchMessages: (query, channelId) =>
    ipcRenderer.invoke("raftlocal:searchMessages", query, channelId),

  stopProc: (procId) => ipcRenderer.invoke("raftlocal:stopProc", procId),
  setPreferences: (patch) => ipcRenderer.invoke("raftlocal:setPreferences", patch),
  pickUserAvatar: () => ipcRenderer.invoke("raftlocal:pickUserAvatar"),

  subscribe: (listener) => {
    const handler = (_ev: Electron.IpcRendererEvent, payload: WorkspacePushEvent) => {
      listener(payload);
    };
    ipcRenderer.on(PUSH_CHANNEL, handler);
    return () => {
      ipcRenderer.removeListener(PUSH_CHANNEL, handler);
    };
  },
};

contextBridge.exposeInMainWorld("raftLocal", api);
