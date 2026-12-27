import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import AdminConsole, {
  type AdminActivityRecord,
  type AdminMemberRecord,
} from "@/components/AdminConsole";
import CreateClubForm from "@/components/CreateClubForm";
import type { AdminInviteRecord } from "@/components/InviteForm";
import type { AdminPortfolioRecord } from "@/components/PortfolioForm";
import { getSessionClubContext } from "@/lib/auth";
import { canAccessAdmin, type Role } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

async function AdminContent() {
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    redirect("/login?next=/admin");
  }

  if (!membership || !club) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Admin · Setup
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Start your club
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Signed in as <span className="font-medium text-slate-900">{user.email}</span>.
          </p>
        </header>

        <CreateClubForm redirectTo="/admin" />

        <p className="text-xs text-slate-500">
          Joining an existing club? Open the invite link shared by your chair instead of creating a new club.
        </p>
      </div>
    );
  }

  if (!canAccessAdmin(membership, club.id)) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-6 space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">
            Access restricted
          </p>
          <h1 className="text-xl font-semibold text-slate-900">
            Chair permission required
          </h1>
          <p className="text-sm text-slate-600">
            You are signed in as <span className="font-medium text-slate-900">{membership.role}</span> in{" "}
            <span className="font-medium text-slate-900">{club.name}</span>. Only the club chair can open Admin, manage portfolios, create invites, or transfer roles.
          </p>
        </div>

        <Link
          href="/dashboard"
          className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Back to dashboard
        </Link>
      </div>
    );
  }

  const supabase = await createServerSupabaseClient();
  const [portRes, memRes, invRes, actRes] = await Promise.all([
    supabase
      .from("portfolios")
      .select("id, club_id, name, created_at")
      .eq("club_id", club.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("memberships")
      .select(
        "id, club_id, user_id, portfolio_id, role, position, active, profiles ( name, email )"
      )
      .eq("club_id", club.id)
      .eq("active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("invites")
      .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at, created_at")
      .eq("club_id", club.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("activity_log")
      .select("id, action, target, actor_id, metadata, created_at")
      .eq("club_id", club.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const loadError =
    portRes.error?.message ||
    memRes.error?.message ||
    invRes.error?.message ||
    actRes.error?.message;

  if (loadError) {
    return (
      <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-6">
        <h1 className="text-lg font-semibold text-rose-900">
          Could not load admin console
        </h1>
        <p className="text-sm text-rose-800">{loadError}</p>
        <p className="text-xs text-rose-700">
          Make sure you have run{" "}
          <code className="font-mono">supabase/migrations/0001_core.sql</code> through{" "}
          <code className="font-mono">supabase/migrations/0005_fixes.sql</code> in the
          Supabase SQL editor, in order.
        </p>
      </div>
    );
  }

  const members: AdminMemberRecord[] = (memRes.data ?? []).map((row) => {
    const rawProfile = row.profiles as
      | { name: string; email: string }
      | { name: string; email: string }[]
      | null;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    return {
      id: row.id,
      club_id: row.club_id,
      user_id: row.user_id,
      portfolio_id: row.portfolio_id,
      role: row.role as Role,
      position: row.position,
      active: row.active,
      name: profile?.name || profile?.email || "Member",
      email: profile?.email || "",
    };
  });

  return (
    <AdminConsole
      clubId={club.id}
      clubName={club.name}
      currentUserId={user.id}
      initialNowMs={getCurrentTimeMs()}
      initialPortfolios={(portRes.data ?? []) as AdminPortfolioRecord[]}
      initialMembers={members}
      initialInvites={(invRes.data ?? []) as AdminInviteRecord[]}
      initialActivity={(actRes.data ?? []) as AdminActivityRecord[]}
    />
  );
}

function getCurrentTimeMs(): number {
  return Date.now();
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading admin console...
        </div>
      }
    >
      <AdminContent />
    </Suspense>
  );
}
