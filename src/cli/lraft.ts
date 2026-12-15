import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";

interface BridgeConnection {
  url: string;
  token: string;
  agentId: string;
  turnId: string | null;
}

function loadBridgeConnection(args: string[]): { conn: BridgeConnection; rest: string[] } {
  let bridgeFile = process.env["RAFTLOCAL_BRIDGE_CONFIG"] ?? "";
  const rest: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--bridge" && args[i + 1]) {
      bridgeFile = args[i + 1]!;
      i++;
    } else if (arg.startsWith("--bridge=")) {
      bridgeFile = arg.slice("--bridge=".length);
    } else {
      rest.push(arg);
    }
  }

  if (bridgeFile && existsSync(bridgeFile)) {
    const parsed = JSON.parse(readFileSync(bridgeFile, "utf8")) as Partial<BridgeConnection>;
    if (parsed.url && parsed.token) {
      return {
        conn: {
          url: parsed.url,
          token: parsed.token,
          agentId: parsed.agentId ?? process.env["RAFTLOCAL_AGENT_ID"] ?? "me",
          turnId: parsed.turnId ?? null,
        },
        rest,
      };
    }
  }

  const url = process.env["RAFTLOCAL_URL"] ?? "";
  const token = process.env["RAFTLOCAL_TOKEN"] ?? "";
  if (!url || !token) {
    throw new Error(
      "Missing RaftLocal bridge credentials. Pass --bridge <file> or set RAFTLOCAL_BRIDGE_CONFIG / RAFTLOCAL_URL + RAFTLOCAL_TOKEN.",
    );
  }
  return {
    conn: {
      url,
      token,
      agentId: process.env["RAFTLOCAL_AGENT_ID"] ?? "me",
      turnId: process.env["RAFTLOCAL_TURN_ID"] ?? null,
    },
    rest,
  };
}

function parseFlags(args: string[]): {
  positionals: string[];
  flags: Record<string, string | boolean | string[]>;
  dashDash: string[];
} {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean | string[]> = {};
  let dashDash: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--") {
      dashDash = args.slice(i + 1);
      break;
    }
    if (a.startsWith("--")) {
      const eqIdx = a.indexOf("=");
      if (eqIdx > 0) {
        const k = a.slice(2, eqIdx);
        const v = a.slice(eqIdx + 1);
        addFlag(flags, k, v);
      } else {
        const k = a.slice(2);
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          addFlag(flags, k, next);
          i++;
        } else {
          flags[k] = true;
        }
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags, dashDash };
}

function addFlag(
  flags: Record<string, string | boolean | string[]>,
  key: string,
  val: string,
): void {
  const prev = flags[key];
  if (prev === undefined) {
    flags[key] = val;
  } else if (Array.isArray(prev)) {
    prev.push(val);
  } else if (typeof prev === "string") {
    flags[key] = [prev, val];
  } else {
    flags[key] = val;
  }
}

async function readStdinIfPiped(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function callApi(
  conn: BridgeConnection,
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${conn.token}`,
    "x-raftlocal-agent-id": conn.agentId,
  };
  if (conn.turnId) {
    headers["x-raftlocal-turn-id"] = conn.turnId;
  }
  if (body) {
    headers["content-type"] = "application/json";
  }

  const res = await fetch(`${conn.url}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok || json["ok"] === false) {
    throw new Error(String(json["error"] ?? `HTTP ${String(res.status)}`));
  }
  return json;
}

function printHelp(): void {
  process.stdout.write(`lraft - RaftLocal Agent CLI

Usage:
  lraft inbox check
  lraft server info [--channels]
  lraft channel members --target "#general"
  lraft message read --target "#general[:threadId]" [--unread] [--limit 30]
  lraft message send --target "#general[:threadId]" [--body "..."] [--mention @peer]   (or pipe stdin)
  lraft message search <query> [--target "#general"]
  lraft task list [--channel "#general"]
  lraft task view --ref "#general:#1"
  lraft task create --target "#general" --title "..." [--description "..."] [--message-id <id>] [--assignee @peer]...
  lraft task update --ref "#general:#1" [--status backlog|todo|in_progress|in_review|done|closed] [--assignee @peer|none]...
  lraft task reply --ref "#general:#1" [--body "..."]   (or pipe stdin)
  lraft artifact list [--channel "#general"]
  lraft artifact publish --target "#general" --title "..." --file <path> [--id <artifactId>] [--note "..."]
  lraft artifact delete --id <artifactId>
  lraft artifact comments --id <artifactId>
  lraft proc start --name <jobName> -- <command...>
  lraft proc list
  lraft proc stop --name <jobName>
`);
}

function formatCliTaskAssignees(task: Record<string, unknown>): string {
  const list = Array.isArray(task["assigneeIds"])
    ? (task["assigneeIds"] as unknown[]).map(String).filter(Boolean)
    : task["assigneeId"]
      ? [String(task["assigneeId"])]
      : [];
  return list.length > 0 ? list.join(",") : "unassigned";
}

function parseAssigneeFlagList(
  raw: string | boolean | string[] | undefined,
): string[] | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return [raw];
  return [];
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 0 || rawArgs.includes("--help") || rawArgs.includes("-h")) {
    printHelp();
    return;
  }

  const { conn, rest } = loadBridgeConnection(rawArgs);
  const { positionals, flags, dashDash } = parseFlags(rest);
  const [group, sub, ...extraPos] = positionals;

  if (group === "inbox" && sub === "check") {
    const data = await callApi(conn, "GET", "/api/inbox/check");
    const unread = (data["unread"] as Array<Record<string, unknown>>) ?? [];
    if (unread.length === 0) {
      process.stdout.write("No unread messages.\n");
      return;
    }
    for (const u of unread) {
      process.stdout.write(
        `${String(u["channel"])}: ${String(u["unreadCount"])} unread — ${String(u["latest"] ?? "")}\n`,
      );
    }
    return;
  }

  if (group === "server" && sub === "info") {
    const data = await callApi(conn, "GET", "/api/server/info");
    const channels = (data["channels"] as Array<Record<string, unknown>>) ?? [];
    const agents = (data["agents"] as Array<Record<string, unknown>>) ?? [];
    process.stdout.write("Channels:\n");
    for (const c of channels) {
      if (c["kind"] === "channel") {
        process.stdout.write(`  #${String(c["slug"])} — ${String(c["description"] ?? "")}\n`);
      }
    }
    process.stdout.write("Agents:\n");
    for (const a of agents) {
      process.stdout.write(
        `  @${String(a["handle"])} (${String(a["name"])}) [${String(a["runtimeId"])}] — ${String(a["description"] ?? "")}\n`,
      );
    }
    return;
  }

  if (group === "channel" && sub === "members") {
    const target = typeof flags["target"] === "string" ? flags["target"] : "#general";
    const data = await callApi(
      conn,
      "GET",
      `/api/channel/members?target=${encodeURIComponent(target)}`,
    );
    const members = (data["members"] as Array<Record<string, unknown>>) ?? [];
    for (const m of members) {
      process.stdout.write(
        `@${String(m["handle"])} (${String(m["name"])}) [${String(m["kind"])}]\n`,
      );
    }
    return;
  }

  if (group === "message" && sub === "read") {
    const target = typeof flags["target"] === "string" ? flags["target"] : "#general";
    const unread = flags["unread"] ? "1" : "0";
    const limit = typeof flags["limit"] === "string" ? flags["limit"] : "30";
    const data = await callApi(
      conn,
      "GET",
      `/api/message/read?target=${encodeURIComponent(target)}&unread=${unread}&limit=${encodeURIComponent(limit)}`,
    );
    const msgs = (data["messages"] as Array<Record<string, unknown>>) ?? [];
    if (msgs.length === 0) {
      process.stdout.write("No messages.\n");
      return;
    }
    for (const m of msgs) {
      process.stdout.write(
        `[seq=${String(m["seq"])} id=${String(m["id"])}] ${String(m["authorId"])}:\n${String(m["bodyMd"])}\n---\n`,
      );
    }
    return;
  }

  if (group === "message" && sub === "send") {
    const target = typeof flags["target"] === "string" ? flags["target"] : "#general";
    const flagBody = typeof flags["body"] === "string" ? flags["body"] : "";
    const stdinBody = flagBody ? "" : await readStdinIfPiped();
    const bodyMd = (flagBody || stdinBody || extraPos.join(" ")).trim();
    const rawMention = flags["mention"];
    const mentions = Array.isArray(rawMention)
      ? rawMention
      : typeof rawMention === "string"
        ? [rawMention]
        : [];
    const data = await callApi(conn, "POST", "/api/message/send", {
      target,
      bodyMd,
      mentions,
    });
    const msg = data["message"] as Record<string, unknown>;
    process.stdout.write(`Sent message ${String(msg["id"])} to ${target}\n`);
    return;
  }

  if (group === "message" && sub === "search") {
    const q = extraPos.join(" ") || (typeof flags["query"] === "string" ? flags["query"] : "");
    const target = typeof flags["target"] === "string" ? flags["target"] : "";
    const url = `/api/message/search?q=${encodeURIComponent(q)}${target ? `&target=${encodeURIComponent(target)}` : ""}`;
    const data = await callApi(conn, "GET", url);
    const hits = (data["hits"] as Array<Record<string, unknown>>) ?? [];
    for (const h of hits) {
      process.stdout.write(
        `[#${String(h["channelSlug"])} id=${String(h["messageId"])}] ${String(h["authorId"])}: ${String(h["snippet"])}\n`,
      );
    }
    return;
  }

  if (group === "task" && sub === "list") {
    const ch = typeof flags["channel"] === "string" ? flags["channel"] : "";
    const data = await callApi(
      conn,
      "GET",
      `/api/task/list${ch ? `?channel=${encodeURIComponent(ch)}` : ""}`,
    );
    const tasks = (data["tasks"] as Array<Record<string, unknown>>) ?? [];
    if (tasks.length === 0) {
      process.stdout.write("No tasks.\n");
      return;
    }
    for (const t of tasks) {
      process.stdout.write(
        `${String(t["ref"])} [${String(t["status"])}] ${String(t["title"])} (assignees=${formatCliTaskAssignees(t)})\n`,
      );
    }
    return;
  }

  if (group === "task" && sub === "view") {
    const ref = typeof flags["ref"] === "string" ? flags["ref"] : (extraPos[0] ?? "");
    const data = await callApi(conn, "GET", `/api/task/view?ref=${encodeURIComponent(ref)}`);
    const t = data["task"] as Record<string, unknown>;
    process.stdout.write(
      `${String(t["ref"])} [${String(t["status"])}] ${String(t["title"])}\nAssignees: ${formatCliTaskAssignees(t)}\n${String(t["description"] ?? "")}\n`,
    );
    const msgs = (data["messages"] as Array<Record<string, unknown>>) ?? [];
    for (const m of msgs) {
      process.stdout.write(`  [${String(m["authorId"])}]: ${String(m["bodyMd"])}\n`);
    }
    return;
  }

  if (group === "task" && sub === "create") {
    const target = typeof flags["target"] === "string" ? flags["target"] : "#general";
    const title = typeof flags["title"] === "string" ? flags["title"] : extraPos.join(" ");
    const description = typeof flags["description"] === "string" ? flags["description"] : "";
    const messageId = typeof flags["message-id"] === "string" ? flags["message-id"] : null;
    const assignees = parseAssigneeFlagList(flags["assignee"]) ?? [];
    const data = await callApi(conn, "POST", "/api/task/create", {
      target,
      title,
      description,
      messageId,
      assignees,
    });
    const t = data["task"] as Record<string, unknown>;
    process.stdout.write(`Created task ${String(t["ref"])}: ${String(t["title"])}\n`);
    return;
  }

  if (group === "task" && sub === "update") {
    const ref = typeof flags["ref"] === "string" ? flags["ref"] : (extraPos[0] ?? "");
    const payload: Record<string, unknown> = { ref };
    if (typeof flags["status"] === "string") payload["status"] = flags["status"];
    if (typeof flags["title"] === "string") payload["title"] = flags["title"];
    if (typeof flags["description"] === "string") payload["description"] = flags["description"];
    const assignees = parseAssigneeFlagList(flags["assignee"]);
    if (assignees !== undefined) payload["assignees"] = assignees;
    const data = await callApi(conn, "POST", "/api/task/update", payload);
    const t = data["task"] as Record<string, unknown>;
    process.stdout.write(`Updated task ${String(t["ref"])} -> [${String(t["status"])}]\n`);
    return;
  }

  if (group === "task" && sub === "delete") {
    const ref = typeof flags["ref"] === "string" ? flags["ref"] : (extraPos[0] ?? "");
    const data = await callApi(conn, "POST", "/api/task/delete", { ref });
    process.stdout.write(`Deleted task ${String(data["deletedRef"])}\n`);
    return;
  }

  if (group === "task" && sub === "reply") {
    const ref = typeof flags["ref"] === "string" ? flags["ref"] : (extraPos[0] ?? "");
    const flagBody = typeof flags["body"] === "string" ? flags["body"] : "";
    const stdinBody = flagBody ? "" : await readStdinIfPiped();
    const bodyMd = (flagBody || stdinBody).trim();
    const data = await callApi(conn, "POST", "/api/task/reply", { ref, bodyMd });
    const msg = data["message"] as Record<string, unknown>;
    process.stdout.write(`Replied to ${ref} (${String(msg["id"])})\n`);
    return;
  }

  if (group === "artifact" && sub === "list") {
    const channel = typeof flags["channel"] === "string" ? flags["channel"] : "";
    const qs = channel ? `?channel=${encodeURIComponent(channel)}` : "";
    const data = await callApi(conn, "GET", `/api/artifact/list${qs}`);
    const artifacts = (data["artifacts"] as Array<Record<string, unknown>>) ?? [];
    if (artifacts.length === 0) {
      process.stdout.write("No artifacts.\n");
      return;
    }
    for (const art of artifacts) {
      process.stdout.write(
        `${String(art["id"])} [v${String(art["currentVersion"])} ${String(art["kind"])}] #${String(art["channelSlug"])} ${String(art["title"])}\n`,
      );
    }
    return;
  }

  if (group === "artifact" && sub === "publish") {
    const target = typeof flags["target"] === "string" ? flags["target"] : "#general";
    const title = typeof flags["title"] === "string" ? flags["title"] : "Artifact";
    const filePath = typeof flags["file"] === "string" ? flags["file"] : "";
    const artifactId = typeof flags["id"] === "string" ? flags["id"] : null;
    const note = typeof flags["note"] === "string" ? flags["note"] : null;

    const contentText = filePath
      ? readFileSync(filePath, "utf8")
      : await readStdinIfPiped();
    const ext = filePath ? extname(filePath).toLowerCase() : "";
    const kind =
      flags["kind"] === "html" || ext === ".html" || ext === ".htm" ? "html" : "markdown";

    const data = await callApi(conn, "POST", "/api/artifact/publish", {
      target,
      title,
      kind,
      contentText,
      artifactId,
      note,
    });
    const art = data["artifact"] as Record<string, unknown>;
    process.stdout.write(
      `Published artifact ${String(art["id"])} v${String(art["currentVersion"])} (${String(art["title"])})\n`,
    );
    return;
  }

  if (group === "artifact" && sub === "delete") {
    const id = typeof flags["id"] === "string" ? flags["id"] : (extraPos[0] ?? "");
    const data = await callApi(conn, "POST", "/api/artifact/delete", { id });
    process.stdout.write(`Deleted artifact ${String(data["deletedId"])}\n`);
    return;
  }

  if (group === "artifact" && sub === "comments") {
    const id = typeof flags["id"] === "string" ? flags["id"] : (extraPos[0] ?? "");
    const data = await callApi(conn, "GET", `/api/artifact/comments?id=${encodeURIComponent(id)}`);
    const comments = (data["comments"] as Array<Record<string, unknown>>) ?? [];
    if (comments.length === 0) {
      process.stdout.write("No comments.\n");
      return;
    }
    for (const c of comments) {
      process.stdout.write(
        `[v${String(c["version"])}] ${String(c["authorId"])}: ${String(c["bodyMd"])}\n`,
      );
    }
    return;
  }

  if (group === "proc" && sub === "start") {
    const name = typeof flags["name"] === "string" ? flags["name"] : "job";
    const command =
      dashDash.length > 0
        ? dashDash.join(" ")
        : typeof flags["cmd"] === "string"
          ? flags["cmd"]
          : extraPos.join(" ");
    const data = await callApi(conn, "POST", "/api/proc/start", { name, command });
    const proc = data["proc"] as Record<string, unknown>;
    process.stdout.write(
      `Started background job "${String(proc["name"])}" (id=${String(proc["id"])}, pid=${String(proc["pid"])})\n`,
    );
    return;
  }

  if (group === "proc" && sub === "list") {
    const data = await callApi(conn, "GET", "/api/proc/list");
    const procs = (data["procs"] as Array<Record<string, unknown>>) ?? [];
    if (procs.length === 0) {
      process.stdout.write("No background jobs.\n");
      return;
    }
    for (const p of procs) {
      process.stdout.write(
        `${String(p["name"])} (${String(p["id"])}) [${String(p["status"])}] pid=${String(p["pid"] ?? "-")}\n`,
      );
    }
    return;
  }

  if (group === "proc" && sub === "stop") {
    const name = typeof flags["name"] === "string" ? flags["name"] : (extraPos[0] ?? "");
    const data = await callApi(conn, "POST", "/api/proc/stop", { name });
    process.stdout.write(data["stopped"] ? `Stopped ${name}\n` : `Job ${name} not running\n`);
    return;
  }

  throw new Error(`Unknown command: ${positionals.join(" ")}. Run lraft --help.`);
}

main().catch((err) => {
  process.stderr.write(`lraft error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
