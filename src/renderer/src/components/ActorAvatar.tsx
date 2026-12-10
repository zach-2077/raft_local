import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarImage,
  type AvatarSize,
} from "@botiverse/raft-ui";
import type { AgentProfile } from "@shared/models";
import { getPixelAvatarDataUri } from "@shared/pixel-avatar";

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

export function ActorAvatar({
  actorId,
  agents,
  size = "md",
  showPresence = false,
  seedOverride,
}: {
  actorId: string;
  agents: AgentProfile[];
  size?: AvatarSize;
  showPresence?: boolean;
  seedOverride?: string;
}) {
  if (actorId === "me" && !seedOverride) {
    return (
      <Avatar type="human" size={size}>
        <AvatarFallback>ME</AvatarFallback>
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
    <Avatar type="agent" size={size}>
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
