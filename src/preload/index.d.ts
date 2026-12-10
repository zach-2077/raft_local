import type { RaftLocalApi } from "@shared/ipc";

declare global {
  interface Window {
    raftLocal: RaftLocalApi;
  }
}
