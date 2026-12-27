import { NextResponse, type NextRequest } from "next/server";
import { getSessionClubContext } from "@/lib/auth";
import { canCommentOnTask, type TaskStatus } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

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
      return NextResponse.json({ error: "Active club membership required." }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const payload = (body ?? {}) as Record<string, unknown>;
    const comment = typeof payload.comment === "string" ? payload.comment.trim() : "";
    if (!comment) {
      return NextResponse.json({ error: "Comment cannot be empty." }, { status: 400 });
    }
    if (comment.length > 2000) {
      return NextResponse.json(
        { error: "Comment must be 2000 characters or fewer." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: task } = await supabase
      .from("tasks")
      .select("id, club_id, portfolio_id, assignee_id, status")
      .eq("id", id)
      .eq("club_id", membership.clubId)
      .maybeSingle();

    if (!task) {
      return NextResponse.json({ error: "Task not found." }, { status: 404 });
    }

    if (
      !canCommentOnTask(membership, {
        clubId: task.club_id,
        portfolioId: task.portfolio_id,
        assigneeId: task.assignee_id,
        status: task.status as TaskStatus,
      })
    ) {
      return NextResponse.json(
        { error: "You can only comment on tasks assigned to you or in your portfolio." },
        { status: 403 }
      );
    }

    const { data: update, error } = await supabase
      .from("task_updates")
      .insert({
        task_id: id,
        club_id: membership.clubId,
        author_id: user.id,
        comment,
      })
      .select("id, task_id, club_id, author_id, comment, file_path, link, from_status, to_status, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ update }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to add comment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
