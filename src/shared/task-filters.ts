import type { ActorId, TaskItem } from "./models";

export type TaskAssigneeFilter = "all" | "me" | "unassigned" | string;

export function getEffectiveTaskAssignees(
  task: Pick<TaskItem, "assigneeIds" | "assigneeId">,
): ActorId[] {
  if (Array.isArray(task.assigneeIds) && task.assigneeIds.length > 0) {
    return task.assigneeIds;
  }
  return task.assigneeId ? [task.assigneeId] : [];
}

export function resolveTaskAssigneeFilter(
  rawFilter: TaskAssigneeFilter,
  validAgentIds: readonly string[],
): TaskAssigneeFilter {
  if (
    rawFilter === "all" ||
    rawFilter === "me" ||
    rawFilter === "unassigned" ||
    validAgentIds.includes(rawFilter)
  ) {
    return rawFilter;
  }
  return "all";
}

export function filterTasksByAssignee<
  T extends Pick<TaskItem, "assigneeIds" | "assigneeId">,
>(
  tasks: readonly T[],
  rawFilter: TaskAssigneeFilter,
  validAgentIds: readonly string[],
): T[] {
  const filter = resolveTaskAssigneeFilter(rawFilter, validAgentIds);
  if (filter === "all") return [...tasks];
  if (filter === "me") {
    return tasks.filter((item) => getEffectiveTaskAssignees(item).includes("me"));
  }
  if (filter === "unassigned") {
    return tasks.filter((item) => getEffectiveTaskAssignees(item).length === 0);
  }
  return tasks.filter((item) => getEffectiveTaskAssignees(item).includes(filter));
}

export function summarizeTaskAssigneeCounts(
  tasks: readonly Pick<TaskItem, "assigneeIds" | "assigneeId">[],
  agentIds: readonly string[],
): {
  all: number;
  me: number;
  unassigned: number;
  byAgentId: Map<string, number>;
} {
  let me = 0;
  let unassigned = 0;
  const byAgentId = new Map<string, number>();
  for (const id of agentIds) {
    byAgentId.set(id, 0);
  }

  for (const item of tasks) {
    const assignees = getEffectiveTaskAssignees(item);
    if (assignees.length === 0) {
      unassigned++;
      continue;
    }
    if (assignees.includes("me")) {
      me++;
    }
    for (const aid of assignees) {
      if (byAgentId.has(aid)) {
        byAgentId.set(aid, (byAgentId.get(aid) ?? 0) + 1);
      }
    }
  }

  return {
    all: tasks.length,
    me,
    unassigned,
    byAgentId,
  };
}
