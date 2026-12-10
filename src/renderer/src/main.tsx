import "@botiverse/raft-ui/fonts.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider, ToastProvider, TooltipProvider } from "@botiverse/raft-ui";
import { App } from "./App";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Missing #root mount node");
}

createRoot(container).render(
  <StrictMode>
    <ThemeProvider defaultMode="system" storageKey="raftlocal-theme">
      <TooltipProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
