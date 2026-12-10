import { contextBridge, ipcRenderer } from "electron";
import type { RaftLocalApi, WorkspacePushEvent } from "@shared/ipc";

const PUSH_CHANNEL = "raftlocal:push";

const api: RaftLocalApi = {
  getSnapshot: () => ipcRenderer.invoke("raftlocal:getSnapshot"),
  refreshRuntimes: () => ipcRenderer.invoke("raftlocal:refreshRuntimes"),
  listRuntimeModels: (runtimeId, cwd) =>
    ipcRenderer.invoke("raftlocal:listRuntimeModels", runtimeId, cwd),
  pickDirectory: () => ipcRenderer.invoke("raftlocal:pickDirectory"),

  createAgent: (input) => ipcRenderer.invoke("raftlocal:createAgent", input),
  updateAgent: (input) => ipcRenderer.invoke("raftlocal:updateAgent", input),
  stopAgent: (agentId) => ipcRenderer.invoke("raftlocal:stopAgent", agentId),
  resetAgentSession: (agentId) => ipcRenderer.invoke("raftlocal:resetAgentSession", agentId),
  deleteAgent: (agentId) => ipcRenderer.invoke("raftlocal:deleteAgent", agentId),
  archiveAgent: (agentId) => ipcRenderer.invoke("raftlocal:archiveAgent", agentId),
  getAgentSteps: (agentId) => ipcRenderer.invoke("raftlocal:getAgentSteps", agentId),

  createChannel: (input) => ipcRenderer.invoke("raftlocal:createChannel", input),
  openDm: (agentId) => ipcRenderer.invoke("raftlocal:openDm", agentId),
  setChannelMembers: (channelId, agentIds) =>
    ipcRenderer.invoke("raftlocal:setChannelMembers", channelId, agentIds),
  markChannelRead: (channelId) => ipcRenderer.invoke("raftlocal:markChannelRead", channelId),

  listMessages: (channelId, opts) =>
    ipcRenderer.invoke("raftlocal:listMessages", channelId, opts),
  sendMessage: (input) => ipcRenderer.invoke("raftlocal:sendMessage", input),
  resolveLoopBreaker: (messageId, decision) =>
    ipcRenderer.invoke("raftlocal:resolveLoopBreaker", messageId, decision),

  listTasks: (channelId) => ipcRenderer.invoke("raftlocal:listTasks", channelId),
  createTask: (input) => ipcRenderer.invoke("raftlocal:createTask", input),
  updateTask: (input) => ipcRenderer.invoke("raftlocal:updateTask", input),

  listArtifacts: (channelId) => ipcRenderer.invoke("raftlocal:listArtifacts", channelId),
  getArtifact: (artifactId) => ipcRenderer.invoke("raftlocal:getArtifact", artifactId),
  publishArtifact: (input) => ipcRenderer.invoke("raftlocal:publishArtifact", input),
  commentArtifact: (input) => ipcRenderer.invoke("raftlocal:commentArtifact", input),

  getActivityFeed: () => ipcRenderer.invoke("raftlocal:getActivityFeed"),
  markAllActivityRead: () => ipcRenderer.invoke("raftlocal:markAllActivityRead"),
  searchMessages: (query, channelId) =>
    ipcRenderer.invoke("raftlocal:searchMessages", query, channelId),

  stopProc: (procId) => ipcRenderer.invoke("raftlocal:stopProc", procId),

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
