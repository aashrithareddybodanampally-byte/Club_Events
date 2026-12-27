"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase";

interface InviteAcceptCardProps {
  token: string;
  clubName: string;
  invitedEmail: string;
  roleLabel: string;
  position: string;
  portfolioName: string | null;
  expiresAtLabel: string;
  signedInEmail: string | null;
  emailMatches: boolean;
  blockedReason: string | null;
}

export default function InviteAcceptCard({
  token,
  clubName,
  invitedEmail,
  roleLabel,
  position,
  portfolioName,
  expiresAtLabel,
  signedInEmail,
  emailMatches,
  blockedReason,
}: InviteAcceptCardProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  const loginUrl = `/login?next=${encodeURIComponent(`/invite/${token}`)}`;

  const handleAccept = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const data = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error || "Could not accept invite.");
        setSubmitting(false);
        return;
      }

      setAccepted(true);
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while accepting invite.");
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      await fetch("/api/auth/logout", { method: "POST" });
      router.push(loginUrl);
      router.refresh();
    } catch {
      setError("Could not sign out.");
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Club invitation
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Join {clubName}
        </h1>
        <p className="text-sm text-slate-600">
          You have been invited as <span className="font-medium text-slate-900">{position}</span> ({roleLabel})
          {portfolioName ? (
            <>
              {" "}in <span className="font-medium text-slate-900">{portfolioName}</span>
            </>
          ) : null}
          .
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-slate-500">Invited email</dt>
          <dd className="mt-0.5 font-medium text-slate-900 break-all">{invitedEmail}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Expires</dt>
          <dd className="mt-0.5 font-medium text-slate-900">{expiresAtLabel}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Role</dt>
          <dd className="mt-0.5 font-medium text-slate-900">{roleLabel}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-slate-500">Portfolio</dt>
          <dd className="mt-0.5 font-medium text-slate-900">
            {portfolioName ?? "Club-wide"}
          </dd>
        </div>
      </dl>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      {accepted ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Invite accepted! Redirecting to dashboard...
        </p>
      ) : !signedInEmail ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Log in or sign up with <span className="font-medium text-slate-900">{invitedEmail}</span> to accept this single-use invite.
          </p>
          <Link
            href={loginUrl}
            className="inline-flex w-full justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Log in or sign up to accept
          </Link>
        </div>
      ) : !emailMatches ? (
        <div className="space-y-3">
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            You are signed in as <span className="font-semibold">{signedInEmail}</span>, but this invite is only for{" "}
            <span className="font-semibold">{invitedEmail}</span>.
          </p>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSwitchAccount}
            className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {submitting ? "Signing out..." : "Log out and switch account"}
          </button>
        </div>
      ) : blockedReason ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          {blockedReason}
        </p>
      ) : (
        <button
          type="button"
          disabled={submitting}
          onClick={handleAccept}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {submitting ? "Accepting invite..." : `Accept invite & join ${clubName}`}
        </button>
      )}
    </div>
  );
}
