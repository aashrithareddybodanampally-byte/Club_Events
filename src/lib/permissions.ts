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
