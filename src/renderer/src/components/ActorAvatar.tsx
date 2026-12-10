import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
  type AvatarSize,
} from "@botiverse/raft-ui";
import type { AgentProfile } from "@shared/models";
import { getPixelAvatarDataUri } from "@shared/pixel-avatar";
import { useWorkspaceStore } from "../store/workspace";

function presenceForStatus(
  status: AgentProfile["status"],
): "online" | "busy" | "error" | "offline" {
  switch (status) {
    case "working":
    case "stuck":
      return "busy";
    case "error":
      return "error";
    case "stopped":
      return "offline";
    case "idle":
    default:
      return "online";
  }
}

function initialsFromUserName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "ME";
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]!.charAt(0)}${parts[1]!.charAt(0)}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function ActorAvatar({
  actorId,
  agents,
  size = "md",
  showPresence = false,
  seedOverride,
  humanShape = false,
}: {
  actorId: string;
  agents: AgentProfile[];
  size?: AvatarSize;
  showPresence?: boolean;
  seedOverride?: string;
  humanShape?: boolean;
}) {
  const userName = useWorkspaceStore((s) => s.preferences.userName);
  const userAvatarSeed = useWorkspaceStore((s) => s.preferences.userAvatarSeed);
  const userAvatarImageUrl = useWorkspaceStore((s) => s.preferences.userAvatarImageUrl);

  if (actorId === "me" && !seedOverride) {
    const label = userName.trim() || "Me";
    const initials = initialsFromUserName(userName);
    const customSrc =
      userAvatarImageUrl ??
      (userAvatarSeed ? getPixelAvatarDataUri(userAvatarSeed) : null);
    const isPixel = !userAvatarImageUrl && Boolean(userAvatarSeed);

    return (
      <Avatar type="human" size={size}>
        {customSrc ? (
          <AvatarImage
            src={customSrc}
            alt={label}
            className={isPixel ? "[image-rendering:pixelated]" : "object-cover"}
          />
        ) : null}
        <AvatarFallback>{initials}</AvatarFallback>
        {showPresence ? <AvatarBadge presence="online" /> : null}
      </Avatar>
    );
  }

  const agent = agents.find((a) => a.id === actorId || a.handle === actorId);
  const seed = seedOverride ?? agent?.avatarSeed ?? agent?.handle ?? actorId;
  const pixelSrc = getPixelAvatarDataUri(seed);
  const initials = (agent?.name ?? actorId)
    .replace(/^@/, "")
    .slice(0, 2)
    .toUpperCase();

  return (
    <Avatar type={humanShape ? "human" : "agent"} size={size}>
      <AvatarImage
        src={pixelSrc}
        alt={agent?.name ?? actorId}
        className="[image-rendering:pixelated]"
      />
      <AvatarFallback>{initials}</AvatarFallback>
      {showPresence && agent ? (
        <AvatarBadge presence={presenceForStatus(agent.status)} />
      ) : null}
    </Avatar>
  );
}
