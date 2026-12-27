import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import {
  checkTaskPatchPermission,
  isChair,
  type MembershipContext,
  type Role,
  type TaskEditPatch,
  type TaskStatus,
} from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

const VALID_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "submitted",
  "lead_approved",
  "approved",
  "changes_requested",
];

function hasKey(obj: Record<string, unknown>, ...keys: string[]): boolean {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(obj, key));
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!membership || !membership.active) {
      return NextResponse.json({ error: "Active club membership required." }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const supabase = await createServerSupabaseClient();

    const { data: existing } = await supabase
      .from("tasks")
      .select(
        "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by"
      )
      .eq("id", id)
      .eq("club_id", membership.clubId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    const patch: TaskEditPatch = {};
    const dbUpdate: Record<string, unknown> = {};

    if (hasKey(payload, "title")) {
      const title = typeof payload.title === "string" ? payload.title.trim() : "";
      if (title.length < 2 || title.length > 140) {
        return NextResponse.json(
          { error: "Task title must be between 2 and 140 characters." },
          { status: 400 }
        );
      }
      patch.title = title;
      dbUpdate.title = title;
    }

    if (hasKey(payload, "description")) {
      const description =
        typeof payload.description === "string" ? payload.description.trim() : "";
      if (description.length > 2000) {
        return NextResponse.json(
          { error: "Description must be 2000 characters or fewer." },
          { status: 400 }
        );
      }
      patch.description = description;
      dbUpdate.description = description;
    }

    if (hasKey(payload, "eventId", "event_id")) {
      const eventId = String(payload.eventId ?? payload.event_id ?? "").trim();
      if (!eventId) {
        return NextResponse.json({ error: "Event is required." }, { status: 400 });
      }
      patch.eventId = eventId;
      dbUpdate.event_id = eventId;
    }

    if (hasKey(payload, "portfolioId", "portfolio_id")) {
      const portfolioId = String(payload.portfolioId ?? payload.portfolio_id ?? "").trim();
      if (!portfolioId) {
        return NextResponse.json({ error: "Portfolio is required." }, { status: 400 });
      }
      patch.portfolioId = portfolioId;
      dbUpdate.portfolio_id = portfolioId;
    }

    if (hasKey(payload, "assigneeId", "assignee_id")) {
      const rawAssignee = payload.assigneeId ?? payload.assignee_id;
      const assigneeId =
        typeof rawAssignee === "string" && rawAssignee.trim()
          ? rawAssignee.trim()
          : null;
      patch.assigneeId = assigneeId;
      dbUpdate.assignee_id = assigneeId;
    }

    if (hasKey(payload, "due")) {
      const rawDue =
        typeof payload.due === "string" && payload.due.trim() ? payload.due.trim() : null;
      if (rawDue && !/^\d{4}-\d{2}-\d{2}$/.test(rawDue)) {
        return NextResponse.json({ error: "Invalid due date format." }, { status: 400 });
      }
      patch.due = rawDue;
      dbUpdate.due = rawDue;
    }

    if (hasKey(payload, "status")) {
      const status = typeof payload.status === "string" ? payload.status : "";
      if (!(VALID_STATUSES as readonly string[]).includes(status)) {
        return NextResponse.json({ error: "Invalid task status." }, { status: 400 });
      }
      patch.status = status as TaskStatus;
      dbUpdate.status = status;
    }

    if (hasKey(payload, "needsChairApproval", "needs_chair_approval")) {
      const flag = Boolean(payload.needsChairApproval ?? payload.needs_chair_approval);
      patch.needsChairApproval = flag;
      dbUpdate.needs_chair_approval = flag;
    }

    if (hasKey(payload, "blockedBy", "blocked_by")) {
      const rawBlocked = payload.blockedBy ?? payload.blocked_by;
      const blockedBy =
        typeof rawBlocked === "string" && rawBlocked.trim() ? rawBlocked.trim() : null;
      if (blockedBy === id) {
        return NextResponse.json(
          { error: "A task cannot be blocked by itself." },
          { status: 400 }
        );
      }
      patch.blockedBy = blockedBy;
      dbUpdate.blocked_by = blockedBy;
    }

    let nextAssignee: MembershipContext | null = null;
    if (patch.assigneeId) {
      const { data: assigneeRow } = await supabase
        .from("memberships")
        .select("club_id, user_id, portfolio_id, role, position, active")
        .eq("club_id", membership.clubId)
        .eq("user_id", patch.assigneeId)
        .eq("active", true)
        .maybeSingle();

      if (assigneeRow) {
        nextAssignee = {
          clubId: assigneeRow.club_id,
          userId: assigneeRow.user_id,
          portfolioId: assigneeRow.portfolio_id,
          role: assigneeRow.role as Role,
          position: assigneeRow.position,
          active: assigneeRow.active,
        };
      }
    }

    const decision = checkTaskPatchPermission({
      actor: membership,
      task: {
        clubId: existing.club_id,
        portfolioId: existing.portfolio_id,
        assigneeId: existing.assignee_id,
        status: existing.status as TaskStatus,
      },
      patch,
      nextAssignee,
    });

    if (!decision.ok) {
      return NextResponse.json({ error: decision.reason }, { status: 403 });
    }

    if (Object.keys(dbUpdate).length === 0) {
      return NextResponse.json({ error: "No changes provided." }, { status: 400 });
    }

    const { data: updated, error: updateError } = await supabase
      .from("tasks")
      .update(dbUpdate)
      .eq("id", id)
      .eq("club_id", membership.clubId)
      .select(
        "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, created_by, created_at, updated_at"
      )
      .single();

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 400 });
    }

    // Record status transition in task_updates when status actually changed.
    let statusUpdate = null;
    if (patch.status && patch.status !== existing.status) {
      const comment =
        typeof payload.comment === "string" && payload.comment.trim()
          ? payload.comment.trim()
          : `Moved task from ${existing.status.replace("_", " ")} to ${patch.status.replace("_", " ")}.`;

      const { data: logRow } = await supabase
        .from("task_updates")
        .insert({
          task_id: id,
          club_id: membership.clubId,
          author_id: user.id,
          comment,
          from_status: existing.status,
          to_status: patch.status,
        })
        .select("id, task_id, club_id, author_id, comment, file_path, from_status, to_status, created_at")
        .single();

      statusUpdate = logRow;
    }

    return NextResponse.json({ task: updated, update: statusUpdate });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to update task.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!isChair(membership)) {
      return NextResponse.json({ error: "Only the chair can delete tasks." }, { status: 403 });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("tasks")
      .delete()
      .eq("id", id)
      .eq("club_id", membership!.clubId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to delete task.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
