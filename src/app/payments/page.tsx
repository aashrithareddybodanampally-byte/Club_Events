import Link from "next/link";
import { Suspense } from "react";
import PaymentsWorkspace from "@/components/PaymentsWorkspace";
import { getSessionClubContext } from "@/lib/auth";
import {
  normalizePaymentRow,
  PAYMENT_BATCH_SELECT_COLUMNS,
  PAYMENT_BUCKET,
  PAYMENT_SELECT_COLUMNS,
  type PaymentBatchRow,
  type PaymentDisplayRow,
  type RawPaymentRow,
} from "@/lib/payments";
import { canViewPayments } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

interface EventOption {
  id: string;
  name: string;
  date: string | null;
}

async function PaymentsContent() {
  const { user, membership, club } = await getSessionClubContext();

  if (!user) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold text-slate-900">Sign in to view payments</h1>
        <p className="text-sm text-slate-600">
          Payment verification is private to each club&apos;s chair and treasurer. Log in
          with your club account to continue.
        </p>
        <Link
          href="/login?next=/payments"
          className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Log in / Sign up
        </Link>
      </div>
    );
  }

  if (!membership || !club) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold text-slate-900">No club yet</h1>
        <p className="text-sm text-slate-600">
          Create a club from the dashboard or accept an invite link from your chair to view
          payment verification.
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

  if (!canViewPayments(membership, club.id)) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Payments · Restricted
        </p>
        <h1 className="text-xl font-semibold text-slate-900">
          Only the chair and treasurer can view payments
        </h1>
        <p className="text-sm text-slate-600">
          Payment claims, screenshots, and bank statement details are restricted to your
          club&apos;s chair and treasurer. Ask them to share what you need.
        </p>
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
  const [eventsRes, batchesRes, paymentsRes] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, date")
      .eq("club_id", club.id)
      .order("date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("payment_batches")
      .select(PAYMENT_BATCH_SELECT_COLUMNS)
      .eq("club_id", club.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("payments")
      .select(PAYMENT_SELECT_COLUMNS)
      .eq("club_id", club.id)
      .order("created_at", { ascending: false })
      .order("line_no", { ascending: true })
      .limit(1000),
  ]);

  const loadError =
    eventsRes.error?.message || batchesRes.error?.message || paymentsRes.error?.message;

  if (loadError) {
    return (
      <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-6">
        <h1 className="text-lg font-semibold text-rose-900">
          Could not load payments
        </h1>
        <p className="text-sm text-rose-800">{loadError}</p>
        <p className="text-xs text-rose-700">
          Make sure you have run{" "}
          <code className="font-mono">supabase/migrations/0004_payments.sql</code> and{" "}
          <code className="font-mono">supabase/migrations/0005_fixes.sql</code> in the
          Supabase SQL editor after the earlier migrations.
        </p>
      </div>
    );
  }

  const events: EventOption[] = ((eventsRes.data ?? []) as {
    id: string;
    name: string;
    date: string | null;
  }[]).map((event) => ({
    id: event.id,
    name: event.name,
    date: event.date,
  }));

  const batches = (batchesRes.data ?? []) as PaymentBatchRow[];
  const batchMap = new Map(batches.map((batch) => [batch.id, batch]));
  const eventMap = new Map(events.map((event) => [event.id, event]));

  const paymentRows = ((paymentsRes.data ?? []) as unknown as RawPaymentRow[]).map(
    (row) => normalizePaymentRow(row)
  );

  const userIds = new Set<string>();
  for (const batch of batches) {
    if (batch.uploaded_by) userIds.add(batch.uploaded_by);
  }
  for (const row of paymentRows) {
    if (row.reviewed_by) userIds.add(row.reviewed_by);
  }

  const profileNames = new Map<string, string>();
  if (userIds.size > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, name, email")
      .in("id", Array.from(userIds));
    for (const profile of (profiles ?? []) as {
      id: string;
      name: string | null;
      email: string | null;
    }[]) {
      const label = profile.name?.trim() || profile.email || "Club member";
      profileNames.set(profile.id, label);
    }
  }

  const screenshotPaths = Array.from(
    new Set(
      paymentRows
        .map((row) => row.screenshot_path)
        .filter((path): path is string => Boolean(path))
    )
  );
  const signedUrls = new Map<string, string>();
  if (screenshotPaths.length > 0) {
    const results = await Promise.all(
      screenshotPaths.map(async (path) => {
        const { data, error } = await supabase.storage
          .from(PAYMENT_BUCKET)
          .createSignedUrl(path, 600);
        return [path, error ? null : data?.signedUrl ?? null] as const;
      })
    );
    for (const [path, url] of results) {
      if (url) signedUrls.set(path, url);
    }
  }

  const displayPayments: PaymentDisplayRow[] = paymentRows.map((row) => {
    const batch = batchMap.get(row.batch_id);
    const event = batch ? eventMap.get(batch.event_id) : undefined;
    return {
      ...row,
      eventName: event?.name ?? "Unknown event",
      batchLabel: batch?.label ?? "",
      uploadedBy: batch?.uploaded_by ?? null,
      uploadedByName:
        (batch?.uploaded_by && profileNames.get(batch.uploaded_by)) || "Former member",
      reviewedByName: row.reviewed_by
        ? profileNames.get(row.reviewed_by) ?? "Club member"
        : null,
      screenshotUrl: row.screenshot_path
        ? signedUrls.get(row.screenshot_path) ?? null
        : null,
    };
  });

  return (
    <PaymentsWorkspace
      clubId={club.id}
      actor={{ userId: membership.userId, name: user.name, role: membership.role }}
      events={events}
      initialPayments={displayPayments}
    />
  );
}

export default function PaymentsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading payments...
        </div>
      }
    >
      <PaymentsContent />
    </Suspense>
  );
}
