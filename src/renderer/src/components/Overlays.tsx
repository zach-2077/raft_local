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
import { FolderOpen, Search, Trash2 } from "lucide-react";
import { DEFAULT_AGENT_CWD_TEMPLATE, type SearchHit } from "@shared/models";
import { RuntimeConfigFields, type RuntimeConfigValue } from "./RuntimeConfigFields";
import { useWorkspaceStore } from "../store/workspace";

export function CreateAgentDialog() {
  const open = useWorkspaceStore((s) => s.createAgentOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateAgentOpen);
  const runtimes = useWorkspaceStore((s) => s.runtimes);

  const firstAvailable = runtimes.find((r) => r.available)?.id ?? "claude";
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [runtimeCfg, setRuntimeCfg] = useState<RuntimeConfigValue>({
    runtimeId: firstAvailable,
    modelId: null,
    effort: null,
    serviceTier: null,
  });
  const [cwd, setCwd] = useState(DEFAULT_AGENT_CWD_TEMPLATE);
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      const preferred = runtimes.find((r) => r.available)?.id ?? "claude";
      setRuntimeCfg({
        runtimeId: preferred,
        modelId: null,
        effort: null,
        serviceTier: null,
      });
      setCwd(DEFAULT_AGENT_CWD_TEMPLATE);
      setError(null);
    }
  }, [open, runtimes]);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await window.raftLocal.createAgent({
        handle,
        name: name.trim() || handle,
        runtimeId: runtimeCfg.runtimeId,
        modelId: runtimeCfg.modelId,
        effort: runtimeCfg.effort,
        serviceTier: runtimeCfg.serviceTier,
        cwd,
        description,
        systemPrompt,
      });
      setHandle("");
      setName("");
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
          <DialogTitle>添加本地 Agent</DialogTitle>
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
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>Handle（用于 @提及）</FieldLabel>
                <Input
                  placeholder="例如 architect 或 coder"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>显示名称</FieldLabel>
                <Input
                  placeholder="例如 Architect"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>工作目录 (cwd)</FieldLabel>
                {cwd !== DEFAULT_AGENT_CWD_TEMPLATE ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setCwd(DEFAULT_AGENT_CWD_TEMPLATE)}
                  >
                    使用默认目录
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
                  选择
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
              <FieldLabel>角色与职责说明</FieldLabel>
              <Input
                placeholder="例如：负责系统架构设计与代码评审"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>附加系统提示词（可选）</FieldLabel>
              <Textarea
                rows={3}
                placeholder="给该 Agent 的专属准则或偏好…"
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
              取消
            </DialogClose>
            <DialogCommit
              form="create-agent-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!handle.trim() || submitting}
              loading={submitting}
            >
              创建 Agent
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

  const agent = agents.find((a) => a.id === editingAgentId) ?? null;
  const open = Boolean(agent);

  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [runtimeCfg, setRuntimeCfg] = useState<RuntimeConfigValue>({
    runtimeId: "claude",
    modelId: null,
    effort: null,
    serviceTier: null,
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
      setRuntimeCfg({
        runtimeId: agent.runtimeId,
        modelId: agent.modelId,
        effort: agent.effort,
        serviceTier: agent.serviceTier,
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
        runtimeId: runtimeCfg.runtimeId,
        modelId: runtimeCfg.modelId,
        effort: runtimeCfg.effort,
        serviceTier: runtimeCfg.serviceTier,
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
            编辑本地 Agent {agent ? `(@${agent.handle})` : ""}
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
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>Handle（用于 @提及）</FieldLabel>
                <Input
                  placeholder="例如 architect 或 coder"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>显示名称</FieldLabel>
                <Input
                  placeholder="例如 Architect"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>工作目录 (cwd)</FieldLabel>
                {agent ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setCwd(`~/.raft_local/agent/${agent.id}`)}
                  >
                    使用默认目录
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
                  选择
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
              <FieldLabel>角色与职责说明</FieldLabel>
              <Input
                placeholder="例如：负责系统架构设计与代码评审"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>附加系统提示词（可选）</FieldLabel>
              <Textarea
                rows={3}
                placeholder="给该 Agent 的专属准则或偏好…"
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
                删除 Agent
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <DialogClose render={<Button variant="outline" size="md" />}>
                取消
              </DialogClose>
              <DialogCommit
                form="edit-agent-form"
                type="submit"
                variant="primary"
                size="md"
                disabled={!handle.trim() || submitting}
                loading={submitting}
              >
                保存修改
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
            确认删除本地 Agent {agent ? `${agent.name} (@${agent.handle})` : ""}？
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <AlertDialogDescription>
            {helperText(
              `删除后会终止该 Agent 的本地会话与后台进程，移除私聊频道并释放 @${agent?.handle ?? ""}；公共频道里它已发送的历史消息与产物会保留。`,
              { why: "consequence", about: "agent" },
            )}
          </AlertDialogDescription>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline" size="md">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            variant="danger"
            size="md"
            loading={deleting}
            loadingLabel="正在删除 Agent"
            onClick={() => void handleDelete()}
          >
            确认删除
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

  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    try {
      const ch = await window.raftLocal.createChannel({
        slug,
        name: slug,
        description,
        memberAgentIds: agents.map((a) => a.id),
      });
      setSlug("");
      setDescription("");
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpen(false);
      await selectChannel(ch.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>新建本地频道</DialogTitle>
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
              <FieldLabel>频道标识 (#slug)</FieldLabel>
              <Input
                placeholder="例如 raft-local-dev"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel>用途描述</FieldLabel>
              <Input
                placeholder="这个频道主要讨论什么项目或模块…"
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
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              取消
            </DialogClose>
            <DialogCommit
              form="create-channel-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!slug.trim()}
            >
              创建频道
            </DialogCommit>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateTaskDialog() {
  const open = useWorkspaceStore((s) => s.createTaskOpen);
  const setOpen = useWorkspaceStore((s) => s.setCreateTaskOpen);
  const activeChannelId = useWorkspaceStore((s) => s.activeChannelId);
  const channels = useWorkspaceStore((s) => s.channels);
  const agents = useWorkspaceStore((s) => s.agents);
  const openTaskDetail = useWorkspaceStore((s) => s.openTaskDetail);

  const publicChannels = channels.filter((c) => c.kind === "channel");
  const [channelId, setChannelId] = useState(
    activeChannelId ?? publicChannels[0]?.id ?? "ch_general",
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);

  useEffect(() => {
    if (open && activeChannelId) {
      setChannelId(activeChannelId);
    }
  }, [open, activeChannelId]);

  const handleSubmit = async () => {
    if (!title.trim()) return;
    const task = await window.raftLocal.createTask({
      channelId,
      title,
      description,
      assigneeId,
    });
    setTitle("");
    setDescription("");
    setAssigneeId(null);
    setOpen(false);
    await openTaskDetail(task.id);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>新建任务</DialogTitle>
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
              <FieldLabel>所属频道</FieldLabel>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {publicChannels.map((ch) => (
                  <Button
                    key={ch.id}
                    type="button"
                    size="xs"
                    variant={channelId === ch.id ? "accent" : "outline"}
                    onClick={() => setChannelId(ch.id)}
                  >
                    #{ch.slug}
                  </Button>
                ))}
              </div>
            </Field>

            <Field>
              <FieldLabel>任务标题</FieldLabel>
              <Input
                placeholder="要完成什么具体工作…"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </Field>

            <Field>
              <FieldLabel>详细要求（可选）</FieldLabel>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel>指派给（指派给 Agent 会立即唤醒它开始处理）</FieldLabel>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant={assigneeId === null ? "accent" : "outline"}
                  onClick={() => setAssigneeId(null)}
                >
                  暂不指派
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={assigneeId === "me" ? "accent" : "outline"}
                  onClick={() => setAssigneeId("me")}
                >
                  You
                </Button>
                {agents.map((ag) => (
                  <Button
                    key={ag.id}
                    type="button"
                    size="xs"
                    variant={assigneeId === ag.id ? "accent" : "outline"}
                    onClick={() => setAssigneeId(ag.id)}
                  >
                    @{ag.handle}
                  </Button>
                ))}
              </div>
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="md" />}>
              取消
            </DialogClose>
            <DialogCommit
              form="create-task-form"
              type="submit"
              variant="primary"
              size="md"
              disabled={!title.trim()}
            >
              创建任务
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
            <span>搜索本地消息 (FTS5)</span>
          </DialogTitle>
          <DialogClose />
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Input
            autoFocus
            placeholder="输入关键词搜索所有频道、私信和线程…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <ScrollArea className="max-h-96" contentClassName="space-y-1.5">
            {query.trim() && hits.length === 0 ? (
              <div className="py-8 text-center">
                <TextSans size="small" variant="note">
                  未找到匹配「{query}」的消息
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
                        {h.authorId === "me" ? "You" : h.authorId}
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
