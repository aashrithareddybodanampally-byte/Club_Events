import Link from "next/link";
import { DEFAULT_CLUB_NAME } from "@/lib/branding";

const QUICK_LINKS = [
  {
    href: "/dashboard",
    title: "Dashboard",
    description: "Portfolio progress bars and pending approvals.",
  },
  {
    href: "/tasks",
    title: "Tasks",
    description: "Create events and tasks, assign portfolio members, and track progress across portfolios.",
  },
  {
    href: "/payments",
    title: "Payments",
    description: "Upload payment batches and review verification results against the bank statement.",
  },
  {
    href: "/admin",
    title: "Admin",
    description: "Chair-only setup for portfolios, leads, single-use invites, and chair transfer.",
  },
  {
    href: "/login",
    title: "Log in",
    description: "Sign up, log in, or log out with email and password.",
  },
];

export default function Home() {
  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          College club workspace
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          {DEFAULT_CLUB_NAME}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          Coordinate club portfolios, approve finished work before handoffs, and
          review payment verification results against your club&apos;s bank
          statement. Sign in to load your club&apos;s live events and tasks.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Open dashboard
          </Link>
          <Link
            href="/tasks"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View tasks
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {QUICK_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300 hover:bg-slate-50/70"
          >
            <h2 className="text-base font-semibold text-slate-900">{item.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{item.description}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
