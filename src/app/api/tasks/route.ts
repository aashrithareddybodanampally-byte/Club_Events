import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import {
  canAssignTaskToMember,
  canCreateTaskInPortfolio,
  canViewTasks,
  type MembershipContext,
  type Role,
} from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function GET() {
  try {
    const { user, membership } = await getSessionClubContext();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!canViewTasks(membership)) {
      return NextResponse.json({ error: "Join a club to view tasks." }, { status: 403 });
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("tasks")
      .select(
        "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, submission_file_path, submission_link, created_by, created_at, updated_at"
      )
      .eq("club_id", membership!.clubId)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ tasks: data ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to load tasks.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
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
    const title = typeof payload.title === "string" ? payload.title.trim() : "";
    const description =
      typeof payload.description === "string" ? payload.description.trim() : "";
    const eventId =
      typeof (payload.eventId ?? payload.event_id) === "string"
        ? String(payload.eventId ?? payload.event_id).trim()
        : "";
    const portfolioId =
      typeof (payload.portfolioId ?? payload.portfolio_id) === "string"
        ? String(payload.portfolioId ?? payload.portfolio_id).trim()
        : "";
    const rawAssignee = payload.assigneeId ?? payload.assignee_id;
    const assigneeId =
      typeof rawAssignee === "string" && rawAssignee.trim()
        ? rawAssignee.trim()
        : null;
    const rawDue = typeof payload.due === "string" && payload.due.trim() ? payload.due.trim() : null;
    const needsChairApproval = Boolean(
      payload.needsChairApproval ?? payload.needs_chair_approval ?? false
    );
    const rawBlockedBy = payload.blockedBy ?? payload.blocked_by;
    const blockedBy =
      typeof rawBlockedBy === "string" && rawBlockedBy.trim()
        ? rawBlockedBy.trim()
        : null;

    if (title.length < 2 || title.length > 140) {
      return NextResponse.json(
        { error: "Task title must be between 2 and 140 characters." },
        { status: 400 }
      );
    }
    if (description.length > 2000) {
      return NextResponse.json(
        { error: "Task description must be 2000 characters or fewer." },
        { status: 400 }
      );
    }
    if (!eventId || !portfolioId) {
      return NextResponse.json(
        { error: "Event and portfolio are required." },
        { status: 400 }
      );
    }
    if (rawDue && !/^\d{4}-\d{2}-\d{2}$/.test(rawDue)) {
      return NextResponse.json({ error: "Invalid due date format." }, { status: 400 });
    }

    if (!canCreateTaskInPortfolio(membership, portfolioId, membership.clubId)) {
      return NextResponse.json(
        {
          error:
            membership.role === "lead"
              ? "Leads can only create tasks in their own portfolio."
              : "Only the chair or a portfolio lead can create tasks.",
        },
        { status: 403 }
      );
    }

    if (needsChairApproval && membership.role !== "chair") {
      return NextResponse.json(
        { error: "Only the chair can require chair approval." },
        { status: 403 }
      );
    }

    const supabase = await createServerSupabaseClient();

    // Verify assignee eligibility server-side (and database trigger enforces again).
    let assigneeContext: MembershipContext | null = null;
    if (assigneeId) {
      const { data: assigneeRow } = await supabase
        .from("memberships")
        .select("club_id, user_id, portfolio_id, role, position, active")
        .eq("club_id", membership.clubId)
        .eq("user_id", assigneeId)
        .eq("active", true)
        .maybeSingle();

      if (assigneeRow) {
        assigneeContext = {
          clubId: assigneeRow.club_id,
          userId: assigneeRow.user_id,
          portfolioId: assigneeRow.portfolio_id,
          role: assigneeRow.role as Role,
          position: assigneeRow.position,
          active: assigneeRow.active,
        };
      }

      if (!canAssignTaskToMember(membership, portfolioId, assigneeContext)) {
        return NextResponse.json(
          {
            error:
              membership.role === "lead"
                ? "Leads can only assign tasks to active members of their portfolio."
                : "Assignee must be an active member of your club.",
          },
          { status: 403 }
        );
      }

      if (needsChairApproval && assigneeContext?.role === "chair") {
        return NextResponse.json(
          { error: "A task assigned to the chair cannot require chair approval." },
          { status: 400 }
        );
      }
    }

    // Verify event, portfolio, and blocker belong to this club.
    const [{ data: eventRow }, { data: portfolioRow }, blockerRes] = await Promise.all([
      supabase
        .from("events")
        .select("id")
        .eq("id", eventId)
        .eq("club_id", membership.clubId)
        .maybeSingle(),
      supabase
        .from("portfolios")
        .select("id")
        .eq("id", portfolioId)
        .eq("club_id", membership.clubId)
        .maybeSingle(),
      blockedBy
        ? supabase
            .from("tasks")
            .select("id")
            .eq("id", blockedBy)
            .eq("club_id", membership.clubId)
            .maybeSingle()
        : Promise.resolve({ data: { id: "none" } }),
    ]);

    if (!eventRow) {
      return NextResponse.json({ error: "Event not found in your club." }, { status: 400 });
    }
    if (!portfolioRow) {
      return NextResponse.json({ error: "Portfolio not found in your club." }, { status: 400 });
    }
    if (blockedBy && !blockerRes.data) {
      return NextResponse.json(
        { error: "Blocking task not found in your club." },
        { status: 400 }
      );
    }

    const { data: task, error: insertError } = await supabase
      .from("tasks")
      .insert({
        club_id: membership.clubId,
        event_id: eventId,
        portfolio_id: portfolioId,
        assignee_id: assigneeId,
        title,
        description,
        due: rawDue,
        status: "todo",
        needs_chair_approval: needsChairApproval,
        blocked_by: blockedBy,
        created_by: user.id,
      })
      .select(
        "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, submission_file_path, submission_link, created_by, created_at, updated_at"
      )
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 400 });
    }

    return NextResponse.json({ task }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to create task.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
