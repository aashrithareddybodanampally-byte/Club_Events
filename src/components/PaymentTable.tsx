"use client";

import { useState, type FormEvent } from "react";
import { formatAmount } from "@/lib/money";
import {
  formatDateTime,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_META,
  PAYMENT_STATUS_ORDER,
  type PaymentDisplayRow,
  type PaymentRow,
  type PaymentStatus,
} from "@/lib/payments";

interface PaymentTableProps {
  payments: PaymentDisplayRow[];
  actorId: string;
  onReviewed: (payment: PaymentRow, reviewerName: string) => void;
  onRerunBatch: (batchId: string) => Promise<{ ok: boolean; error?: string }>;
}

export default function PaymentTable({
  payments,
  actorId,
  onReviewed,
  onRerunBatch,
}: PaymentTableProps) {
  const [filter, setFilter] = useState<PaymentStatus | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewStatus, setReviewStatus] = useState<PaymentStatus>("needs_review");
  const [reviewReason, setReviewReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [rerunning, setRerunning] = useState(false);
  const [rerunNotice, setRerunNotice] = useState<string | null>(null);

  const filtered =
    filter === "all" ? payments : payments.filter((p) => p.status === filter);

  const selected = payments.find((p) => p.id === selectedId) ?? null;
  const canReview = Boolean(selected && selected.uploadedBy !== actorId);

  const handleSelect = (payment: PaymentDisplayRow) => {
    setReviewError(null);
    setReviewNotice(null);
    setRerunNotice(null);
    if (selectedId === payment.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(payment.id);
    setReviewStatus(payment.status);
    setReviewReason("");
  };

  const handleReviewSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    const reason = reviewReason.trim();
    if (!reason) {
      setReviewError("Enter a reason for this manual review.");
      return;
    }

    setSaving(true);
    setReviewError(null);
    setReviewNotice(null);
    try {
      const response = await fetch(`/api/payments/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: reviewStatus, reason }),
      });
      const data = (await response.json()) as {
        payment?: PaymentRow;
        reviewerName?: string;
        error?: string;
      };
      if (!response.ok || !data.payment) {
        setReviewError(data.error || "Could not save the manual review.");
        return;
      }
      onReviewed(data.payment, data.reviewerName || "Reviewer");
      setReviewStatus(data.payment.status);
      setReviewReason("");
      setReviewNotice("Manual review saved and logged.");
    } catch {
      setReviewError("Network error while saving the manual review.");
    } finally {
      setSaving(false);
    }
  };

  const handleRerun = async () => {
    if (!selected || rerunning) return;
    setRerunning(true);
    setReviewError(null);
    setRerunNotice(null);
    try {
      const result = await onRerunBatch(selected.batch_id);
      if (!result.ok) {
        setReviewError(result.error || "Could not re-run matching.");
      } else {
        setRerunNotice("Matching re-ran for this batch. Manual reviews were kept.");
      }
    } catch {
      setReviewError("Network error while re-running matching.");
    } finally {
      setRerunning(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilter("all")}
          className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
            filter === "all"
              ? "border-slate-900 bg-slate-900 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          All ({payments.length})
        </button>
        {PAYMENT_STATUS_ORDER.map((status) => {
          const count = payments.filter((p) => p.status === status).length;
          const meta = PAYMENT_STATUS_META[status];
          const active = filter === status;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : meta.dotClass}`}
                aria-hidden="true"
              />
              {meta.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Mobile card list */}
      <div className="space-y-3 md:hidden">
        {filtered.map((payment) => {
          const meta = PAYMENT_STATUS_META[payment.status];
          return (
            <button
              key={payment.id}
              type="button"
              onClick={() => handleSelect(payment)}
              className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">{payment.name}</p>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                  {meta.label}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>
                  <span className="text-slate-400">UTR: </span>
                  <span className="break-all font-mono text-slate-800">{payment.utr}</span>
                </div>
                <div className="text-right tabular-nums">
                  <span className="text-slate-400">Claimed: </span>
                  <span className="font-medium text-slate-900">
                    {formatAmount(payment.amount)}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-600">{payment.reason}</p>
              <p className="mt-1 truncate text-[11px] text-slate-400">
                {payment.eventName} · {payment.batchLabel || "Payment batch"} ·{" "}
                <span className="font-mono">{payment.screenshot_file}</span>
              </p>
            </button>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">UTR</th>
                <th className="px-4 py-3 text-right">Claimed</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((payment) => {
                const meta = PAYMENT_STATUS_META[payment.status];
                const isSelected = selectedId === payment.id;
                return (
                  <tr
                    key={payment.id}
                    onClick={() => handleSelect(payment)}
                    className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                      isSelected ? "bg-slate-50" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{payment.name}</p>
                      <p className="truncate font-mono text-xs text-slate-400">
                        {payment.screenshot_file}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {payment.eventName} · {payment.batchLabel || "Payment batch"}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {payment.utr}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                      {formatAmount(payment.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                        {meta.label}
                      </span>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                      {payment.reason}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {filtered.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          {payments.length === 0
            ? "No payments verified yet. Upload a claims sheet, screenshots, and bank statement CSV above."
            : "No payments match this status filter."}
        </div>
      )}

      {selected && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900">
              Payment details · {selected.name}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Dismiss
            </button>
          </div>

          <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">UTR</dt>
              <dd className="mt-0.5 break-all font-mono text-slate-800">{selected.utr}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Claimed amount</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
                {formatAmount(selected.amount)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Event / batch</dt>
              <dd className="mt-0.5 text-slate-800">
                {selected.eventName} · {selected.batchLabel || "Payment batch"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Uploaded by</dt>
              <dd className="mt-0.5 text-slate-800">{selected.uploadedByName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Screenshot</dt>
              <dd className="mt-0.5">
                {selected.screenshotUrl ? (
                  <a
                    href={selected.screenshotUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-slate-900 underline underline-offset-2"
                  >
                    Open screenshot
                  </a>
                ) : (
                  <span className="text-slate-500">No preview available</span>
                )}
                <span className="mt-0.5 block break-all font-mono text-[11px] text-slate-500">
                  {selected.screenshot_file}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Manual review</dt>
              <dd className="mt-0.5 text-slate-800">
                {selected.reviewed_at
                  ? `${selected.reviewedByName || "Reviewer"} · ${formatDateTime(selected.reviewed_at)}`
                  : "Not manually reviewed yet"}
              </dd>
            </div>
          </dl>

          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-xs">
            <p className="font-medium text-slate-700">Screenshot OCR</p>
            <p className="mt-1 text-slate-600">
              {selected.ocr_readable ? "Readable" : "Unreadable"}
              {selected.ocr_confidence !== null
                ? ` · confidence ${Math.round(selected.ocr_confidence)}%`
                : ""}
              {" · "}
              OCR UTR:{" "}
              <span className="font-mono text-slate-800">{selected.ocr_utr || "—"}</span>
              {" · "}
              OCR amount:{" "}
              <span className="tabular-nums text-slate-800">
                {selected.ocr_amount ? formatAmount(selected.ocr_amount) : "—"}
              </span>
            </p>
            {selected.ocr_note && (
              <p className="mt-1 text-amber-800">{selected.ocr_note}</p>
            )}
            <p className="mt-2 text-slate-600">
              <span className="font-medium text-slate-700">Current result:</span>{" "}
              {selected.reason}
            </p>
          </div>

          {canReview ? (
            <form
              onSubmit={handleReviewSubmit}
              className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-3"
            >
              <div>
                <p className="text-sm font-medium text-slate-900">Manual review</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  A reason is required. Your name, the status change, and the reason are logged.
                </p>
              </div>

              <div>
                <label
                  htmlFor="review-status"
                  className="block text-xs font-medium text-slate-700"
                >
                  Final status
                </label>
                <select
                  id="review-status"
                  value={reviewStatus}
                  disabled={saving}
                  onChange={(e) => setReviewStatus(e.target.value as PaymentStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 sm:max-w-xs"
                >
                  {PAYMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {PAYMENT_STATUS_META[status].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="review-reason"
                  className="block text-xs font-medium text-slate-700"
                >
                  Reason (required)
                </label>
                <textarea
                  id="review-reason"
                  rows={3}
                  maxLength={1000}
                  disabled={saving}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Explain why this payment's status is being changed..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={saving || !reviewReason.trim()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save manual review"}
              </button>
            </form>
          ) : (
            <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              You uploaded this batch, so another chair or treasurer must review these claims.
              Nobody can review their own claim.
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={rerunning || saving}
              onClick={handleRerun}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {rerunning ? "Re-running matching..." : "Re-run matching for this batch"}
            </button>
            <p className="text-[11px] text-slate-500">
              Re-running matching updates unreviewed claims only; manual reviews are kept.
            </p>
          </div>

          {reviewError && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {reviewError}
            </p>
          )}
          {reviewNotice && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
            >
              {reviewNotice}
            </p>
          )}
          {rerunNotice && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
            >
              {rerunNotice}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
