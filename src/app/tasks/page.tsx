import Link from "next/link";
import { Suspense } from "react";
import TasksWorkspace from "@/components/TasksWorkspace";
import { getSessionClubContext } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  normalizeMemberRows,
  type ClubEventRow,
  type PortfolioRow,
  type TaskRow,
} from "@/lib/tasks";

async function TasksContent() {
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <h1 className="text-xl font-semibold text-slate-900">Sign in to view tasks</h1>
        <p className="text-sm text-slate-600">
          Tasks are private to each club. Log in with your club account to see and update event tasks.
        </p>
        <Link
          href="/login?next=/tasks"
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
          Create a club from the dashboard or accept an invite link from your chair to view tasks.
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
  const [eventsRes, portfoliosRes, membersRes, tasksRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, club_id, name, date, created_at")
      .eq("club_id", club.id)
      .order("date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("portfolios")
      .select("id, club_id, name")
      .eq("club_id", club.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("memberships")
      .select("id, club_id, user_id, portfolio_id, role, position, active, profiles ( name, email )")
      .eq("club_id", club.id)
      .eq("active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("tasks")
      .select(
        "id, club_id, event_id, portfolio_id, assignee_id, title, description, due, status, needs_chair_approval, blocked_by, submission_file_path, submission_link, created_by, created_at, updated_at"
      )
      .eq("club_id", club.id)
      .order("created_at", { ascending: false }),
  ]);

  const loadError =
    eventsRes.error?.message ||
    portfoliosRes.error?.message ||
    membersRes.error?.message ||
    tasksRes.error?.message;

  if (loadError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-2">
        <h1 className="text-lg font-semibold text-rose-900">Could not load tasks</h1>
        <p className="text-sm text-rose-800">{loadError}</p>
        <p className="text-xs text-rose-700">
          Make sure you have run{" "}
          <code className="font-mono">supabase/migrations/0002_tasks.sql</code>,{" "}
          <code className="font-mono">supabase/migrations/0003_approval.sql</code>, and{" "}
          <code className="font-mono">supabase/migrations/0005_fixes.sql</code> in the
          Supabase SQL editor.
        </p>
      </div>
    );
  }

  return (
    <TasksWorkspace
      clubName={club.name}
      actorRole={membership.role}
      actorPortfolioId={membership.portfolioId}
      initialEvents={(eventsRes.data ?? []) as ClubEventRow[]}
      initialPortfolios={(portfoliosRes.data ?? []) as PortfolioRow[]}
      initialMembers={normalizeMemberRows(membersRes.data ?? [])}
      initialTasks={(tasksRes.data ?? []) as TaskRow[]}
    />
  );
}

export default function TasksPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading tasks...
        </div>
      }
    >
      <TasksContent />
    </Suspense>
  );
}
