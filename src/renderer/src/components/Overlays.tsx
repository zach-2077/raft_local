import { useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogClose,
  DialogCommit,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  helperText,
  Input,
  ScrollArea,
  Textarea,
  TextMono,
  TextSans,
} from "@botiverse/raft-ui";
import { Dices, FolderOpen, Plus, Search, Trash2, UserPlus } from "lucide-react";
import {
  DEFAULT_AGENT_CWD_TEMPLATE,
  type ArtifactKind,
  type SearchHit,
} from "@shared/models";
import { createPixelAvatarCandidates } from "@shared/pixel-avatar";
import { RuntimeConfigFields, type RuntimeConfigValue } from "./RuntimeConfigFields";
import { ActorAvatar } from "./ActorAvatar";
import { useCreateTaskFormState } from "./create-task-state";
import { useI18n } from "../i18n";
import { useWorkspaceStore } from "../store/workspace";

function PixelAvatarPickerField({
  seed,
  candidates,
  onSelectSeed,
  onReroll,
}: {
  seed: string;
  candidates: string[];
  onSelectSeed: (nextSeed: string) => void;
  onReroll: () => void;
}) {
  const { t } = useI18n();
  return (
    <Field>
      <div className="flex items-center justify-between">
        <FieldLabel>{t("像素头像 (Pixel Avatar)", "Pixel Avatar")}</FieldLabel>
        <Button type="button" variant="outline" size="xs" onClick={onReroll}>
          <Dices className="mr-1 size-3.5" />
          {t("随机换一批", "Reroll")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line-seam bg-fill-subtle p-2.5">
        <ActorAvatar actorId="preview" agents={[]} seedOverride={seed} size="lg" />
        <div className="flex flex-wrap items-center gap-2">
          {candidates.map((cand) => {
            const active = cand === seed;
            return (
              <button
                key={cand}
                type="button"
                title={t("点击选用该像素头像", "Select this pixel avatar")}
                onClick={() => onSelectSeed(cand)}
                className={`cursor-pointer rounded-md p-0.5 transition-transform ${
                  active
                    ? "scale-105 ring-2 ring-line-strong"
                    : "opacity-80 hover:opacity-100"
                }`}
              >
                <ActorAvatar
                  actorId="preview"
                  agents={[]}
                  seedOverride={cand}
                  size="md"
                />
              </button>
            );
          })}
        </div>
      </div>
    </Field>
  );
}

export function CreateAgentDialog() {
  const open = useWorkspaceStore((s) => s.createAgentOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const { t } = useI18n();

  const firstAvailable = runtimes.find((r) => r.available)?.id ?? "claude";
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [avatarCandidates, setAvatarCandidates] = useState<string[]>(() =>
    createPixelAvatarCandidates("agent", 6),
  );
  const [avatarSeed, setAvatarSeed] = useState<string>(
    () => avatarCandidates[0] ?? "agent",
  );
  const [avatarLocked, setAvatarLocked] = useState(false);
  const [runtimeCfg, setRuntimeCfg] = useState<RuntimeConfigValue>({
    runtimeId: firstAvailable,
    modelId: null,
    effort: null,
    serviceTier: null,
    sessionIsolation: "channel",
  });
  const [cwd, setCwd] = useState(DEFAULT_AGENT_CWD_TEMPLATE);
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      const preferred = runtimes.find((r) => r.available)?.id ?? "claude";
      const freshCands = createPixelAvatarCandidates("agent", 6);
      setRuntimeCfg({
        runtimeId: preferred,
        modelId: null,
        effort: null,
        serviceTier: null,
        sessionIsolation: "channel",
      });
      setAvatarCandidates(freshCands);
      setAvatarSeed(freshCands[0] ?? "agent");
      setAvatarLocked(false);
      setCwd(DEFAULT_AGENT_CWD_TEMPLATE);
      setError(null);
    }
  }, [open, runtimes]);

  const effectiveCreateSeed = avatarLocked ? avatarSeed : (handle.trim() || avatarSeed);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await window.raftLocal.createAgent({
        handle,
        name: name.trim() || handle,
        avatarSeed: effectiveCreateSeed,
        runtimeId: runtimeCfg.runtimeId,
        modelId: runtimeCfg.modelId,
        effort: runtimeCfg.effort,
        serviceTier: runtimeCfg.serviceTier,
        sessionIsolation: runtimeCfg.sessionIsolation,
        cwd,
        description,
        systemPrompt,
      });
      setHandle("");
      setName("");
      setAvatarLocked(false);
      setCwd(DEFAULT_AGENT_CWD_TEMPLATE);
      setDescription("");
      setSystemPrompt("");
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("添加本地 Agent", "Add Local Agent")}</DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="create-agent-form"
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3.5">
            <PixelAvatarPickerField
              seed={effectiveCreateSeed}
              candidates={avatarCandidates}
              onSelectSeed={(s) => {
                setAvatarSeed(s);
                setAvatarLocked(true);
              }}
              onReroll={() => {
                const next = createPixelAvatarCandidates(handle || "agent", 6);
                setAvatarCandidates(next);
                setAvatarSeed(next[0]!);
                setAvatarLocked(true);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>
                  {t("Handle（用于 @提及）", "Handle (for @mentions)")}
                </FieldLabel>
                <Input
                  placeholder={t("例如 architect 或 coder", "e.g. architect or coder")}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>{t("显示名称", "Display name")}</FieldLabel>
                <Input
                  placeholder={t("例如 Architect", "e.g. Architect")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>{t("工作目录 (cwd)", "Working directory (cwd)")}</FieldLabel>
                {cwd !== DEFAULT_AGENT_CWD_TEMPLATE ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setCwd(DEFAULT_AGENT_CWD_TEMPLATE)}
                  >
                    {t("使用默认目录", "Use default directory")}
                  </Button>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Input
                  className="flex-1"
                  placeholder={DEFAULT_AGENT_CWD_TEMPLATE}
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => {
                    void window.raftLocal.pickDirectory().then((dir) => {
                      if (dir) setCwd(dir);
                    });
                  }}
                >
                  <FolderOpen className="mr-1 size-4" />
                  {t("选择", "Browse")}
                </Button>
              </div>
            </Field>

            <RuntimeConfigFields
              runtimes={runtimes}
              cwd={cwd}
              value={runtimeCfg}
              onChange={setRuntimeCfg}
            />

            <Field>
              <FieldLabel>{t("角色与职责说明", "Role & description")}</FieldLabel>
              <Input
                placeholder={t(
                  "例如：负责系统架构设计与代码评审",
                  "e.g. Owns architecture design and code reviews",
                )}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>
                {t("附加系统提示词（可选）", "Custom instructions (optional)")}
              </FieldLabel>
              <Textarea
                rows={3}
                placeholder={t(
                  "给该 Agent 的专属准则或偏好…",
                  "Additional guidelines or preferences for this Agent…",
                )}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
            </Field>

            {error ? (
              <TextSans size="small" variant="danger">
                {error}
              </TextSans>
            ) : null}
          </DialogBody>

          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              {t("取消", "Cancel")}
            </DialogClose>
            <DialogCommit
              form="create-agent-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!handle.trim() || submitting}
              loading={submitting}
            >
              {t("创建 Agent", "Create Agent")}
            </DialogCommit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditAgentDialog() {
  const editingAgentId = useWorkspaceStore((s) => s.editingAgentId);
  const setEditingAgentId = useWorkspaceStore((s) => s.setEditingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const agents = useWorkspaceStore((s) => s.agents);
  const runtimes = useWorkspaceStore((s) => s.runtimes);
  const { t } = useI18n();

  const agent = agents.find((a) => a.id === editingAgentId) ?? null;
  const open = Boolean(agent);

  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [avatarSeed, setAvatarSeed] = useState("");
  const [avatarCandidates, setAvatarCandidates] = useState<string[]>([]);
  const [runtimeCfg, setRuntimeCfg] = useState<RuntimeConfigValue>({
    runtimeId: "claude",
    modelId: null,
    effort: null,
    serviceTier: null,
    sessionIsolation: "channel",
  });
  const [cwd, setCwd] = useState("");
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (agent) {
      setHandle(agent.handle);
      setName(agent.name);
      setAvatarSeed(agent.avatarSeed);
      setAvatarCandidates([
        agent.avatarSeed,
        ...createPixelAvatarCandidates(agent.handle, 5),
      ]);
      setRuntimeCfg({
        runtimeId: agent.runtimeId,
        modelId: agent.modelId,
        effort: agent.effort,
        serviceTier: agent.serviceTier,
        sessionIsolation: agent.sessionIsolation,
      });
      setCwd(agent.cwd);
      setDescription(agent.description);
      setSystemPrompt(agent.systemPrompt);
      setError(null);
    }
  }, [agent]);

  const handleSubmit = async () => {
    if (!agent) return;
    setError(null);
    setSubmitting(true);
    try {
      await window.raftLocal.updateAgent({
        id: agent.id,
        handle,
        name: name.trim() || handle,
        avatarSeed,
        runtimeId: runtimeCfg.runtimeId,
        modelId: runtimeCfg.modelId,
        effort: runtimeCfg.effort,
        serviceTier: runtimeCfg.serviceTier,
        sessionIsolation: runtimeCfg.sessionIsolation,
        cwd,
        description,
        systemPrompt,
      });
      (document.activeElement as HTMLElement | null)?.blur?.();
      setEditingAgentId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setEditingAgentId(null);
        }
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>
            {t("编辑本地 Agent", "Edit Local Agent")}{" "}
            {agent ? `(@${agent.handle})` : ""}
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="edit-agent-form"
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3.5">
            <PixelAvatarPickerField
              seed={avatarSeed || handle}
              candidates={avatarCandidates}
              onSelectSeed={setAvatarSeed}
              onReroll={() => {
                const next = createPixelAvatarCandidates(handle || "agent", 6);
                setAvatarCandidates(next);
                setAvatarSeed(next[0]!);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>
                  {t("Handle（用于 @提及）", "Handle (for @mentions)")}
                </FieldLabel>
                <Input
                  placeholder={t("例如 architect 或 coder", "e.g. architect or coder")}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>{t("显示名称", "Display name")}</FieldLabel>
                <Input
                  placeholder={t("例如 Architect", "e.g. Architect")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>{t("工作目录 (cwd)", "Working directory (cwd)")}</FieldLabel>
                {agent ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setCwd(`~/.raft_local/agent/${agent.id}`)}
                  >
                    {t("使用默认目录", "Use default directory")}
                  </Button>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Input
                  className="flex-1"
                  placeholder={
                    agent ? `~/.raft_local/agent/${agent.id}` : DEFAULT_AGENT_CWD_TEMPLATE
                  }
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => {
                    void window.raftLocal.pickDirectory().then((dir) => {
                      if (dir) setCwd(dir);
                    });
                  }}
                >
                  <FolderOpen className="mr-1 size-4" />
                  {t("选择", "Browse")}
                </Button>
              </div>
            </Field>

            <RuntimeConfigFields
              runtimes={runtimes}
              cwd={cwd}
              value={runtimeCfg}
              previousSessionIsolation={agent?.sessionIsolation}
              onChange={setRuntimeCfg}
            />

            <Field>
              <FieldLabel>{t("角色与职责说明", "Role & description")}</FieldLabel>
              <Input
                placeholder={t(
                  "例如：负责系统架构设计与代码评审",
                  "e.g. Owns architecture design and code reviews",
                )}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>
                {t("附加系统提示词（可选）", "Custom instructions (optional)")}
              </FieldLabel>
              <Textarea
                rows={3}
                placeholder={t(
                  "给该 Agent 的专属准则或偏好…",
                  "Additional guidelines or preferences for this Agent…",
                )}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
            </Field>

            {error ? (
              <TextSans size="small" variant="danger">
                {error}
              </TextSans>
            ) : null}
          </DialogBody>

          <DialogFooter className="flex items-center justify-between">
            {agent ? (
              <Button
                type="button"
                variant="danger-outline"
                size="md"
                onClick={() => {
                  const id = agent.id;
                  (document.activeElement as HTMLElement | null)?.blur?.();
                  setEditingAgentId(null);
                  setDeletingAgentId(id);
                }}
              >
                <Trash2 className="mr-1 size-3.5" />
                {t("删除 Agent", "Delete Agent")}
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <DialogClose render={<Button variant="outline" size="md" />}>
                {t("取消", "Cancel")}
              </DialogClose>
              <DialogCommit
                form="edit-agent-form"
                type="submit"
                variant="primary"
                size="md"
                disabled={!handle.trim() || submitting}
                loading={submitting}
              >
                {t("保存修改", "Save changes")}
              </DialogCommit>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteAgentDialog() {
  const deletingAgentId = useWorkspaceStore((s) => s.deletingAgentId);
  const setDeletingAgentId = useWorkspaceStore((s) => s.setDeletingAgentId);
  const agents = useWorkspaceStore((s) => s.agents);
  const [deleting, setDeleting] = useState(false);
  const { t } = useI18n();

  const agent = agents.find((a) => a.id === deletingAgentId) ?? null;
  const open = Boolean(agent);

  const handleDelete = async () => {
    if (!agent || deleting) return;
    setDeleting(true);
    try {
      await window.raftLocal.deleteAgent(agent.id);
      (document.activeElement as HTMLElement | null)?.blur?.();
      setDeletingAgentId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !deleting) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setDeletingAgentId(null);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t(
              `确认删除本地 Agent ${agent ? `${agent.name} (@${agent.handle})` : ""}？`,
              `Delete local Agent ${agent ? `${agent.name} (@${agent.handle})` : ""}?`,
            )}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <AlertDialogDescription>
            {helperText(
              t(
                `删除后会终止该 Agent 的本地会话与后台进程，移除私聊频道并释放 @${agent?.handle ?? ""}；公共频道里它已发送的历史消息与产物会保留。`,
                `Stops this Agent's active sessions and background jobs, removes its DM channel, and frees @${agent?.handle ?? ""}. Messages and artifacts already posted in shared channels remain intact.`,
              ),
              { why: "consequence", about: "agent" },
            )}
          </AlertDialogDescription>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" size="md">
            {t("取消", "Cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            size="md"
            loading={deleting}
            loadingLabel={t("正在删除 Agent", "Deleting Agent")}
            onClick={() => void handleDelete()}
          >
            {t("确认删除", "Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CreateChannelDialog() {
  const open = useWorkspaceStore((s) => s.createChannelOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateChannelOpen);
  const agents = useWorkspaceStore((s) => s.agents);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const { t } = useI18n();

  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedAgentIds([]);
      setError(null);
    }
  }, [open]);

  const toggleAgent = (agentId: string, checked: boolean) => {
    setSelectedAgentIds((prev) =>
      checked ? [...new Set([...prev, agentId])] : prev.filter((id) => id !== agentId),
    );
  };

  const handleSubmit = async () => {
    setError(null);
    try {
      const ch = await window.raftLocal.createChannel({
        slug,
        name: slug,
        description,
        memberAgentIds: selectedAgentIds,
      });
      setSlug("");
      setDescription("");
      setSelectedAgentIds([]);
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpen(false);
      await selectChannel(ch.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("新建本地频道", "Create Local Channel")}</DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="create-channel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3">
            <Field>
              <FieldLabel>{t("频道标识 (#slug)", "Channel slug (#slug)")}</FieldLabel>
              <Input
                placeholder={t("例如 raft-local-dev", "e.g. raft-local-dev")}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t("用途描述", "Description")}</FieldLabel>
              <Input
                placeholder={t(
                  "这个频道主要讨论什么项目或模块…",
                  "What project or topic is this channel for…",
                )}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            {agents.length > 0 ? (
              <Field>
                <FieldLabel>
                  {t(
                    "邀请本地 Agent 加入频道（仅受邀成员可被 @唤醒）",
                    "Invite local Agents (only invited members can be @mentioned)",
                  )}
                </FieldLabel>
                <ScrollArea className="max-h-44 pt-1" contentClassName="space-y-1.5">
                  {agents.map((ag) => {
                    const checked = selectedAgentIds.includes(ag.id);
                    return (
                      <label
                        key={ag.id}
                        className="flex cursor-pointer items-center justify-between rounded-md border border-line-seam p-2 hover:bg-fill-subtle"
                      >
                        <div className="flex items-center gap-2">
                          <ActorAvatar
                            actorId={ag.id}
                            agents={agents}
                            size="xs"
                            showPresence
                          />
                          <div>
                            <TextSans size="small">{ag.name}</TextSans>
                            <TextMono size="meta" variant="note">
                              @{ag.handle} · {ag.runtimeId}
                            </TextMono>
                          </div>
                        </div>
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(val) => toggleAgent(ag.id, Boolean(val))}
                        />
                      </label>
                    );
                  })}
                </ScrollArea>
              </Field>
            ) : null}
            {error ? (
              <TextSans size="small" variant="danger">
                {error}
              </TextSans>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              {t("取消", "Cancel")}
            </DialogClose>
            <DialogCommit
              form="create-channel-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!slug.trim()}
            >
              {t("创建频道", "Create channel")}
            </DialogCommit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ChannelMembersDialog() {
  const channelId = useWorkspaceStore((s) => s.inviteChannelAgentsId);
  const setChannelId = useWorkspaceStore((s) => s.setInviteChannelAgentsId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const setCreateAgentOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const { t } = useI18n();

  const channel = channels.find((c) => c.id === channelId) ?? null;
  const open = Boolean(channel);

  const toggleMember = (agentId: string) => {
    if (!channel) return;
    const currentAgents = channel.memberIds.filter((id) => id !== "me");
    const inChannel = currentAgents.includes(agentId);
    const next = inChannel
      ? currentAgents.filter((id) => id !== agentId)
      : [...currentAgents, agentId];
    void window.raftLocal.setChannelMembers(channel.id, next);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setChannelId(null);
        }
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="size-4" />
            <span>
              {t("管理频道成员", "Manage Channel Members")}{" "}
              {channel ? `#${channel.slug}` : ""}
            </span>
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <DialogBody className="space-y-3">
          <TextSans size="small" variant="note">
            {t(
              "只有加入该频道的 Agent 才能在此频道被 @唤醒：",
              "Only Agents invited to this channel can be @mentioned and woken here:",
            )}
          </TextSans>

          {agents.length === 0 ? (
            <div className="space-y-3 rounded-lg border border-line-seam py-8 text-center">
              <TextSans size="small" variant="note">
                {t(
                  "还没有创建本地 Agent",
                  "No local Agents created yet.",
                )}
              </TextSans>
              <div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setChannelId(null);
                    setCreateAgentOpen(true);
                  }}
                >
                  <Plus className="mr-1 size-3.5" />
                  {t("创建第一个 Agent", "Create first Agent")}
                </Button>
              </div>
            </div>
          ) : (
            <ScrollArea className="max-h-80" contentClassName="space-y-2">
              {agents.map((ag) => {
                const inChannel = Boolean(channel?.memberIds.includes(ag.id));
                return (
                  <div
                    key={ag.id}
                    className="flex items-center justify-between rounded-lg border border-line-seam p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ActorAvatar
                        actorId={ag.id}
                        agents={agents}
                        size="sm"
                        showPresence
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <TextSans size="small" className="truncate font-semibold">
                            {ag.name}
                          </TextSans>
                          <Badge variant="default" appearance="outline">
                            {ag.runtimeId}
                          </Badge>
                        </div>
                        <TextMono size="meta" variant="note" className="truncate">
                          @{ag.handle}
                          {ag.description ? ` · ${ag.description}` : ""}
                        </TextMono>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant={inChannel ? "outline" : "primary"}
                      onClick={() => toggleMember(ag.id)}
                    >
                      {inChannel
                        ? t("移出频道", "Remove")
                        : t("邀请加入", "Invite")}
                    </Button>
                  </div>
                );
              })}
            </ScrollArea>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="primary" size="md" />}>
            {t("完成", "Done")}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditChannelDialog() {
  const editingChannelId = useWorkspaceStore((s) => s.editingChannelId);
  const setEditingChannelId = useWorkspaceStore((s) => s.setEditingChannelId);
  const setDeletingChannelId = useWorkspaceStore((s) => s.setDeletingChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const { t } = useI18n();

  const channel = channels.find((c) => c.id === editingChannelId) ?? null;
  const open = Boolean(channel);
  const isGeneral = channel?.id === "ch_general" || channel?.slug === "general";

  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (channel) {
      setSlug(channel.slug);
      setDescription(channel.description);
      setError(null);
    }
  }, [channel]);

  const handleSubmit = async () => {
    if (!channel || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await window.raftLocal.updateChannel({
        channelId: channel.id,
        ...(!isGeneral ? { slug, name: slug } : {}),
        description,
      });
      (document.activeElement as HTMLElement | null)?.blur?.();
      setEditingChannelId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setEditingChannelId(null);
        }
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {t("编辑频道", "Edit Channel")} {channel ? `#${channel.slug}` : ""}
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="edit-channel-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3">
            <Field>
              <FieldLabel>{t("频道标识 (#slug)", "Channel slug (#slug)")}</FieldLabel>
              <Input
                value={slug}
                disabled={isGeneral}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>{t("用途描述", "Description")}</FieldLabel>
              <Input
                placeholder={t(
                  "这个频道主要讨论什么项目或模块…",
                  "What project or topic is this channel for…",
                )}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            {error ? (
              <TextSans size="small" variant="danger">
                {error}
              </TextSans>
            ) : null}
          </DialogBody>
          <DialogFooter className="flex items-center justify-between">
            {channel && !isGeneral ? (
              <Button
                type="button"
                variant="danger-outline"
                size="md"
                onClick={() => {
                  const id = channel.id;
                  (document.activeElement as HTMLElement | null)?.blur?.();
                  setEditingChannelId(null);
                  setDeletingChannelId(id);
                }}
              >
                <Trash2 className="mr-1 size-3.5" />
                {t("删除频道", "Delete channel")}
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <DialogClose render={<Button variant="outline" size="md" />}>
                {t("取消", "Cancel")}
              </DialogClose>
              <DialogCommit
                form="edit-channel-form"
                type="submit"
                variant="primary"
                size="md"
                disabled={!slug.trim() || submitting}
                loading={submitting}
              >
                {t("保存修改", "Save changes")}
              </DialogCommit>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteChannelDialog() {
  const deletingChannelId = useWorkspaceStore((s) => s.deletingChannelId);
  const setDeletingChannelId = useWorkspaceStore((s) => s.setDeletingChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const [deleting, setDeleting] = useState(false);
  const { t } = useI18n();

  const channel = channels.find((c) => c.id === deletingChannelId) ?? null;
  const open = Boolean(channel);

  const handleDelete = async () => {
    if (!channel || deleting) return;
    setDeleting(true);
    try {
      await window.raftLocal.deleteChannel(channel.id);
      (document.activeElement as HTMLElement | null)?.blur?.();
      setDeletingChannelId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !deleting) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setDeletingChannelId(null);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t(
              `确认删除频道 ${channel ? `#${channel.slug}` : ""}？`,
              `Delete channel ${channel ? `#${channel.slug}` : ""}?`,
            )}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <AlertDialogDescription>
            {helperText(
              t(
                `删除后将一并清除 #${channel?.slug ?? ""} 内的全部消息、任务与关联产物，操作不可恢复。`,
                `Permanently removes all messages, tasks, and artifacts inside #${channel?.slug ?? ""}. This action cannot be undone.`,
              ),
              { why: "consequence", about: "channel" },
            )}
          </AlertDialogDescription>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" size="md">
            {t("取消", "Cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            size="md"
            loading={deleting}
            loadingLabel={t("正在删除频道", "Deleting channel")}
            onClick={() => void handleDelete()}
          >
            {t("确认删除", "Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const DEFAULT_MD_ZH = "# 新协作文档\n\n在这里记录方案或交给 `@agent` 持续迭代。\n";
const DEFAULT_MD_EN =
  "# Collaborative Document\n\nDraft specs here or hand off to `@agent` for iterative revisions.\n";
const DEFAULT_HTML_ZH =
  "<!doctype html>\n<html>\n<head>\n  <meta charset=\"utf-8\" />\n  <style>\n    body { font-family: system-ui, sans-serif; padding: 24px; }\n  </style>\n</head>\n<body>\n  <h2>本地交互原型预览</h2>\n  <p>可在侧栏直接编辑新版本，或在底部批注让 @agent 修改。</p>\n</body>\n</html>\n";
const DEFAULT_HTML_EN =
  "<!doctype html>\n<html>\n<head>\n  <meta charset=\"utf-8\" />\n  <style>\n    body { font-family: system-ui, sans-serif; padding: 24px; }\n  </style>\n</head>\n<body>\n  <h2>Interactive Local Prototype</h2>\n  <p>Edit new revisions inline or leave feedback below to wake @agent.</p>\n</body>\n</html>\n";

export function CreateArtifactDialog() {
  const open = useWorkspaceStore((s) => s.createArtifactOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateArtifactOpen);
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const openArtifact = useWorkspaceStore((s) => s.openArtifact);
  const { isZh, t } = useI18n();

  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ArtifactKind>("markdown");
  const [contentText, setContentText] = useState(isZh ? DEFAULT_MD_ZH : DEFAULT_MD_EN);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && !title.trim()) {
      setContentText(
        kind === "html"
          ? isZh
            ? DEFAULT_HTML_ZH
            : DEFAULT_HTML_EN
          : isZh
            ? DEFAULT_MD_ZH
            : DEFAULT_MD_EN,
      );
    }
  }, [open, isZh, kind, title]);

  const switchKind = (nextKind: ArtifactKind) => {
    setKind(nextKind);
    const isStarterMd =
      contentText === DEFAULT_MD_ZH || contentText === DEFAULT_MD_EN;
    const isStarterHtml =
      contentText === DEFAULT_HTML_ZH || contentText === DEFAULT_HTML_EN;
    if (nextKind === "html" && isStarterMd) {
      setContentText(isZh ? DEFAULT_HTML_ZH : DEFAULT_HTML_EN);
    } else if (nextKind === "markdown" && isStarterHtml) {
      setContentText(isZh ? DEFAULT_MD_ZH : DEFAULT_MD_EN);
    }
  };

  const handleSubmit = async () => {
    const channelId = activeChannelId ?? "ch_general";
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      const detail = await window.raftLocal.publishArtifact({
        channelId,
        title: title.trim(),
        kind,
        contentText,
        note: t("初始版本", "Initial version"),
      });
      setTitle("");
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpen(false);
      await openArtifact(detail.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>
            {t("新建协作产物 (Artifact)", "New Collaborative Artifact")}
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="create-artifact-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>{t("产物标题", "Artifact title")}</FieldLabel>
                <Input
                  placeholder={t(
                    "例如 架构设计稿 或 交互原型",
                    "e.g. Architecture Spec or Interactive Prototype",
                  )}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>{t("类型", "Format")}</FieldLabel>
                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={kind === "markdown" ? "accent" : "outline"}
                    onClick={() => switchKind("markdown")}
                  >
                    {t("Markdown 文档", "Markdown")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={kind === "html" ? "accent" : "outline"}
                    onClick={() => switchKind("html")}
                  >
                    {t("HTML 沙箱页面", "HTML Sandbox")}
                  </Button>
                </div>
              </Field>
            </div>

            <Field>
              <FieldLabel>{t("初始内容", "Initial content")}</FieldLabel>
              <Textarea
                rows={8}
                value={contentText}
                onChange={(e) => setContentText(e.target.value)}
                required
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              {t("取消", "Cancel")}
            </DialogClose>
            <DialogCommit
              form="create-artifact-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!title.trim() || submitting}
              loading={submitting}
            >
              {t("发布 v1", "Publish v1")}
            </DialogCommit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteArtifactDialog() {
  const deletingArtifactId = useWorkspaceStore((s) => s.deletingArtifactId);
  const setDeletingArtifactId = useWorkspaceStore((s) => s.setDeletingArtifactId);
  const artifacts = useWorkspaceStore((s) => s.artifacts);
  const rightColumn = useWorkspaceStore((s) => s.rightColumn);
  const setRightColumn = useWorkspaceStore((s) => s.setRightColumn);
  const [deleting, setDeleting] = useState(false);
  const { t } = useI18n();

  const artifact = artifacts.find((a) => a.id === deletingArtifactId) ?? null;
  const open = Boolean(artifact);

  const handleDelete = async () => {
    if (!artifact || deleting) return;
    setDeleting(true);
    try {
      await window.raftLocal.deleteArtifact(artifact.id);
      if (rightColumn?.kind === "artifact" && rightColumn.artifactId === artifact.id) {
        setRightColumn(null);
      }
      (document.activeElement as HTMLElement | null)?.blur?.();
      setDeletingArtifactId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !deleting) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          setDeletingArtifactId(null);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t(
              `确认删除产物「${artifact?.title ?? ""}」？`,
              `Delete artifact "${artifact?.title ?? ""}"?`,
            )}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <AlertDialogDescription>
            {helperText(
              t(
                `删除后将永久移除该产物的全部 ${String(artifact?.currentVersion ?? 1)} 个本地版本文件与批注记录；频道内的历史发布消息仍会保留，操作不可恢复。`,
                `Permanently removes all ${String(artifact?.currentVersion ?? 1)} local revision file(s) and feedback comments for this artifact. Historical publish messages in the channel remain intact. This action cannot be undone.`,
              ),
              { why: "consequence", about: "artifact" },
            )}
          </AlertDialogDescription>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" size="md">
            {t("取消", "Cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            size="md"
            loading={deleting}
            loadingLabel={t("正在删除产物", "Deleting artifact")}
            onClick={() => void handleDelete()}
          >
            {t("确认删除", "Delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CreateTaskDialog() {
  const open = useWorkspaceStore((s) => s.createTaskOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateTaskOpen);
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);
  const { t } = useI18n();

  const {
    publicChannels,
    effectiveChannelId,
    setChannelId,
    selectedChannel,
    channelAgents,
    title,
    setTitle,
    description,
    setDescription,
    assigneeIds,
    setAssigneeIds,
    toggleCreateAssignee,
  } = useCreateTaskFormState({
    open,
    activeChannelId,
    channels,
    agents,
  });

  const handleSubmit = async () => {
    if (!title.trim() || !selectedChannel) return;
    const task = await window.raftLocal.createTask({
      channelId: effectiveChannelId,
      title,
      description,
      assigneeIds,
    });
    setTitle("");
    setDescription("");
    setAssigneeIds([]);
    setOpen(false);
    await openTaskDetail(task.id);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("新建任务", "Create Task")}</DialogTitle>
          <DialogClose />
        </DialogHeader>
        <form
          id="create-task-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <DialogBody className="space-y-3">
            <Field>
              <FieldLabel>{t("所属频道", "Channel")}</FieldLabel>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {publicChannels.map((ch) => (
                  <Button
                    key={ch.id}
                    type="button"
                    size="xs"
                    data-testid={`create-task-channel-${ch.slug}`}
                    aria-pressed={effectiveChannelId === ch.id}
                    variant={effectiveChannelId === ch.id ? "accent" : "outline"}
                    onClick={() => setChannelId(ch.id)}
                  >
                    #{ch.slug}
                  </Button>
                ))}
              </div>
            </Field>

            <Field>
              <FieldLabel>{t("任务标题", "Task title")}</FieldLabel>
              <Input
                placeholder={t("要完成什么具体工作…", "What needs to be done…")}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </Field>

            <Field>
              <FieldLabel>{t("详细要求（可选）", "Details (optional)")}</FieldLabel>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>
                {t(
                  "指派给（可多选该频道内的成员，指派的 Agent 会立即被唤醒）",
                  "Assignees (multi-select channel members; assigned Agents wake immediately)",
                )}
              </FieldLabel>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant={assigneeIds.length === 0 ? "accent" : "outline"}
                  onClick={() => setAssigneeIds([])}
                >
                  {t("暂不指派", "Unassigned")}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={assigneeIds.includes("me") ? "accent" : "outline"}
                  onClick={() => toggleCreateAssignee("me")}
                >
                  {t("你", "You")}
                </Button>
                {channelAgents.map((ag) => (
                  <Button
                    key={ag.id}
                    type="button"
                    size="xs"
                    variant={assigneeIds.includes(ag.id) ? "accent" : "outline"}
                    onClick={() => toggleCreateAssignee(ag.id)}
                  >
                    @{ag.handle}
                  </Button>
                ))}
              </div>
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              {t("取消", "Cancel")}
            </DialogClose>
            <DialogCommit
              form="create-task-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!title.trim() || !selectedChannel}
            >
              {t("创建任务", "Create task")}
            </DialogCommit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SearchDialog() {
  const open = useWorkspaceStore((s) => s.searchOpen);
  const setOpen = useWorkspaceStore((s) => s.setSearchOpen);
  const selectChannel = useWorkspaceStore((s) => s.selectChannel);
  const openThread = useWorkspaceStore((s) => s.openThread);
  const { t } = useI18n();

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      return;
    }
    const timer = setTimeout(() => {
      void window.raftLocal.searchMessages(trimmed).then(setHits);
    }, 120);
    return () => clearTimeout(timer);
  }, [query, open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg" placement="top">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="size-4" />
            <span>{t("搜索本地消息 (FTS5)", "Search Local Messages (FTS5)")}</span>
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Input
            autoFocus
            placeholder={t(
              "输入关键词搜索所有频道、私信和线程…",
              "Search across all channels, DMs, and threads…",
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <ScrollArea className="max-h-96" contentClassName="space-y-1.5">
            {query.trim() && hits.length === 0 ? (
              <div className="py-8 text-center">
                <TextSans size="small" variant="note">
                  {t(`未找到匹配「${query}」的消息`, `No messages matching "${query}"`)}
                </TextSans>
              </div>
            ) : (
              hits.map((h) => (
                <button
                  key={h.messageId}
                  type="button"
                  className="flex w-full cursor-pointer flex-col items-start gap-1 rounded-md border border-line-seam p-2.5 text-left hover:bg-fill-subtle"
                  onClick={() => {
                    (document.activeElement as HTMLElement | null)?.blur?.();
                    setOpen(false);
                    void selectChannel(h.channelId).then(() => {
                      if (h.threadRootId) {
                        void openThread(h.threadRootId);
                      }
                    });
                  }}
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="default" appearance="soft">
                        #{h.channelSlug}
                      </Badge>
                      <TextMono size="meta">
                        {h.authorId === "me" ? t("你", "You") : h.authorId}
                      </TextMono>
                    </div>
                    <TextMono size="meta" variant="note">
                      {new Date(h.createdAt).toLocaleString()}
                    </TextMono>
                  </div>
                  <TextSans size="small" className="line-clamp-2">
                    {h.snippet}
                  </TextSans>
                </button>
              ))
            )}
          </ScrollArea>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
