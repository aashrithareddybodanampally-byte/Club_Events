import Link from "next/link";
import { Suspense } from "react";
import CreateClubForm from "@/components/CreateClubForm";
import { getSessionClubContext } from "@/lib/auth";
import {
  getMemberById,
  getPortfolioById,
  INITIAL_EVENTS,
  INITIAL_PAYMENTS,
  INITIAL_PORTFOLIOS,
  INITIAL_TASKS,
  TASK_STATUS_META,
} from "@/lib/mock";

async function AccountStatusBanner() {
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Sign in to set up your club
          </p>
          <p className="text-xs text-slate-600">
            Dashboard metrics below still show sample data until Phase 3b.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex w-fit shrink-0 items-center rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
        >
          Log in / Sign up
        </Link>
      </div>
    );
  }

  if (!membership || !club) {
    return (
      <CreateClubForm
        title="Create your club"
        description={`Signed in as ${user.email}. You are not in a club yet — create one to become its chair, or open an invite link from your chair.`}
        redirectTo="/admin"
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-emerald-900">
        Signed in to <span className="font-semibold">{club.name}</span> as{" "}
        <span className="font-semibold">{membership.position || membership.role}</span>{" "}
        ({membership.role}).
        <span className="ml-1 text-xs text-emerald-800">
          Task and payment figures below remain sample data until Phases 3b &amp; 4b.
        </span>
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
  );
}

export default function DashboardPage() {
  const totalTasks = INITIAL_TASKS.length;
  const approvedTasks = INITIAL_TASKS.filter((t) => t.status === "approved").length;
  const pendingApprovals = INITIAL_TASKS.filter(
    (t) => t.status === "submitted" || t.status === "lead_approved"
  );
  const blockedTasks = INITIAL_TASKS.filter((t) => {
    if (!t.blockedBy) return false;
    const blocker = INITIAL_TASKS.find((b) => b.id === t.blockedBy);
    return blocker && blocker.status !== "approved";
  });
  const flaggedPayments = INITIAL_PAYMENTS.filter((p) => p.status !== "verified").length;

  const portfolioProgress = INITIAL_PORTFOLIOS.map((portfolio) => {
    const tasks = INITIAL_TASKS.filter((t) => t.portfolioId === portfolio.id);
    const done = tasks.filter((t) => t.status === "approved").length;
    const inReview = tasks.filter(
      (t) => t.status === "submitted" || t.status === "lead_approved"
    ).length;
    const percent = tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);
    return { portfolio, total: tasks.length, done, inReview, percent };
  });

  const stats = [
    {
      label: "Total tasks",
      value: `${approvedTasks}/${totalTasks}`,
      detail: "Approved across all portfolios",
      href: "/tasks",
    },
    {
      label: "Pending approval",
      value: String(pendingApprovals.length),
      detail: "Waiting on lead or chair",
      href: "/tasks",
    },
    {
      label: "Locked handoffs",
      value: String(blockedTasks.length),
      detail: "Waiting for upstream approval",
      href: "/tasks",
    },
    {
      label: "Flagged payments",
      value: String(flaggedPayments),
      detail: "Not yet verified in sample batch",
      href: "/payments",
    },
  ];

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <AccountStatusBanner />
      </Suspense>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Dashboard · {INITIAL_EVENTS[0]?.name}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Club overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Progress across portfolios and items waiting for review.
          </p>
        </div>
        <Link
          href="/tasks"
          className="inline-flex w-fit items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          View all tasks
        </Link>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
            <p className="mt-1 text-xs text-slate-500">{stat.detail}</p>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Progress by portfolio
            </h2>
            <Link
              href="/admin"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Manage portfolios →
            </Link>
          </div>

          <div className="mt-4 space-y-4">
            {portfolioProgress.map(({ portfolio, total, done, inReview, percent }) => (
              <div key={portfolio.id} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {portfolio.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {portfolio.leadName} · {portfolio.leadPosition}
                    </p>
                  </div>
                  <div className="text-right text-xs tabular-nums text-slate-600">
                    <span className="font-semibold text-slate-900">
                      {done}/{total} approved
                    </span>
                    {inReview > 0 && (
                      <span className="ml-2 text-amber-700">
                        · {inReview} in review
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
                  aria-label={`${portfolio.name} task approval progress`}
                >
                  <div
                    className="h-full rounded-full bg-slate-900 transition-all"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Pending approvals
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Tasks waiting on lead or chair sign-off.
          </p>

          <div className="mt-4 space-y-3">
            {pendingApprovals.map((task) => {
              const statusMeta = TASK_STATUS_META[task.status];
              const portfolio = getPortfolioById(task.portfolioId);
              const assignee = getMemberById(task.assigneeId);
              return (
                <Link
                  key={task.id}
                  href={`/tasks/${task.id}`}
                  className="block rounded-lg border border-slate-200 p-3 transition-colors hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">
                      {portfolio?.name}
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
                    {assignee?.name} · Due {task.due}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
