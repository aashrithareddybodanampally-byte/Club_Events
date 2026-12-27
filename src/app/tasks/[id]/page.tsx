import Link from "next/link";
import { Suspense } from "react";
import { getSessionClubContext } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  normalizeMemberRows,
  type ClubEventRow,
  type PortfolioRow,
  type TaskRow,
  type TaskUpdateRow,
} from "@/lib/tasks";
import TaskDetailClient from "./TaskDetailClient";

async function TaskDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <h1 className="text-xl font-semibold text-slate-900">Sign in to view task</h1>
        <p className="text-sm text-slate-600">
          Log in with your club account to view this task.
        </p>
        <Link
          href={`/login?next=${encodeURIComponent(`/tasks/${id}`)}`}
          className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Log in / Sign up
        </Link>
      </div>
    );
  }

  if (!membership || !club) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <h1 className="text-xl font-semibold text-slate-900">No club yet</h1>
        <p className="text-sm text-slate-600">
          Join or create a club to view tasks.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Go to dashboard
        </Link>
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  const [taskRes, updatesRes, eventsRes, portfoliosRes, membersRes, allTasksRes] =
    await Promise.all([
      supabase
        .from("tasks")
        .select(
          "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, submission_file_path, submission_link, created_by, created_at, updated_at"
        )
        .eq("id", id)
        .eq("club_id", club.id)
        .maybeSingle(),
      supabase
        .from("task_updates")
        .select(
          "id, task_id, club_id, author_id, comment, file_path, link, from_status, to_status, created_at"
        )
        .eq("task_id", id)
        .eq("club_id", club.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("events")
        .select("id, club_id, name, date, created_at")
        .eq("club_id", club.id)
        .order("date", { ascending: true, nullsFirst: false }),
      supabase
        .from("portfolios")
        .select("id, club_id, name")
        .eq("club_id", club.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("memberships")
        .select(
          "id, club_id, user_id, portfolio_id, role, position, active, profiles ( name, email )"
        )
        .eq("club_id", club.id)
        .eq("active", true),
      supabase
        .from("tasks")
        .select(
          "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, submission_file_path, submission_link, created_by, created_at, updated_at"
        )
        .eq("club_id", club.id)
        .order("created_at", { ascending: false }),
    ]);

  const loadError =
    taskRes.error?.message ||
    updatesRes.error?.message ||
    eventsRes.error?.message ||
    portfoliosRes.error?.message ||
    membersRes.error?.message ||
    allTasksRes.error?.message;

  if (loadError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-2">
        <h1 className="text-lg font-semibold text-rose-900">Could not load task</h1>
        <p className="text-sm text-rose-800">{loadError}</p>
        <p className="text-xs text-rose-700">
          Make sure you have run{" "}
          <code className="font-mono">supabase/migrations/0002_tasks.sql</code>,{" "}
          <code className="font-mono">supabase/migrations/0003_approval.sql</code>, and{" "}
          <code className="font-mono">supabase/migrations/0005_fixes.sql</code> in the
          Supabase SQL editor.
        </p>
        <Link
          href="/tasks"
          className="mt-2 inline-flex text-sm font-medium text-rose-900 underline underline-offset-2"
        >
          ← Back to tasks
        </Link>
      </div>
    );
  }

  if (!taskRes.data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold text-slate-900">Task not found</h1>
        <p className="mt-2 text-sm text-slate-600">
          This task does not exist or belongs to another club.
        </p>
        <Link
          href="/tasks"
          className="mt-4 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Back to tasks
        </Link>
      </div>
    );
  }

  const task = taskRes.data as TaskRow;
  const allTasks = (allTasksRes.data ?? []) as TaskRow[];
  const blockerTask = task.blocked_by
    ? allTasks.find((t) => t.id === task.blocked_by)
    : undefined;

  const signFile = async (path: string | null): Promise<string | null> => {
    if (!path) return null;
    const { data, error } = await supabase.storage
      .from("task-files")
      .createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  };

  const [submissionFileUrl, blockerFileUrl] = await Promise.all([
    signFile(task.submission_file_path),
    blockerTask && blockerTask.status === "approved"
      ? signFile(blockerTask.submission_file_path)
      : Promise.resolve(null),
  ]);

  const blockerProof =
    blockerTask && blockerTask.status === "approved"
      ? {
          taskId: blockerTask.id,
          title: blockerTask.title,
          fileUrl: blockerFileUrl,
          link: blockerTask.submission_link,
        }
      : null;

  return (
    <TaskDetailClient
      actor={membership}
      initialTask={task}
      initialUpdates={(updatesRes.data ?? []) as TaskUpdateRow[]}
      events={(eventsRes.data ?? []) as ClubEventRow[]}
      portfolios={(portfoliosRes.data ?? []) as PortfolioRow[]}
      members={normalizeMemberRows(membersRes.data ?? [])}
      allTasks={allTasks}
      submissionFileUrl={submissionFileUrl}
      blockerProof={blockerProof}
    />
  );
}

export default function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
          Loading task...
        </div>
      }
    >
      <TaskDetailLoader params={params} />
    </Suspense>
  );
}
