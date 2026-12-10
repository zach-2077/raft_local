import type { AgentProfile } from "./models";

export interface MentionTriggerMatch {
  marker: "@";
  query: string;
  start: number;
}

/**
 * Detects an active `@handle` mention token immediately before the caret.
 * Supports `@` at the start of input, after whitespace/punctuation, or directly
 * after CJK characters (e.g. "帮我看看@te"), while ignoring emails ("user@domain").
 */
export function detectMentionTrigger(textBeforeCaret: string): MentionTriggerMatch | null {
  const match = /(?:^|[^a-zA-Z0-9_/-])@([^\s@]{0,32})$/.exec(textBeforeCaret);
  if (!match) return null;
  const query = match[1] ?? "";
  const start = textBeforeCaret.length - query.length - 1;
  if (start < 0 || textBeforeCaret[start] !== "@") return null;
  return {
    marker: "@",
    query,
    start,
  };
}

/**
 * Filters and ranks workspace agents for `@` autocomplete by handle, display name, or runtime.
 */
export function filterMentionAgents(
  agents: readonly AgentProfile[],
  rawQuery: string,
): AgentProfile[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [...agents];

  const scored: Array<{ agent: AgentProfile; rank: number }> = [];
  for (const agent of agents) {
    const handle = agent.handle.toLowerCase();
    const name = agent.name.toLowerCase();
    const runtime = agent.runtimeId.toLowerCase();

    if (handle.startsWith(q)) {
      scored.push({ agent, rank: 0 });
    } else if (name.startsWith(q)) {
      scored.push({ agent, rank: 1 });
    } else if (handle.includes(q)) {
      scored.push({ agent, rank: 2 });
    } else if (name.includes(q) || runtime.includes(q)) {
      scored.push({ agent, rank: 3 });
    }
  }

  scored.sort((a, b) => a.rank - b.rank);
  return scored.map((s) => s.agent);
}
