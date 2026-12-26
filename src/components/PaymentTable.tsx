"use client";

import { useState } from "react";
import {
  formatCurrency,
  PAYMENT_STATUS_META,
  PAYMENT_STATUS_ORDER,
  type PaymentRecord,
  type PaymentStatus,
} from "@/lib/mock";

interface PaymentTableProps {
  payments: PaymentRecord[];
}

export default function PaymentTable({ payments }: PaymentTableProps) {
  const [filter, setFilter] = useState<PaymentStatus | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered =
    filter === "all" ? payments : payments.filter((p) => p.status === filter);

  const selected = payments.find((p) => p.id === selectedId) ?? null;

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
              onClick={() =>
                setSelectedId(selectedId === payment.id ? null : payment.id)
              }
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
                  <span className="font-mono break-all text-slate-800">{payment.utr}</span>
                </div>
                <div className="text-right tabular-nums">
                  <span className="text-slate-400">Claimed: </span>
                  <span className="font-medium text-slate-900">
                    {formatCurrency(payment.amount)}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-600">{payment.reason}</p>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                Screenshot: {payment.screenshotFile}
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
                <th className="px-4 py-3 text-right">Statement</th>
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
                    onClick={() => setSelectedId(isSelected ? null : payment.id)}
                    className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                      isSelected ? "bg-slate-50" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{payment.name}</p>
                      <p className="font-mono text-xs text-slate-400">
                        {payment.screenshotFile}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {payment.utr}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-900">
                      {formatCurrency(payment.amount)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {payment.statementAmount === null
                        ? "—"
                        : formatCurrency(payment.statementAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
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
          No sample payments match this status filter.
        </div>
      )}

      {selected && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900">
              Review note · {selected.name}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-600">{selected.reason}</p>
          <p className="mt-2 text-xs text-slate-500">
            Screenshot file: <span className="font-mono text-slate-700">{selected.screenshotFile}</span>
            {selected.reviewedBy ? ` · Reviewed by ${selected.reviewedBy}` : " · Not manually reviewed yet"}
          </p>
          <p className="mt-2 text-[11px] text-slate-500">
            Manual status override with a logged reason will be enabled in Phase 4b.
          </p>
        </div>
      )}
    </section>
  );
}
