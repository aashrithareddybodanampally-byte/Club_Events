import { describe, expect, it } from "vitest";
import {
  canAccessAdmin,
  canAssignTaskToMember,
  canChangeRole,
  canCommentOnTask,
  canCreateClub,
  canCreateEvent,
  canCreateTaskInPortfolio,
  canEditTaskFields,
  canManageInvites,
  canManagePortfolios,
  canReplaceLead,
  canTransferChair,
  canUpdateTaskStatusPhase3b,
  canViewPayments,
  canViewTasks,
  checkInviteAcceptance,
  checkTaskPatchPermission,
  isInviteRole,
  type InviteRecord,
  type MembershipContext,
  type TaskPermissionTarget,
} from "@/lib/permissions";

const CLUB_A = "club-a";
const CLUB_B = "club-b";

const chair: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-chair",
  portfolioId: null,
  role: "chair",
  position: "Club Chair",
  active: true,
};

const lead: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-lead",
  portfolioId: "p-design",
  role: "lead",
  position: "Design Lead",
  active: true,
};

const treasurer: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-treasurer",
  portfolioId: "p-finance",
  role: "treasurer",
  position: "Treasurer",
  active: true,
};

const coordinator: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-coord",
  portfolioId: "p-design",
  role: "coordinator",
  position: "Design Coordinator",
  active: true,
};

const inactiveChair: MembershipContext = {
  ...chair,
  active: false,
};

const otherClubChair: MembershipContext = {
  ...chair,
  clubId: CLUB_B,
  userId: "u-other-chair",
};

const baseInvite: InviteRecord = {
  id: "inv-1",
  clubId: CLUB_A,
  email: "newlead@college.edu",
  portfolioId: "p-design",
  role: "lead",
  position: "Design Lead",
  expiresAt: "2027-01-10T00:00:00.000Z",
  usedAt: null,
};

describe("club setup & admin permissions", () => {
  it("allows only users without an active club to create one", () => {
    expect(canCreateClub(null)).toBe(true);
    expect(canCreateClub(inactiveChair)).toBe(true);
    expect(canCreateClub(chair)).toBe(false);
    expect(canCreateClub(coordinator)).toBe(false);
  });

  it("restricts admin, portfolios, and invites to the active chair of the club", () => {
    expect(canAccessAdmin(chair, CLUB_A)).toBe(true);
    expect(canManagePortfolios(chair, CLUB_A)).toBe(true);
    expect(canManageInvites(chair, CLUB_A)).toBe(true);

    for (const member of [lead, treasurer, coordinator, inactiveChair, otherClubChair, null]) {
      expect(canAccessAdmin(member, CLUB_A)).toBe(false);
      expect(canManagePortfolios(member, CLUB_A)).toBe(false);
      expect(canManageInvites(member, CLUB_A)).toBe(false);
    }
  });

  it("prevents users from changing their own role or granting chair directly", () => {
    expect(canChangeRole(chair, chair.userId, "coordinator", CLUB_A)).toBe(false);
    expect(canChangeRole(lead, lead.userId, "chair", CLUB_A)).toBe(false);
    expect(canChangeRole(coordinator, coordinator.userId, "lead", CLUB_A)).toBe(false);
    expect(canChangeRole(chair, coordinator.userId, "chair", CLUB_A)).toBe(false);
    expect(canChangeRole(chair, coordinator.userId, "lead", CLUB_A)).toBe(true);
    expect(canChangeRole(lead, coordinator.userId, "lead", CLUB_A)).toBe(false);
  });

  it("allows only chair to replace a non-chair active member as lead", () => {
    expect(canReplaceLead(chair, coordinator, CLUB_A)).toBe(true);
    expect(canReplaceLead(chair, lead, CLUB_A)).toBe(true);
    expect(canReplaceLead(chair, chair, CLUB_A)).toBe(false);
    expect(canReplaceLead(chair, { ...coordinator, clubId: CLUB_B }, CLUB_A)).toBe(false);
    expect(canReplaceLead(chair, { ...coordinator, active: false }, CLUB_A)).toBe(false);
    expect(canReplaceLead(lead, coordinator, CLUB_A)).toBe(false);
  });

  it("allows chair transfer only to another active member in the same club", () => {
    expect(canTransferChair(chair, lead, "coordinator", CLUB_A)).toBe(true);
    expect(canTransferChair(chair, coordinator, "treasurer", CLUB_A)).toBe(true);
    expect(canTransferChair(chair, chair, "coordinator", CLUB_A)).toBe(false);
    expect(canTransferChair(chair, lead, "chair", CLUB_A)).toBe(false);
    expect(canTransferChair(chair, { ...lead, clubId: CLUB_B }, "coordinator", CLUB_A)).toBe(false);
    expect(canTransferChair(chair, { ...lead, active: false }, "coordinator", CLUB_A)).toBe(false);
    expect(canTransferChair(lead, coordinator, "coordinator", CLUB_A)).toBe(false);
  });

  it("restricts payment visibility to chair and treasurer", () => {
    expect(canViewPayments(chair, CLUB_A)).toBe(true);
    expect(canViewPayments(treasurer, CLUB_A)).toBe(true);
    expect(canViewPayments(lead, CLUB_A)).toBe(false);
    expect(canViewPayments(coordinator, CLUB_A)).toBe(false);
    expect(canViewPayments(otherClubChair, CLUB_A)).toBe(false);
  });

  it("disallows chair as an invite role", () => {
    expect(isInviteRole("lead")).toBe(true);
    expect(isInviteRole("treasurer")).toBe(true);
    expect(isInviteRole("coordinator")).toBe(true);
    expect(isInviteRole("chair")).toBe(false);
  });
});

describe("invite acceptance rules", () => {
  const now = new Date("2027-01-01T12:00:00.000Z");

  it("accepts a valid invite when logged in with the matching email (case-insensitive)", () => {
    const res = checkInviteAcceptance({
      invite: baseInvite,
      userId: "u-new",
      userEmail: "NewLead@College.EDU ",
      existingMembership: null,
      now,
    });
    expect(res).toEqual({ ok: true });
  });

  it("rejects mismatched email", () => {
    const res = checkInviteAcceptance({
      invite: baseInvite,
      userId: "u-other",
      userEmail: "someoneelse@college.edu",
      existingMembership: null,
      now,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects already used invite", () => {
    const res = checkInviteAcceptance({
      invite: { ...baseInvite, usedAt: "2026-12-30T10:00:00.000Z" },
      userId: "u-new",
      userEmail: baseInvite.email,
      existingMembership: null,
      now,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects expired invite", () => {
    const res = checkInviteAcceptance({
      invite: { ...baseInvite, expiresAt: "2026-12-31T00:00:00.000Z" },
      userId: "u-new",
      userEmail: baseInvite.email,
      existingMembership: null,
      now,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects when user already belongs to another club", () => {
    const res = checkInviteAcceptance({
      invite: baseInvite,
      userId: otherClubChair.userId,
      userEmail: baseInvite.email,
      existingMembership: otherClubChair,
      now,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects when the current chair tries to accept an invite to change their own role", () => {
    const res = checkInviteAcceptance({
      invite: baseInvite,
      userId: chair.userId,
      userEmail: baseInvite.email,
      existingMembership: chair,
      now,
    });
    expect(res.ok).toBe(false);
  });

  it("allows an existing non-chair member in the same club to accept a new role invite", () => {
    const res = checkInviteAcceptance({
      invite: baseInvite,
      userId: coordinator.userId,
      userEmail: baseInvite.email,
      existingMembership: coordinator,
      now,
    });
    expect(res).toEqual({ ok: true });
  });
});

describe("Phase 3b task and event permissions", () => {
  const publicityLead: MembershipContext = {
    clubId: CLUB_A,
    userId: "u-pub-lead",
    portfolioId: "p-publicity",
    role: "lead",
    position: "Publicity Lead",
    active: true,
  };

  const otherDesignCoord: MembershipContext = {
    clubId: CLUB_A,
    userId: "u-coord-2",
    portfolioId: "p-design",
    role: "coordinator",
    position: "Video Editor",
    active: true,
  };

  const publicityCoord: MembershipContext = {
    clubId: CLUB_A,
    userId: "u-pub-coord",
    portfolioId: "p-publicity",
    role: "coordinator",
    position: "Social Media Coordinator",
    active: true,
  };

  const otherClubCoord: MembershipContext = {
    clubId: CLUB_B,
    userId: "u-other-coord",
    portfolioId: "p-design",
    role: "coordinator",
    position: "Other Club Coordinator",
    active: true,
  };

  const designTask: TaskPermissionTarget = {
    clubId: CLUB_A,
    portfolioId: "p-design",
    assigneeId: coordinator.userId,
    status: "todo",
  };

  const publicityTask: TaskPermissionTarget = {
    clubId: CLUB_A,
    portfolioId: "p-publicity",
    assigneeId: publicityCoord.userId,
    status: "in_progress",
  };

  it("allows only the active chair to create events", () => {
    expect(canCreateEvent(chair, CLUB_A)).toBe(true);
    for (const m of [lead, treasurer, coordinator, inactiveChair, otherClubChair, null]) {
      expect(canCreateEvent(m, CLUB_A)).toBe(false);
    }
  });

  it("allows all active club members to view club tasks, and blocks outsiders", () => {
    for (const m of [chair, lead, treasurer, coordinator]) {
      expect(canViewTasks(m, CLUB_A)).toBe(true);
    }
    for (const m of [inactiveChair, otherClubChair, otherClubCoord, null]) {
      expect(canViewTasks(m, CLUB_A)).toBe(false);
    }
  });

  it("restricts task creation and field edits to chair (any portfolio) and leads (own portfolio)", () => {
    expect(canCreateTaskInPortfolio(chair, "p-design", CLUB_A)).toBe(true);
    expect(canCreateTaskInPortfolio(chair, "p-publicity", CLUB_A)).toBe(true);
    expect(canCreateTaskInPortfolio(lead, "p-design", CLUB_A)).toBe(true);
    expect(canCreateTaskInPortfolio(lead, "p-publicity", CLUB_A)).toBe(false);
    expect(canCreateTaskInPortfolio(coordinator, "p-design", CLUB_A)).toBe(false);
    expect(canCreateTaskInPortfolio(treasurer, "p-finance", CLUB_A)).toBe(false);

    expect(canEditTaskFields(chair, publicityTask)).toBe(true);
    expect(canEditTaskFields(lead, designTask)).toBe(true);
    expect(canEditTaskFields(lead, publicityTask)).toBe(false);
    expect(canEditTaskFields(coordinator, designTask)).toBe(false);
  });

  it("restricts lead task assignments to active members of their own portfolio", () => {
    expect(canAssignTaskToMember(lead, "p-design", coordinator)).toBe(true);
    expect(canAssignTaskToMember(lead, "p-design", otherDesignCoord)).toBe(true);
    expect(canAssignTaskToMember(lead, "p-design", publicityCoord)).toBe(false);
    expect(canAssignTaskToMember(lead, "p-design", { ...coordinator, active: false })).toBe(false);
    expect(canAssignTaskToMember(lead, "p-design", otherClubCoord)).toBe(false);
    expect(canAssignTaskToMember(lead, "p-publicity", publicityCoord)).toBe(false);

    // Chair can assign across the club, never across clubs or to inactive members.
    expect(canAssignTaskToMember(chair, "p-design", publicityCoord)).toBe(true);
    expect(canAssignTaskToMember(chair, "p-design", otherClubCoord)).toBe(false);
    expect(canAssignTaskToMember(chair, "p-design", { ...coordinator, active: false })).toBe(false);
  });

  it("allows coordinators to toggle only their own task between todo and in_progress", () => {
    expect(canUpdateTaskStatusPhase3b(coordinator, designTask, "in_progress")).toBe(true);
    expect(
      canUpdateTaskStatusPhase3b(coordinator, { ...designTask, status: "in_progress" }, "todo")
    ).toBe(true);
    // Cannot move another coordinator's task
    expect(canUpdateTaskStatusPhase3b(otherDesignCoord, designTask, "in_progress")).toBe(false);
    // Cannot jump to Phase 4a statuses
    expect(canUpdateTaskStatusPhase3b(coordinator, designTask, "submitted")).toBe(false);
    expect(canUpdateTaskStatusPhase3b(lead, designTask, "approved")).toBe(false);
    expect(canUpdateTaskStatusPhase3b(chair, designTask, "lead_approved")).toBe(false);
  });

  it("rejects coordinator attempts to change any non-status field", () => {
    const allowed = checkTaskPatchPermission({
      actor: coordinator,
      task: designTask,
      patch: { status: "in_progress" },
    });
    expect(allowed).toEqual({ ok: true });

    const forbiddenPatches = [
      { title: "Hacked title" },
      { description: "Edited description" },
      { due: "2027-02-01" },
      { assigneeId: otherDesignCoord.userId },
      { portfolioId: "p-publicity" },
      { needsChairApproval: true },
      { blockedBy: "task-other" },
      { status: "in_progress" as const, title: "Sneaky edit" },
    ];

    for (const patch of forbiddenPatches) {
      expect(
        checkTaskPatchPermission({ actor: coordinator, task: designTask, patch }).ok
      ).toBe(false);
    }
  });

  it("prevents leads from moving tasks out of their portfolio or assigning outsiders", () => {
    expect(
      checkTaskPatchPermission({
        actor: lead,
        task: designTask,
        patch: { portfolioId: "p-publicity" },
      }).ok
    ).toBe(false);

    expect(
      checkTaskPatchPermission({
        actor: lead,
        task: designTask,
        patch: { assigneeId: publicityCoord.userId },
        nextAssignee: publicityCoord,
      }).ok
    ).toBe(false);

    expect(
      checkTaskPatchPermission({
        actor: publicityLead,
        task: designTask,
        patch: { title: "Cross-portfolio edit" },
      }).ok
    ).toBe(false);

    expect(
      checkTaskPatchPermission({
        actor: lead,
        task: designTask,
        patch: { title: "Updated poster", assigneeId: otherDesignCoord.userId },
        nextAssignee: otherDesignCoord,
      }).ok
    ).toBe(true);
  });

  it("scopes comments to chair, portfolio lead, or assigned coordinator in the same club", () => {
    expect(canCommentOnTask(chair, designTask)).toBe(true);
    expect(canCommentOnTask(lead, designTask)).toBe(true);
    expect(canCommentOnTask(coordinator, designTask)).toBe(true);
    expect(canCommentOnTask(otherDesignCoord, designTask)).toBe(false);
    expect(canCommentOnTask(publicityLead, designTask)).toBe(false);
    expect(canCommentOnTask(otherClubChair, designTask)).toBe(false);
  });
});
