import Link from "next/link";
import { Suspense } from "react";
import InviteAcceptCard from "@/components/InviteAcceptCard";
import { getSessionClubContext } from "@/lib/auth";
import { hashInviteToken } from "@/lib/invite-token";
import {
  checkInviteAcceptance,
  normalizeEmail,
  type InviteRole,
} from "@/lib/permissions";
import { createAdminSupabaseClient } from "@/lib/supabase-server";

interface InvitePageProps {
  params: Promise<{ token: string }>;
}

const ROLE_LABELS: Record<InviteRole, string> = {
  lead: "Lead",
  treasurer: "Treasurer",
  coordinator: "Coordinator",
};

function StatusCard({
  title,
  message,
  tone = "error",
}: {
  title: string;
  message: string;
  tone?: "error" | "neutral";
}) {
  return (
    <div
      className={`mx-auto max-w-md rounded-2xl border bg-white p-6 space-y-4 ${
        tone === "error" ? "border-rose-200" : "border-slate-200"
      }`}
    >
      <div className="space-y-1">
        <p
          className={`text-xs font-semibold uppercase tracking-wide ${
            tone === "error" ? "text-rose-700" : "text-slate-500"
          }`}
        >
          Club invite
        </p>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        <p className="text-sm text-slate-600">{message}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/dashboard"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Go to dashboard
        </Link>
        <Link
          href="/login"
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Log in
        </Link>
      </div>
    </div>
  );
}

async function loadInviteDetails(cleanToken: string) {
  const admin = createAdminSupabaseClient();
  const tokenHash = hashInviteToken(cleanToken);

  const { data: inviteRow } = await admin
    .from("invites")
    .select("id, club_id, email, portfolio_id, role, position, expires_at, used_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!inviteRow) {
    return { inviteRow: null, clubName: "Club", portfolioName: null, isExpired: false };
  }

  const [{ data: club }, { data: portfolio }] = await Promise.all([
    admin.from("clubs").select("name").eq("id", inviteRow.club_id).maybeSingle(),
    inviteRow.portfolio_id
      ? admin
          .from("portfolios")
          .select("name")
          .eq("id", inviteRow.portfolio_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const expiresMs = Date.parse(inviteRow.expires_at);
  const isExpired = Number.isNaN(expiresMs) || expiresMs <= Date.now();

  return {
    inviteRow,
    clubName: club?.name ?? "Club",
    portfolioName: portfolio?.name ?? null,
    isExpired,
  };
}

async function InviteContent({ params }: InvitePageProps) {
  const { token } = await params;
  const cleanToken = token?.trim() ?? "";

  if (!cleanToken || cleanToken.length < 16) {
    return (
      <StatusCard
        title="Invalid invite link"
        message="This invite link is malformed or incomplete. Ask your club chair for a fresh link."
      />
    );
  }

  let loaded: Awaited<ReturnType<typeof loadInviteDetails>>;
  try {
    loaded = await loadInviteDetails(cleanToken);
  } catch (err) {
    return (
      <StatusCard
        title="Unable to verify invite"
        message={
          err instanceof Error
            ? err.message
            : "Server configuration is missing for invite verification."
        }
      />
    );
  }

  const { inviteRow, clubName, portfolioName, isExpired } = loaded;

  if (!inviteRow) {
    return (
      <StatusCard
        title="Invite not found"
        message="This invite link does not exist or has been revoked by the club chair."
      />
    );
  }

  if (inviteRow.used_at) {
    return (
      <StatusCard
        title="Invite already used"
        tone="neutral"
        message="This single-use invite link has already been accepted. Ask your chair if you need a new link."
      />
    );
  }

  const expiresDate = new Date(inviteRow.expires_at);
  if (isExpired) {
    return (
      <StatusCard
        title="Invite expired"
        message="This invite link has expired. Ask your club chair to generate a new link."
      />
    );
  }

  const { user, membership } = await getSessionClubContext();
  const signedInEmail = user?.email ?? null;
  const emailMatches = Boolean(
    signedInEmail && normalizeEmail(signedInEmail) === normalizeEmail(inviteRow.email)
  );

  let blockedReason: string | null = null;
  if (user && emailMatches) {
    const decision = checkInviteAcceptance({
      invite: {
        id: inviteRow.id,
        clubId: inviteRow.club_id,
        email: inviteRow.email,
        portfolioId: inviteRow.portfolio_id,
        role: inviteRow.role as InviteRole,
        position: inviteRow.position,
        expiresAt: inviteRow.expires_at,
        usedAt: inviteRow.used_at,
      },
      userId: user.id,
      userEmail: user.email,
      existingMembership: membership,
    });
    if (!decision.ok) {
      blockedReason = decision.reason ?? "Unable to accept this invite.";
    }
  }

  const role = inviteRow.role as InviteRole;

  return (
    <div className="mx-auto max-w-lg py-2 sm:py-6">
      <InviteAcceptCard
        token={cleanToken}
        clubName={clubName}
        invitedEmail={inviteRow.email}
        roleLabel={ROLE_LABELS[role] ?? role}
        position={inviteRow.position || ROLE_LABELS[role] || "Member"}
        portfolioName={portfolioName}
        expiresAtLabel={expiresDate.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}
        signedInEmail={signedInEmail}
        emailMatches={emailMatches}
        blockedReason={blockedReason}
      />
    </div>
  );
}

export default function InvitePage({ params }: InvitePageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Checking invite link...
        </div>
      }
    >
      <InviteContent params={params} />
    </Suspense>
  );
}
