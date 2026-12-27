import { describe, expect, it } from "vitest";
import {
  canAccessAdmin,
  canChangeRole,
  canCreateClub,
  canManageInvites,
  canManagePortfolios,
  canReplaceLead,
  canTransferChair,
  canViewPayments,
  checkInviteAcceptance,
  isInviteRole,
  type InviteRecord,
  type MembershipContext,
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
