import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import type { Role, TaskStatus } from "@/lib/permissions";
import { isSafeTaskStoragePath } from "@/lib/storage";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { checkWorkflowTransition } from "@/lib/workflow";

const VALID_STATUSES: readonly TaskStatus[] = [
  "todo",
  "in_progress",
  "submitted",
  "lead_approved",
  "approved",
  "changes_requested",
];

export async function POST(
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
      return NextResponse.json(
        { error: "Active club membership required." },
        { status: 403 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const toStatus =
      typeof payload.status === "string" ? (payload.status as TaskStatus) : null;

    if (!toStatus || !VALID_STATUSES.includes(toStatus)) {
      return NextResponse.json({ error: "Invalid task status." }, { status: 400 });
    }

    const comment =
      typeof payload.comment === "string" ? payload.comment.trim() : "";
    const filePath =
      typeof (payload.filePath ?? payload.file_path) === "string"
        ? String(payload.filePath ?? payload.file_path).trim()
        : "";
    const link =
      typeof payload.link === "string" ? payload.link.trim() : "";

    if (comment.length > 2000) {
      return NextResponse.json(
        { error: "Comment must be 2000 characters or fewer." },
        { status: 400 }
      );
    }
    if (filePath.length > 500) {
      return NextResponse.json(
        { error: "File path must be 500 characters or fewer." },
        { status: 400 }
      );
    }
    if (link.length > 2000) {
      return NextResponse.json(
        { error: "Link must be 2000 characters or fewer." },
        { status: 400 }
      );
    }
    if (filePath && !isSafeTaskStoragePath(membership.clubId, id, filePath)) {
      return NextResponse.json(
        { error: "Proof file path must be inside this task's storage folder." },
        { status: 400 }
      );
    }
    if (link && !/^https?:\/\/\S+$/i.test(link)) {
      return NextResponse.json(
        { error: "Proof link must start with http:// or https:// and contain no spaces." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("tasks")
      .select(
        "id, club_id, portfolio_id, assignee_id, status, needs_chair_approval, blocked_by, submission_file_path, submission_link"
      )
      .eq("id", id)
      .eq("club_id", membership.clubId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    let assigneeRole: Role | null = null;
    if (existing.assignee_id) {
      const { data: assignee } = await supabase
        .from("memberships")
        .select("role")
        .eq("club_id", membership.clubId)
        .eq("user_id", existing.assignee_id)
        .eq("active", true)
        .maybeSingle();
      assigneeRole = (assignee?.role as Role | undefined) ?? null;
    }

    let blockerStatus: TaskStatus | null = null;
    if (existing.blocked_by) {
      const { data: blocker } = await supabase
        .from("tasks")
        .select("status")
        .eq("id", existing.blocked_by)
        .eq("club_id", membership.clubId)
        .maybeSingle();
      blockerStatus = (blocker?.status as TaskStatus | undefined) ?? null;
    }

    const decision = checkWorkflowTransition({
      actor: membership,
      task: {
        clubId: existing.club_id,
        portfolioId: existing.portfolio_id,
        assigneeId: existing.assignee_id,
        assigneeRole,
        status: existing.status as TaskStatus,
        needsChairApproval: Boolean(existing.needs_chair_approval),
        blockedBy: existing.blocked_by,
        blockerStatus,
        submissionFilePath: existing.submission_file_path,
        submissionLink: existing.submission_link,
      },
      toStatus,
      comment,
      filePath,
      link,
    });

    if (!decision.ok) {
      return NextResponse.json({ error: decision.reason }, { status: 403 });
    }

    const { data, error } = await supabase.rpc("transition_task", {
      p_task_id: id,
      p_to_status: toStatus,
      p_comment: comment,
      p_file_path: toStatus === "submitted" ? filePath || null : null,
      p_link: toStatus === "submitted" ? link || null : null,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const result = (data ?? {}) as { task?: unknown; update?: unknown };
    return NextResponse.json({ task: result.task, update: result.update });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to update task status.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
