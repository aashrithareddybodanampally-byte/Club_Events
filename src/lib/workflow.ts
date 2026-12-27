import {
  isActiveMember,
  type MembershipContext,
  type Role,
  type TaskStatus,
} from "@/lib/permissions";

export interface WorkflowTaskState {
  clubId: string;
  portfolioId: string;
  assigneeId: string | null;
  assigneeRole?: Role | null;
  status: TaskStatus;
  needsChairApproval: boolean;
  blockedBy: string | null;
  blockerStatus?: TaskStatus | null;
  submissionFilePath?: string | null;
  submissionLink?: string | null;
}

export interface WorkflowDecision {
  ok: boolean;
  reason?: string;
}

export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ["in_progress"],
  in_progress: ["todo", "submitted"],
  submitted: ["lead_approved", "approved", "changes_requested"],
  lead_approved: ["approved", "changes_requested"],
  approved: [],
  changes_requested: ["in_progress", "submitted"],
};

export function isValidTaskTransition(
  fromStatus: TaskStatus,
  toStatus: TaskStatus
): boolean {
  return (TASK_TRANSITIONS[fromStatus] ?? []).includes(toStatus);
}

export function isPortfolioLeadForTask(
  actor: MembershipContext | null | undefined,
  task: Pick<WorkflowTaskState, "clubId" | "portfolioId">
): boolean {
  return (
    isActiveMember(actor, task.clubId) &&
    actor!.role === "lead" &&
    Boolean(actor!.portfolioId) &&
    actor!.portfolioId === task.portfolioId
  );
}

export function isBlockedUntilApproved(
  task: Pick<WorkflowTaskState, "blockedBy" | "blockerStatus">
): boolean {
  if (!task.blockedBy) return false;
  return task.blockerStatus !== "approved";
}

export function isLeadOwnedTask(
  task: Pick<WorkflowTaskState, "assigneeId" | "assigneeRole">
): boolean {
  return Boolean(task.assigneeId) && task.assigneeRole === "lead";
}

export interface TransitionCheckParams {
  actor: MembershipContext | null | undefined;
  task: WorkflowTaskState;
  toStatus: TaskStatus;
  comment?: string | null;
  filePath?: string | null;
  link?: string | null;
}

export function canRequireChairApproval(params: {
  actor: MembershipContext | null | undefined;
  assigneeRole: Role | null | undefined;
  value: boolean;
}): WorkflowDecision {
  const { actor, assigneeRole, value } = params;
  if (!isActiveMember(actor)) {
    return { ok: false, reason: "You are not an active member of this club." };
  }
  if (actor!.role !== "chair") {
    return {
      ok: false,
      reason: "Only the chair can change whether chair approval is required.",
    };
  }
  if (value && assigneeRole === "chair") {
    return {
      ok: false,
      reason: "A task assigned to the chair cannot require chair approval.",
    };
  }
  return { ok: true };
}

export function wouldCreateDependencyCycle(
  tasks: Array<{ id: string; blockedBy: string | null }>,
  taskId: string,
  blockedBy: string | null
): boolean {
  if (!blockedBy) return false;
  if (taskId === blockedBy) return true;

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visited = new Set<string>();
  let current: string | null = blockedBy;

  while (current) {
    if (current === taskId) return true;
    if (visited.has(current)) return false;
    visited.add(current);
    current = byId.get(current)?.blockedBy ?? null;
  }

  return false;
}

export function checkWorkflowTransition(
  params: TransitionCheckParams
): WorkflowDecision {
  const { actor, task, toStatus } = params;
  const comment = (params.comment ?? "").trim();
  const filePath = (params.filePath ?? "").trim();
  const link = (params.link ?? "").trim();

  if (!isActiveMember(actor, task.clubId)) {
    return { ok: false, reason: "You are not an active member of this club." };
  }

  if (task.status === "approved") {
    return { ok: false, reason: "Approved tasks cannot change status." };
  }

  if (!isValidTaskTransition(task.status, toStatus)) {
    return {
      ok: false,
      reason: `A task cannot move from ${task.status} to ${toStatus}.`,
    };
  }

  if (
    (toStatus === "in_progress" || toStatus === "submitted") &&
    isBlockedUntilApproved(task)
  ) {
    return {
      ok: false,
      reason: "This task is blocked until its prerequisite task is approved.",
    };
  }

  if (toStatus === "submitted") {
    if (actor!.userId !== task.assigneeId) {
      return { ok: false, reason: "Only the task assignee can submit work." };
    }
    if (!filePath && !link) {
      return {
        ok: false,
        reason: "Submitting a task requires a file or link as proof.",
      };
    }
  }

  if (toStatus === "changes_requested" && !comment) {
    return {
      ok: false,
      reason: "Requesting changes requires a comment.",
    };
  }

  const isChair = actor!.role === "chair";
  const isTaskLead = isPortfolioLeadForTask(actor, task);
  const isAssignee = actor!.userId === task.assigneeId;

  if (task.status === "todo" && toStatus === "in_progress") {
    if (!isChair && !isTaskLead && !isAssignee) {
      return { ok: false, reason: "You cannot start this task." };
    }
  }

  if (task.status === "in_progress" && toStatus === "todo") {
    if (!isChair && !isTaskLead && !isAssignee) {
      return {
        ok: false,
        reason: "You cannot move this task back to todo.",
      };
    }
  }

  if (
    task.status === "changes_requested" &&
    (toStatus === "in_progress" || toStatus === "submitted") &&
    !isAssignee
  ) {
    return {
      ok: false,
      reason: "Only the task assignee can resume work after changes are requested.",
    };
  }

  if (toStatus === "lead_approved") {
    if (!task.needsChairApproval) {
      return {
        ok: false,
        reason: "This task does not require chair approval after lead review.",
      };
    }
    if (isAssignee) {
      return { ok: false, reason: "Nobody can approve their own work." };
    }
    if (!isTaskLead) {
      return {
        ok: false,
        reason: "Only the portfolio lead can approve this task.",
      };
    }
    if (isLeadOwnedTask(task)) {
      return {
        ok: false,
        reason: "A lead-owned task goes directly to the chair for approval.",
      };
    }
  }

  if (toStatus === "approved") {
    if (isAssignee) {
      return { ok: false, reason: "Nobody can approve their own work." };
    }

    if (task.status === "lead_approved") {
      if (!isChair) {
        return {
          ok: false,
          reason: "Only the chair can give final approval after lead approval.",
        };
      }
    } else {
      // Approving directly from submitted.
      if (task.needsChairApproval && !isLeadOwnedTask(task)) {
        return {
          ok: false,
          reason: "This task requires lead approval before chair approval.",
        };
      }
      if (isLeadOwnedTask(task)) {
        if (!isChair) {
          return {
            ok: false,
            reason: "A lead-owned task must be approved by the chair.",
          };
        }
      } else if (!isTaskLead) {
        return {
          ok: false,
          reason: "Only the portfolio lead can approve this task.",
        };
      }
    }
  }

  if (toStatus === "changes_requested") {
    if (isAssignee) {
      return { ok: false, reason: "Nobody can review their own work." };
    }
    if (task.status === "lead_approved") {
      if (!isChair) {
        return {
          ok: false,
          reason: "Only the chair can review a lead-approved task.",
        };
      }
    } else if (!isChair && !isTaskLead) {
      return {
        ok: false,
        reason: "Only the portfolio lead or chair can request changes.",
      };
    }
  }

  return { ok: true };
}
