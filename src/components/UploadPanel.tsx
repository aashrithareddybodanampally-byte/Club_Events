"use client";

import { useState } from "react";

interface UploadPanelProps {
  batchName: string;
  eventName: string;
  statementRows: number;
}

export default function UploadPanel({
  batchName,
  eventName,
  statementRows,
}: UploadPanelProps) {
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [screenshotCount, setScreenshotCount] = useState<number>(0);
  const [statementName, setStatementName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handlePreviewMatch = () => {
    setNotice(
      "Sample mode: real Excel/CSV parsing, OCR, and bank-statement matching will be connected in Phase 4b."
    );
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Upload batch files</h2>
          <p className="text-xs text-slate-500">
            Showing {batchName} · {eventName} · {statementRows} statement rows loaded (mock)
          </p>
        </div>
        <span className="inline-flex w-fit items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          UI preview only
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">1. Claims Excel sheet</span>
          <span className="mt-1 text-xs text-slate-500">
            Columns: name, utr, amount, screenshot_file
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {sheetName ?? "Choose .xlsx or .csv file"}
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            onChange={(e) => {
              setSheetName(e.target.files?.[0]?.name ?? null);
              setNotice(null);
            }}
          />
        </label>

        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">2. Payment screenshots</span>
          <span className="mt-1 text-xs text-slate-500">
            Select UPI receipt images for OCR matching
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {screenshotCount > 0
              ? `${screenshotCount} image${screenshotCount === 1 ? "" : "s"} selected`
              : "Choose PNG or JPG images"}
          </span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              setScreenshotCount(e.target.files?.length ?? 0);
              setNotice(null);
            }}
          />
        </label>

        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">3. Bank statement CSV</span>
          <span className="mt-1 text-xs text-slate-500">
            Columns: utr, amount, date (source of truth)
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {statementName ?? "Choose bank statement .csv"}
          </span>
          <input
            type="file"
            accept=".csv"
            className="sr-only"
            onChange={(e) => {
              setStatementName(e.target.files?.[0]?.name ?? null);
              setNotice(null);
            }}
          />
        </label>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          No files are uploaded or parsed yet in Phase 2.
        </p>
        <button
          type="button"
          onClick={handlePreviewMatch}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 sm:w-auto"
        >
          Run sample verification
        </button>
      </div>

      {notice && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {notice}
        </p>
      )}
    </section>
  );
}
