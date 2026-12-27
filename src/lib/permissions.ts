export type Role = "chair" | "lead" | "treasurer" | "coordinator";
export type InviteRole = Exclude<Role, "chair">;

export interface MembershipContext {
  clubId: string;
  userId: string;
  portfolioId: string | null;
  role: Role;
  position: string;
  active: boolean;
}

export interface InviteRecord {
  id: string;
  clubId: string;
  email: string;
  portfolioId: string | null;
  role: InviteRole;
  position: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface InviteAcceptDecision {
  ok: boolean;
  reason?: string;
}

export const VALID_INVITE_ROLES: readonly InviteRole[] = [
  "lead",
  "treasurer",
  "coordinator",
];

export const VALID_FORMER_CHAIR_ROLES: readonly ("coordinator" | "treasurer")[] = [
  "coordinator",
  "treasurer",
];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isActiveMember(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  if (!membership || !membership.active) return false;
  if (clubId && membership.clubId !== clubId) return false;
  return true;
}

export function isChair(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isActiveMember(membership, clubId) && membership!.role === "chair";
}

export function canCreateClub(
  membership: MembershipContext | null | undefined
): boolean {
  return !isActiveMember(membership);
}

export function canManagePortfolios(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isChair(membership, clubId);
}

export function canManageInvites(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isChair(membership, clubId);
}

export function canReplaceLead(
  membership: MembershipContext | null | undefined,
  target: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  if (!isChair(membership, clubId)) return false;
  if (!isActiveMember(target, membership!.clubId)) return false;
  if (target!.role === "chair") return false;
  return true;
}

export function canTransferChair(
  membership: MembershipContext | null | undefined,
  target: MembershipContext | null | undefined,
  formerChairRole: string = "coordinator",
  clubId?: string
): boolean {
  if (!isChair(membership, clubId)) return false;
  if (!isActiveMember(target, membership!.clubId)) return false;
  if (target!.userId === membership!.userId) return false;
  return (VALID_FORMER_CHAIR_ROLES as readonly string[]).includes(formerChairRole);
}

export function canChangeRole(
  actor: MembershipContext | null | undefined,
  targetUserId: string,
  nextRole: Role,
  clubId?: string
): boolean {
  if (!isChair(actor, clubId)) return false;
  // Users must never change their own role directly (chair handoff uses transfer_chair).
  if (actor!.userId === targetUserId) return false;
  // Chair role cannot be assigned through a generic role update.
  if (nextRole === "chair") return false;
  return true;
}

export function canViewPayments(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  if (!isActiveMember(membership, clubId)) return false;
  return membership!.role === "chair" || membership!.role === "treasurer";
}

export function canAccessAdmin(
  membership: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isChair(membership, clubId);
}

export function isInviteRole(value: string): value is InviteRole {
  return (VALID_INVITE_ROLES as readonly string[]).includes(value);
}

export function checkInviteAcceptance(params: {
  invite: InviteRecord;
  userId: string;
  userEmail: string;
  existingMembership: MembershipContext | null;
  now?: Date;
}): InviteAcceptDecision {
  const { invite, userId, userEmail, existingMembership } = params;
  const now = params.now ?? new Date();

  if (!userId || !normalizeEmail(userEmail)) {
    return { ok: false, reason: "You must be logged in to accept an invite." };
  }

  if (!isInviteRole(invite.role)) {
    return { ok: false, reason: "This invite has an invalid role." };
  }

  if (invite.usedAt) {
    return { ok: false, reason: "This invite link has already been used." };
  }

  const expiresMs = Date.parse(invite.expiresAt);
  if (Number.isNaN(expiresMs) || expiresMs <= now.getTime()) {
    return { ok: false, reason: "This invite link has expired." };
  }

  if (normalizeEmail(invite.email) !== normalizeEmail(userEmail)) {
    return {
      ok: false,
      reason: "Please log in with the email address this invite was sent to.",
    };
  }

  if (isActiveMember(existingMembership)) {
    if (existingMembership!.clubId !== invite.clubId) {
      return {
        ok: false,
        reason: "Your account already belongs to another club.",
      };
    }
    if (existingMembership!.role === "chair") {
      return {
        ok: false,
        reason: "The chair cannot change their own role using an invite.",
      };
    }
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Phase 3b: Events & Tasks permissions
// ---------------------------------------------------------------------------

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "submitted"
  | "lead_approved"
  | "approved"
  | "changes_requested";

export interface TaskPermissionTarget {
  clubId: string;
  portfolioId: string;
  assigneeId: string | null;
  status: TaskStatus;
  assigneeRole?: Role | null;
  needsChairApproval?: boolean;
}

export interface TaskEditPatch {
  title?: string;
  description?: string;
  eventId?: string;
  portfolioId?: string;
  assigneeId?: string | null;
  due?: string | null;
  status?: TaskStatus;
  needsChairApproval?: boolean;
  blockedBy?: string | null;
}

export function canCreateEvent(
  actor: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isChair(actor, clubId);
}

export function canViewTasks(
  actor: MembershipContext | null | undefined,
  clubId?: string
): boolean {
  return isActiveMember(actor, clubId);
}

export function canCreateTaskInPortfolio(
  actor: MembershipContext | null | undefined,
  portfolioId: string,
  clubId?: string
): boolean {
  if (!isActiveMember(actor, clubId)) return false;
  if (actor!.role === "chair") return true;
  if (actor!.role === "lead") {
    return Boolean(actor!.portfolioId && actor!.portfolioId === portfolioId);
  }
  return false;
}

export function canAssignTaskToMember(
  actor: MembershipContext | null | undefined,
  portfolioId: string,
  assignee: MembershipContext | null | undefined
): boolean {
  if (!canCreateTaskInPortfolio(actor, portfolioId)) return false;
  if (!assignee) return true; // Unassigned is permitted
  if (!isActiveMember(assignee, actor!.clubId)) return false;

  if (actor!.role === "chair") {
    return true;
  }

  // Leads can only assign to active members of their own portfolio.
  return assignee.portfolioId === portfolioId;
}

export function canEditTaskFields(
  actor: MembershipContext | null | undefined,
  task: TaskPermissionTarget
): boolean {
  if (!isActiveMember(actor, task.clubId)) return false;
  if (task.status === "approved" && actor!.role !== "chair") return false;
  if (actor!.role === "chair") return true;
  if (actor!.role === "lead") {
    return Boolean(actor!.portfolioId && actor!.portfolioId === task.portfolioId);
  }
  return false;
}

export function canCommentOnTask(
  actor: MembershipContext | null | undefined,
  task: TaskPermissionTarget
): boolean {
  if (!isActiveMember(actor, task.clubId)) return false;
  if (actor!.role === "chair") return true;
  if (actor!.role === "lead" && actor!.portfolioId === task.portfolioId) return true;
  return task.assigneeId === actor!.userId;
}

export function isPhase3bStatus(status: string): status is "todo" | "in_progress" {
  return status === "todo" || status === "in_progress";
}

export function canUpdateTaskStatusPhase3b(
  actor: MembershipContext | null | undefined,
  task: TaskPermissionTarget,
  nextStatus: TaskStatus
): boolean {
  if (!isActiveMember(actor, task.clubId)) return false;
  if (!isPhase3bStatus(task.status) || !isPhase3bStatus(nextStatus)) return false;
  if (actor!.role === "chair") return true;
  if (actor!.role === "lead" && actor!.portfolioId === task.portfolioId) return true;
  return task.assigneeId === actor!.userId;
}

export function checkTaskPatchPermission(params: {
  actor: MembershipContext | null | undefined;
  task: TaskPermissionTarget;
  patch: TaskEditPatch;
  nextAssignee?: MembershipContext | null;
}): { ok: boolean; reason?: string } {
  const { actor, task, patch, nextAssignee } = params;

  if (!isActiveMember(actor, task.clubId)) {
    return { ok: false, reason: "You are not an active member of this club." };
  }

  if (task.status === "approved" && actor!.role !== "chair") {
    return {
      ok: false,
      reason: "Leads and coordinators cannot edit approved tasks.",
    };
  }

  if (
    patch.needsChairApproval !== undefined &&
    actor!.role !== "chair"
  ) {
    return {
      ok: false,
      reason: "Only the chair can change whether chair approval is required.",
    };
  }

  const targetAssigneeRole =
    patch.assigneeId !== undefined
      ? nextAssignee?.role ?? null
      : task.assigneeRole ?? null;
  if (patch.needsChairApproval === true && targetAssigneeRole === "chair") {
    return {
      ok: false,
      reason: "A task assigned to the chair cannot require chair approval.",
    };
  }
  if (
    patch.assigneeId !== undefined &&
    targetAssigneeRole === "chair" &&
    patch.needsChairApproval !== false &&
    task.needsChairApproval === true
  ) {
    return {
      ok: false,
      reason: "A task assigned to the chair cannot require chair approval.",
    };
  }

  const changedStatus = patch.status !== undefined && patch.status !== task.status;
  if (changedStatus && (!isPhase3bStatus(task.status) || !isPhase3bStatus(patch.status!))) {
    return {
      ok: false,
      reason: "Use the task status workflow endpoint to change status.",
    };
  }

  const nonStatusFieldChanged =
    patch.title !== undefined ||
    patch.description !== undefined ||
    patch.eventId !== undefined ||
    patch.portfolioId !== undefined ||
    patch.assigneeId !== undefined ||
    patch.due !== undefined ||
    patch.needsChairApproval !== undefined ||
    patch.blockedBy !== undefined;

  if (actor!.role === "chair") {
    if (patch.assigneeId !== undefined && patch.assigneeId !== null) {
      if (!isActiveMember(nextAssignee, task.clubId)) {
        return { ok: false, reason: "Assignee must be an active member of this club." };
      }
    }
    return { ok: true };
  }

  if (actor!.role === "lead") {
    if (!actor!.portfolioId || actor!.portfolioId !== task.portfolioId) {
      return { ok: false, reason: "Leads can only edit tasks in their own portfolio." };
    }
    if (patch.portfolioId !== undefined && patch.portfolioId !== actor!.portfolioId) {
      return { ok: false, reason: "Leads cannot move tasks to another portfolio." };
    }
    if (patch.assigneeId !== undefined && patch.assigneeId !== null) {
      if (
        !isActiveMember(nextAssignee, task.clubId) ||
        nextAssignee!.portfolioId !== task.portfolioId
      ) {
        return {
          ok: false,
          reason: "Leads can only assign tasks to active members of their portfolio.",
        };
      }
    }
    return { ok: true };
  }

  // Coordinators (and any non-chair/non-lead member): own task status only (todo <-> in_progress).
  if (task.assigneeId !== actor!.userId) {
    return { ok: false, reason: "You can only update tasks assigned to you." };
  }

  if (nonStatusFieldChanged) {
    return {
      ok: false,
      reason: "Coordinators can only change task status between todo and in_progress.",
    };
  }

  if (patch.status !== undefined && !isPhase3bStatus(patch.status)) {
    return {
      ok: false,
      reason: "Coordinators can only move tasks between todo and in_progress.",
    };
  }

  return { ok: true };
}

