"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase";

interface NavClientProps {
  clubName: string;
  userEmail: string | null;
  role: string | null;
}

type IconName = "dashboard" | "tasks" | "payments" | "admin" | "login" | "logout";

function NavIcon({ name, className }: { name: IconName; className?: string }) {
  const cls = className ?? "h-5 w-5 shrink-0";
  switch (name) {
    case "dashboard":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "tasks":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case "payments":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M2 10h20" />
        </svg>
      );
    case "admin":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "login":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
          <polyline points="10 17 15 12 10 7" />
          <line x1="15" y1="12" x2="3" y2="12" />
        </svg>
      );
    case "logout":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      );
  }
}

export default function NavClient({ clubName, userEmail, role }: NavClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const isChair = role === "chair";
  const canSeePayments = role === "chair" || role === "treasurer";
  const hasNoClub = Boolean(userEmail && !role);

  const items: { href: string; label: string; shortLabel: string; icon: IconName }[] = [
    { href: "/dashboard", label: "Dashboard", shortLabel: "Home", icon: "dashboard" },
    { href: "/tasks", label: "Tasks", shortLabel: "Tasks", icon: "tasks" },
  ];

  // Payments are restricted to the chair and treasurer.
  if (canSeePayments) {
    items.push({ href: "/payments", label: "Payments", shortLabel: "Payments", icon: "payments" });
  }

  // Show Admin link to chairs or signed-in users with no club yet (so they can create one).
  if (isChair || hasNoClub) {
    items.push({ href: "/admin", label: "Admin", shortLabel: "Admin", icon: "admin" });
  }

  if (!userEmail) {
    items.push({ href: "/login", label: "Log in", shortLabel: "Log in", icon: "login" });
  }

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const mobileColsClass =
    items.length >= 5
      ? "grid-cols-5"
      : items.length === 4
        ? "grid-cols-4"
        : items.length === 3
          ? "grid-cols-3"
          : "grid-cols-2";

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col md:border-r md:border-slate-200 md:bg-white">
        <div className="border-b border-slate-200 px-5 py-5">
          <Link href="/" className="block text-base font-semibold tracking-tight text-slate-900">
            {clubName}
          </Link>
          <p className="mt-0.5 text-xs text-slate-500">
            {role ? `Signed in · ${role}` : userEmail ? "Signed in · No club yet" : "Not signed in"}
          </p>
        </div>

        <nav aria-label="Primary" className="flex-1 space-y-1 p-3">
          {items.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <NavIcon name={item.icon} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          {userEmail ? (
            <div className="space-y-2">
              <p className="truncate font-medium text-slate-700">{userEmail}</p>
              <button
                type="button"
                disabled={loggingOut}
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <NavIcon name="logout" className="h-4 w-4 shrink-0" />
                <span>{loggingOut ? "Logging out..." : "Log out"}</span>
              </button>
            </div>
          ) : (
            <p>Phase 3a · Auth & club setup</p>
          )}
        </div>
      </aside>

      {/* Mobile top header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
        <Link href="/" className="truncate text-sm font-semibold text-slate-900">
          {clubName}
        </Link>
        {userEmail ? (
          <button
            type="button"
            disabled={loggingOut}
            onClick={handleLogout}
            className="shrink-0 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {loggingOut ? "..." : "Log out"}
          </button>
        ) : (
          <Link
            href="/login"
            className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
          >
            Log in
          </Link>
        )}
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white md:hidden"
      >
        <div className={`grid ${mobileColsClass}`}>
          {items.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors ${
                  active ? "text-slate-900" : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <NavIcon name={item.icon} className="h-5 w-5" />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
