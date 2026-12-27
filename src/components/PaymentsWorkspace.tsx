"use client";

import Link from "next/link";
import { useState } from "react";
import PaymentTable from "@/components/PaymentTable";
import UploadPanel from "@/components/UploadPanel";
import {
  mergePaymentRows,
  PAYMENT_BUCKET,
  type PaymentBatchRow,
  type PaymentDisplayRow,
  type PaymentRow,
} from "@/lib/payments";
import type { Role } from "@/lib/permissions";
import { createBrowserSupabaseClient } from "@/lib/supabase";

interface PaymentsWorkspaceProps {
  clubId: string;
  actor: { userId: string; name: string; role: Role };
  events: { id: string; name: string; date: string | null }[];
  initialPayments: PaymentDisplayRow[];
}

async function createScreenshotUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((path) => Boolean(path))));
  if (unique.length === 0) return {};

  try {
    const supabase = createBrowserSupabaseClient();
    const entries = await Promise.all(
      unique.map(async (path) => {
        const { data, error } = await supabase.storage
          .from(PAYMENT_BUCKET)
          .createSignedUrl(path, 600);
        return [path, error ? null : data?.signedUrl ?? null] as const;
      })
    );
    const result: Record<string, string> = {};
    for (const [path, url] of entries) {
      if (url) result[path] = url;
    }
    return result;
  } catch {
    return {};
  }
}

export default function PaymentsWorkspace({
  clubId,
  actor,
  events,
  initialPayments,
}: PaymentsWorkspaceProps) {
  const [payments, setPayments] = useState<PaymentDisplayRow[]>(initialPayments);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);

  const handleBatchCompleted = async (batch: PaymentBatchRow, rows: PaymentRow[]) => {
    const paths = rows
      .map((row) => row.screenshot_path)
      .filter((path): path is string => Boolean(path));
    const signedUrls = await createScreenshotUrls(paths);
    const event = events.find((ev) => ev.id === batch.event_id);
    const displayRows: PaymentDisplayRow[] = rows.map((row) => ({
      ...row,
      eventName: event?.name ?? "Event",
      batchLabel: batch.label,
      uploadedBy: batch.uploaded_by ?? actor.userId,
      uploadedByName: actor.name,
      reviewedByName:
        row.reviewed_by && row.reviewed_by === actor.userId ? actor.name : null,
      screenshotUrl: row.screenshot_path ? signedUrls[row.screenshot_path] ?? null : null,
    }));

    setPayments((prev) => {
      const existing = new Set(prev.map((row) => row.id));
      const fresh = displayRows.filter((row) => !existing.has(row.id));
      return [...fresh, ...prev];
    });
    setBatchNotice(
      `Added ${rows.length} claim${rows.length === 1 ? "" : "s"} from ${event?.name ?? "the selected event"}.`
    );
  };

  const handleReviewed = (payment: PaymentRow, reviewerName: string) => {
    setPayments((prev) =>
      prev.map((row) =>
        row.id === payment.id
          ? { ...row, ...payment, reviewedByName: reviewerName }
          : row
      )
    );
  };

  const handleRerunBatch = async (
    batchId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const response = await fetch("/api/payments/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId }),
      });
      const data = (await response.json()) as {
        payments?: PaymentRow[];
        error?: string;
      };
      if (!response.ok || !data.payments) {
        return { ok: false, error: data.error || "Could not re-run matching." };
      }
      setPayments((prev) => mergePaymentRows(prev, data.payments!));
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error while re-running matching." };
    }
  };

  const total = payments.length;
  const verified = payments.filter((p) => p.status === "verified").length;
  const needsReview = payments.filter((p) => p.status === "needs_review").length;
  const discrepancies = payments.filter(
    (p) =>
      p.status === "not_found" ||
      p.status === "amount_mismatch" ||
      p.status === "duplicate"
  ).length;

  const summaryCards = [
    { label: "Total claims", value: total, note: "Across saved payment batches" },
    { label: "Verified", value: verified, note: "UTR + amount match the statement" },
    { label: "Needs review", value: needsReview, note: "Unclear or conflicting OCR" },
    { label: "Discrepancies", value: discrepancies, note: "Missing, mismatch, or duplicate" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Payments · Chair &amp; treasurer view
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Payment verification
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload a claims sheet, payment screenshots, and the exported bank statement CSV.
          OCR and matching flag anything that needs a human decision, and the statement is
          the source of truth.
        </p>
      </header>

      {events.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          No events exist yet. Create an event from the{" "}
          <Link href="/tasks" className="font-semibold underline underline-offset-2">
            Tasks page
          </Link>{" "}
          before uploading a payment batch.
        </p>
      )}

      {batchNotice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {batchNotice}
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </section>

      <UploadPanel
        clubId={clubId}
        events={events}
        onCompleted={handleBatchCompleted}
      />

      <div className="space-y-2">
        <h2 className="text-base font-semibold text-slate-900">
          Verification results
        </h2>
        <PaymentTable
          payments={payments}
          actorId={actor.userId}
          onReviewed={handleReviewed}
          onRerunBatch={handleRerunBatch}
        />
      </div>
    </div>
  );
}
