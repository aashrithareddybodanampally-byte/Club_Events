import PaymentTable from "@/components/PaymentTable";
import UploadPanel from "@/components/UploadPanel";
import { INITIAL_PAYMENTS, SAMPLE_STATEMENT_SUMMARY } from "@/lib/mock";

export default function PaymentsPage() {
  const total = INITIAL_PAYMENTS.length;
  const verified = INITIAL_PAYMENTS.filter((p) => p.status === "verified").length;
  const needsReview = INITIAL_PAYMENTS.filter((p) => p.status === "needs_review").length;
  const issues = INITIAL_PAYMENTS.filter(
    (p) =>
      p.status === "not_found" ||
      p.status === "amount_mismatch" ||
      p.status === "duplicate"
  ).length;

  const summaryCards = [
    { label: "Total claims", value: total, note: "In sample batch" },
    { label: "Verified", value: verified, note: "Matched statement" },
    { label: "Needs review", value: needsReview, note: "Unclear OCR" },
    { label: "Discrepancies", value: issues, note: "Missing, mismatch, or duplicate" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Payments · Chair &amp; treasurer view (sample)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Payment verification
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Compare claimed UPI payments against the exported bank statement CSV.
          Role restrictions, OCR, and matching rules will be added in Phases 3a and 4b.
        </p>
      </header>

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
        batchName={SAMPLE_STATEMENT_SUMMARY.batchName}
        eventName={SAMPLE_STATEMENT_SUMMARY.eventName}
        statementRows={SAMPLE_STATEMENT_SUMMARY.statementRows}
      />

      <div className="space-y-2">
        <h2 className="text-base font-semibold text-slate-900">
          Verification results
        </h2>
        <PaymentTable payments={INITIAL_PAYMENTS} />
      </div>
    </div>
  );
}
