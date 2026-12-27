import Link from "next/link";
import { Suspense } from "react";
import CreateClubForm from "@/components/CreateClubForm";
import { getSessionClubContext } from "@/lib/auth";
import { canViewPayments } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  formatShortDate,
  normalizeMemberRows,
  TASK_STATUS_META,
  type ClubEventRow,
  type PortfolioRow,
  type TaskRow,
} from "@/lib/tasks";
import { checkWorkflowTransition, type WorkflowTaskState } from "@/lib/workflow";

async function DashboardContent() {
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Dashboard
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
              Sign in to view your club overview
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Tasks, events, and portfolio progress load from your club once you sign in.
            </p>
          </div>
          <Link
            href="/login?next=/dashboard"
            className="inline-flex w-fit shrink-0 items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Log in / Sign up
          </Link>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Private club data</p>
          <p className="mt-1 text-sm text-slate-700">
            Payment claims, screenshots, and bank statement details are visible only to
            your club&apos;s chair and treasurer once you sign in.
          </p>
        </section>
      </div>
    );
  }

  if (!membership || !club) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <CreateClubForm
          title="Create your club"
          description={`Signed in as ${user.email}. You are not in a club yet — create one to become its chair, or open an invite link from your chair.`}
          redirectTo="/admin"
        />
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  const [eventsRes, portfoliosRes, membersRes, tasksRes] = await Promise.all([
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

  const canSeePayments = canViewPayments(membership, club.id);
  let flaggedPaymentCount = 0;
  let needsReviewPaymentCount = 0;
  let paymentLoadError: string | null = null;

  if (canSeePayments) {
    const { data: paymentData, error: paymentError } = await supabase
      .from("payments")
      .select("status")
      .eq("club_id", club.id);
    if (paymentError) {
      paymentLoadError = paymentError.message;
    } else {
      const statuses = ((paymentData ?? []) as { status: string }[]).map(
        (row) => row.status
      );
      flaggedPaymentCount = statuses.filter((status) => status !== "verified").length;
      needsReviewPaymentCount = statuses.filter(
        (status) => status === "needs_review"
      ).length;
    }
  }

  const loadError =
    eventsRes.error?.message ||
    portfoliosRes.error?.message ||
    membersRes.error?.message ||
    tasksRes.error?.message ||
    paymentLoadError;

  if (loadError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 space-y-2">
        <h1 className="text-lg font-semibold text-rose-900">
          Could not load dashboard data
        </h1>
        <p className="text-sm text-rose-800">{loadError}</p>
        <p className="text-xs text-rose-700">
          Make sure you have run <code className="font-mono">supabase/migrations/0002_tasks.sql</code>,{" "}
          <code className="font-mono">supabase/migrations/0003_approval.sql</code>, and{" "}
          <code className="font-mono">supabase/migrations/0004_payments.sql</code>, and{" "}
          <code className="font-mono">supabase/migrations/0005_fixes.sql</code> in the
          Supabase SQL editor.
        </p>
      </div>
    );
  }

  const events = (eventsRes.data ?? []) as ClubEventRow[];
  const portfolios = (portfoliosRes.data ?? []) as PortfolioRow[];
  const members = normalizeMemberRows(membersRes.data ?? []);
  const tasks = (tasksRes.data ?? []) as TaskRow[];

  const pendingApprovals = tasks.filter((task) => {
    if (task.status !== "submitted" && task.status !== "lead_approved") return false;
    const taskAssignee = task.assignee_id
      ? members.find((m) => m.user_id === task.assignee_id)
      : undefined;
    const blocker = task.blocked_by
      ? tasks.find((t) => t.id === task.blocked_by)
      : undefined;
    const state: WorkflowTaskState = {
      clubId: task.club_id,
      portfolioId: task.portfolio_id,
      assigneeId: task.assignee_id,
      assigneeRole: taskAssignee?.role ?? null,
      status: task.status,
      needsChairApproval: task.needs_chair_approval,
      blockedBy: task.blocked_by,
      blockerStatus: blocker?.status ?? null,
    };
    return (
      checkWorkflowTransition({
        actor: membership,
        task: state,
        toStatus: "lead_approved",
      }).ok ||
      checkWorkflowTransition({
        actor: membership,
        task: state,
        toStatus: "approved",
      }).ok
    );
  });

  const todoCount = tasks.filter((t) => t.status === "todo").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const myTasksCount = tasks.filter((t) => t.assignee_id === user.id).length;

  const portfolioProgress = portfolios.map((portfolio) => {
    const pTasks = tasks.filter((t) => t.portfolio_id === portfolio.id);
    const inProgress = pTasks.filter((t) => t.status === "in_progress").length;
    const lead = members.find(
      (m) => m.portfolio_id === portfolio.id && m.role === "lead"
    );
    const percent =
      pTasks.length === 0 ? 0 : Math.round((inProgress / pTasks.length) * 100);
    return { portfolio, lead, total: pTasks.length, inProgress, percent };
  });

  const stats = [
    {
      label: "Total tasks",
      value: String(tasks.length),
      detail: `${todoCount} to do · ${inProgressCount} in progress`,
      href: "/tasks",
    },
    {
      label: "Assigned to you",
      value: String(myTasksCount),
      detail: "Across all club events",
      href: "/tasks",
    },
    {
      label: "Events",
      value: String(events.length),
      detail: events[0]
        ? `Next: ${events[0].name}`
        : "No events created yet",
      href: "/tasks",
    },
  ];

  if (canSeePayments) {
    stats.push({
      label: "Flagged payments",
      value: String(flaggedPaymentCount),
      detail: `${needsReviewPaymentCount} need manual review`,
      href: "/payments",
    });
  }

  const recentTasks = tasks.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-emerald-900">
          Signed in to <span className="font-semibold">{club.name}</span> as{" "}
          <span className="font-semibold">{membership.position || membership.role}</span>{" "}
          ({membership.role}).
        </p>
        {membership.role === "chair" && (
          <Link
            href="/admin"
            className="shrink-0 text-xs font-semibold text-emerald-900 underline underline-offset-2"
          >
            Open Admin →
          </Link>
        )}
      </div>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Dashboard · {club.name}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Club overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live task counts and approval queues across portfolios. Payment verification
            is available to the chair and treasurer.
          </p>
        </div>
        <Link
          href="/tasks"
          className="inline-flex w-fit items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          View all tasks
        </Link>
      </header>

      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pending approvals ({pendingApprovals.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Submitted work waiting for your review.
            </p>
          </div>
          <Link
            href="/tasks"
            className="text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            View all tasks →
          </Link>
        </div>

        {pendingApprovals.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
            No pending approvals for your role right now.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {pendingApprovals.map((task) => {
              const taskAssignee = task.assignee_id
                ? members.find((m) => m.user_id === task.assignee_id)
                : undefined;
              const portfolio = portfolios.find((p) => p.id === task.portfolio_id);
              const statusMeta = TASK_STATUS_META[task.status];
              return (
                <Link
                  key={task.id}
                  href={`/tasks/${task.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 transition-colors hover:bg-amber-50"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {task.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {portfolio?.name ?? "Portfolio"} ·{" "}
                      {taskAssignee?.name ?? "Unassigned"} ·{" "}
                      {statusMeta.label}
                      {task.needs_chair_approval ? " · chair approval" : ""}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-amber-900">
                    Review →
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section
        className={`grid grid-cols-2 gap-3 ${
          stats.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"
        }`}
      >
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
          >
            <p className="text-xs font-medium text-slate-500">{stat.label}</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">
              {stat.value}
            </p>
            <p className="mt-1 truncate text-xs text-slate-500">{stat.detail}</p>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Tasks by portfolio
            </h2>
            {membership.role === "chair" && (
              <Link
                href="/admin"
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Manage portfolios →
              </Link>
            )}
          </div>

          {portfolioProgress.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              No portfolios yet. Once created, task counts appear here.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {portfolioProgress.map(({ portfolio, lead, total, inProgress, percent }) => (
                <div key={portfolio.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {portfolio.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {lead
                          ? `${lead.name} · ${lead.position || "Lead"}`
                          : "No lead assigned"}
                      </p>
                    </div>
                    <div className="text-right text-xs tabular-nums text-slate-600">
                      <span className="font-semibold text-slate-900">
                        {total} task{total === 1 ? "" : "s"}
                      </span>
                      {inProgress > 0 && (
                        <span className="ml-2 text-blue-700">
                          · {inProgress} in progress
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${portfolio.name} active task ratio`}
                  >
                    <div
                      className="h-full rounded-full bg-slate-900 transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Recent tasks
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Latest tasks created in your club.
          </p>

          {recentTasks.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              No tasks yet.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {recentTasks.map((task) => {
                const statusMeta = TASK_STATUS_META[task.status];
                const portfolio = portfolios.find((p) => p.id === task.portfolio_id);
                const assignee = task.assignee_id
                  ? members.find((m) => m.user_id === task.assignee_id)
                  : undefined;
                return (
                  <Link
                    key={task.id}
                    href={`/tasks/${task.id}`}
                    className="block rounded-lg border border-slate-200 p-3 transition-colors hover:border-slate-300 hover:bg-slate-50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        {portfolio?.name ?? "Portfolio"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                          aria-hidden="true"
                        />
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900">
                      {task.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {assignee?.name ?? "Unassigned"} ·{" "}
                      {task.due ? `Due ${formatShortDate(task.due)}` : "No due date"}
                    </p>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading dashboard...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
