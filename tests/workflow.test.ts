import { describe, expect, it } from "vitest";
import {
  canEditTaskFields,
  checkTaskPatchPermission,
  type MembershipContext,
  type TaskStatus,
} from "@/lib/permissions";
import {
  canRequireChairApproval,
  checkWorkflowTransition,
  isValidTaskTransition,
  wouldCreateDependencyCycle,
  type WorkflowTaskState,
} from "@/lib/workflow";

const CLUB_A = "club-a";
const PORTFOLIO_DESIGN = "p-design";
const PORTFOLIO_PUBLICITY = "p-publicity";

const chair: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-chair",
  portfolioId: null,
  role: "chair",
  position: "Club Chair",
  active: true,
};

const designLead: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-design-lead",
  portfolioId: PORTFOLIO_DESIGN,
  role: "lead",
  position: "Design Lead",
  active: true,
};

const publicityLead: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-publicity-lead",
  portfolioId: PORTFOLIO_PUBLICITY,
  role: "lead",
  position: "Publicity Lead",
  active: true,
};

const coordinator: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-coord",
  portfolioId: PORTFOLIO_DESIGN,
  role: "coordinator",
  position: "Design Coordinator",
  active: true,
};

const otherCoordinator: MembershipContext = {
  clubId: CLUB_A,
  userId: "u-publicity-coord",
  portfolioId: PORTFOLIO_PUBLICITY,
  role: "coordinator",
  position: "Publicity Coordinator",
  active: true,
};

function makeTask(overrides: Partial<WorkflowTaskState> = {}): WorkflowTaskState {
  return {
    clubId: CLUB_A,
    portfolioId: PORTFOLIO_DESIGN,
    assigneeId: coordinator.userId,
    assigneeRole: "coordinator",
    status: "in_progress",
    needsChairApproval: false,
    blockedBy: null,
    blockerStatus: null,
    submissionFilePath: null,
    submissionLink: null,
    ...overrides,
  };
}

describe("Phase 4a workflow transitions", () => {
  it("only allows the defined status graph", () => {
    expect(isValidTaskTransition("todo", "in_progress")).toBe(true);
    expect(isValidTaskTransition("in_progress", "submitted")).toBe(true);
    expect(isValidTaskTransition("submitted", "approved")).toBe(true);
    expect(isValidTaskTransition("submitted", "lead_approved")).toBe(true);
    expect(isValidTaskTransition("lead_approved", "approved")).toBe(true);
    expect(isValidTaskTransition("changes_requested", "in_progress")).toBe(true);
    expect(isValidTaskTransition("changes_requested", "submitted")).toBe(true);

    expect(isValidTaskTransition("todo", "submitted")).toBe(false);
    expect(isValidTaskTransition("todo", "approved")).toBe(false);
    expect(isValidTaskTransition("in_progress", "approved")).toBe(false);
    expect(isValidTaskTransition("approved", "in_progress")).toBe(false);
    expect(isValidTaskTransition("approved", "changes_requested")).toBe(false);
  });

  it("lets the assignee start, submit with file or link proof, resume and resubmit", () => {
    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: makeTask({ status: "todo" }),
        toStatus: "in_progress",
      })
    ).toEqual({ ok: true });

    const missingProof = checkWorkflowTransition({
      actor: coordinator,
      task: makeTask({ status: "in_progress" }),
      toStatus: "submitted",
    });
    expect(missingProof.ok).toBe(false);

    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: makeTask({ status: "in_progress" }),
        toStatus: "submitted",
        filePath: `${CLUB_A}/task/file.pdf`,
      })
    ).toEqual({ ok: true });

    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: makeTask({ status: "changes_requested" }),
        toStatus: "submitted",
        link: "https://example.com/poster",
      })
    ).toEqual({ ok: true });

    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: makeTask({ status: "changes_requested" }),
        toStatus: "in_progress",
      })
    ).toEqual({ ok: true });
  });

  it("allows only the assignee to submit", () => {
    for (const actor of [designLead, chair, otherCoordinator]) {
      const decision = checkWorkflowTransition({
        actor,
        task: makeTask({ status: "in_progress", assigneeId: coordinator.userId }),
        toStatus: "submitted",
        filePath: "proof.png",
      });
      expect(decision.ok).toBe(false);
    }
  });

  it("blocks starting or submitting until the prerequisite task is approved", () => {
    const blockedTodo = makeTask({
      status: "todo",
      blockedBy: "task-poster",
      blockerStatus: "in_progress",
    });
    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: blockedTodo,
        toStatus: "in_progress",
      }).ok
    ).toBe(false);

    const unlockedTodo = makeTask({
      status: "todo",
      blockedBy: "task-poster",
      blockerStatus: "approved",
    });
    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: unlockedTodo,
        toStatus: "in_progress",
      })
    ).toEqual({ ok: true });

    const blockedSubmit = makeTask({
      status: "in_progress",
      blockedBy: "task-poster",
      blockerStatus: "changes_requested",
    });
    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: blockedSubmit,
        toStatus: "submitted",
        link: "https://example.com",
      }).ok
    ).toBe(false);
  });

  it("lets the portfolio lead approve or request changes with a required comment", () => {
    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: makeTask({ status: "submitted" }),
        toStatus: "approved",
        comment: "Looks good",
      })
    ).toEqual({ ok: true });

    expect(
      checkWorkflowTransition({
        actor: publicityLead,
        task: makeTask({ status: "submitted" }),
        toStatus: "approved",
      }).ok
    ).toBe(false);

    expect(
      checkWorkflowTransition({
        actor: coordinator,
        task: makeTask({ status: "submitted" }),
        toStatus: "approved",
      }).ok
    ).toBe(false);

    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: makeTask({ status: "submitted" }),
        toStatus: "changes_requested",
      }).ok
    ).toBe(false);

    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: makeTask({ status: "submitted" }),
        toStatus: "changes_requested",
        comment: "Please fix the footer.",
      })
    ).toEqual({ ok: true });
  });

  it("enforces optional lead then chair approval and blocks self-approval", () => {
    const needsChair = makeTask({
      status: "submitted",
      needsChairApproval: true,
    });

    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: needsChair,
        toStatus: "approved",
      }).ok
    ).toBe(false);

    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: needsChair,
        toStatus: "lead_approved",
      })
    ).toEqual({ ok: true });

    expect(
      checkWorkflowTransition({
        actor: chair,
        task: { ...needsChair, status: "lead_approved" },
        toStatus: "approved",
      })
    ).toEqual({ ok: true });

    // Lead's own task goes directly to the chair.
    const leadOwned = makeTask({
      status: "submitted",
      assigneeId: designLead.userId,
      assigneeRole: "lead",
      needsChairApproval: true,
    });
    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: leadOwned,
        toStatus: "lead_approved",
      }).ok
    ).toBe(false);
    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: leadOwned,
        toStatus: "approved",
      }).ok
    ).toBe(false);
    expect(
      checkWorkflowTransition({
        actor: chair,
        task: leadOwned,
        toStatus: "approved",
      })
    ).toEqual({ ok: true });

    // Nobody approves their own work.
    const chairOwned = makeTask({
      status: "submitted",
      assigneeId: chair.userId,
      assigneeRole: "chair",
      needsChairApproval: false,
    });
    expect(
      checkWorkflowTransition({
        actor: chair,
        task: chairOwned,
        toStatus: "approved",
      }).ok
    ).toBe(false);
    expect(
      checkWorkflowTransition({
        actor: designLead,
        task: chairOwned,
        toStatus: "approved",
      })
    ).toEqual({ ok: true });
  });

  it("lets only the chair change needs_chair_approval and forbids it for chair-assigned tasks", () => {
    expect(
      canRequireChairApproval({
        actor: chair,
        assigneeRole: "coordinator",
        value: true,
      })
    ).toEqual({ ok: true });
    expect(
      canRequireChairApproval({
        actor: designLead,
        assigneeRole: "coordinator",
        value: true,
      }).ok
    ).toBe(false);
    expect(
      canRequireChairApproval({
        actor: chair,
        assigneeRole: "chair",
        value: true,
      }).ok
    ).toBe(false);
  });

  it("stops leads and coordinators from editing approved tasks", () => {
    const approvedTask = {
      clubId: CLUB_A,
      portfolioId: PORTFOLIO_DESIGN,
      assigneeId: coordinator.userId,
      status: "approved" as TaskStatus,
    };
    expect(canEditTaskFields(designLead, approvedTask)).toBe(false);
    expect(canEditTaskFields(coordinator, approvedTask)).toBe(false);
    expect(canEditTaskFields(chair, approvedTask)).toBe(true);

    expect(
      checkTaskPatchPermission({
        actor: designLead,
        task: approvedTask,
        patch: { title: "Edited after approval" },
      }).ok
    ).toBe(false);
    expect(
      checkTaskPatchPermission({
        actor: coordinator,
        task: approvedTask,
        patch: { status: "in_progress" },
      }).ok
    ).toBe(false);
  });

  it("detects circular task dependencies", () => {
    const tasks = [
      { id: "a", blockedBy: "b" },
      { id: "b", blockedBy: "c" },
      { id: "c", blockedBy: null },
      { id: "d", blockedBy: null },
    ];
    expect(wouldCreateDependencyCycle(tasks, "c", "a")).toBe(true);
    expect(wouldCreateDependencyCycle(tasks, "a", "a")).toBe(true);
    expect(wouldCreateDependencyCycle(tasks, "c", "d")).toBe(false);
    expect(wouldCreateDependencyCycle(tasks, "d", "a")).toBe(false);
  });
});
