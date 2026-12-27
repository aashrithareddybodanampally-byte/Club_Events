"use client";

import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { formatAmount } from "@/lib/money";
import {
  createOcrSession,
  extractOcrSummary,
  sha256Hex,
  type OcrSession,
  type OcrSummary,
} from "@/lib/ocr";
import {
  ALLOWED_SCREENSHOT_MIME_TYPES,
  makeStoragePath,
  MAX_PAYMENT_FILE_BYTES,
  mergePaymentRows,
  PAYMENT_BUCKET,
  type PaymentBatchRow,
  type PaymentRow,
} from "@/lib/payments";
import {
  guessStatementColumns,
  mapStatementRows,
  parseClaimsFile,
  parseStatementCsv,
  type ParsedClaim,
  type StatementColumnMapping,
  type StatementCsvPreview,
} from "@/lib/parse";
import { createBrowserSupabaseClient } from "@/lib/supabase";

interface UploadPanelProps {
  clubId: string;
  events: { id: string; name: string; date: string | null }[];
  onCompleted: (batch: PaymentBatchRow, payments: PaymentRow[]) => Promise<void> | void;
}

interface ResolvedScreenshots {
  matches: Map<number, File>;
  missing: string[];
  ambiguous: string[];
  extra: File[];
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

function resolveScreenshots(claims: ParsedClaim[], files: File[]): ResolvedScreenshots {
  const byExact = new Map<string, File[]>();
  const byBase = new Map<string, File[]>();
  for (const file of files) {
    const exact = normalizeName(file.name);
    const base = normalizeName(baseName(file.name));
    byExact.set(exact, [...(byExact.get(exact) ?? []), file]);
    byBase.set(base, [...(byBase.get(base) ?? []), file]);
  }

  const matches = new Map<number, File>();
  const missing: string[] = [];
  const ambiguous: string[] = [];
  const used = new Set<File>();

  claims.forEach((claim, index) => {
    const exact = normalizeName(claim.screenshotFile);
    const base = normalizeName(baseName(claim.screenshotFile));
    const candidates =
      byExact.get(exact) ??
      byExact.get(base) ??
      byBase.get(base) ??
      byBase.get(exact) ??
      [];

    if (candidates.length === 1) {
      matches.set(index, candidates[0]);
      used.add(candidates[0]);
    } else if (candidates.length > 1) {
      ambiguous.push(claim.screenshotFile);
    } else {
      missing.push(claim.screenshotFile);
    }
  });

  const extra = files.filter((file) => !used.has(file));
  return { matches, missing, ambiguous, extra };
}

function screenshotContentType(file: File): string | null {
  if ((ALLOWED_SCREENSHOT_MIME_TYPES as readonly string[]).includes(file.type)) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

function sheetContentType(file: File): string {
  return file.name.toLowerCase().endsWith(".csv")
    ? "text/csv"
    : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
}

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function UploadPanel({
  clubId,
  events,
  onCompleted,
}: UploadPanelProps) {
  const [eventId, setEventId] = useState(events[0]?.id ?? "");
  const [label, setLabel] = useState("");

  const [sheetFile, setSheetFile] = useState<File | null>(null);
  const [claims, setClaims] = useState<ParsedClaim[] | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetParsing, setSheetParsing] = useState(false);

  const [screenshotFiles, setScreenshotFiles] = useState<File[]>([]);

  const [statementFile, setStatementFile] = useState<File | null>(null);
  const [statementPreview, setStatementPreview] = useState<StatementCsvPreview | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<StatementColumnMapping>({
    utr: null,
    amount: null,
    date: null,
  });

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const screenshotsInputRef = useRef<HTMLInputElement | null>(null);
  const statementInputRef = useRef<HTMLInputElement | null>(null);

  const mappedStatement = useMemo(() => {
    if (!statementPreview) return null;
    return mapStatementRows(statementPreview, mapping);
  }, [statementPreview, mapping]);

  const resolvedScreenshots = useMemo(() => {
    if (!claims || screenshotFiles.length === 0) return null;
    return resolveScreenshots(claims, screenshotFiles);
  }, [claims, screenshotFiles]);

  const handleSheetChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSheetFile(file);
    setClaims(null);
    setSheetError(null);
    setError(null);
    setNotice(null);
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".csv")) {
      setSheetError("Claims sheet must be an .xlsx or .csv file.");
      return;
    }
    if (file.size > MAX_PAYMENT_FILE_BYTES) {
      setSheetError("Claims sheet must be 5 MB or smaller.");
      return;
    }

    setSheetParsing(true);
    try {
      const parsed = await parseClaimsFile(file);
      setClaims(parsed);
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : "Could not read the claims sheet."
      );
    } finally {
      setSheetParsing(false);
    }
  };

  const handleScreenshotsChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    setScreenshotFiles(files);
    setError(null);
    setNotice(null);
  };

  const handleStatementChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setStatementFile(file);
    setStatementPreview(null);
    setStatementError(null);
    setMapping({ utr: null, amount: null, date: null });
    setError(null);
    setNotice(null);
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setStatementError("Bank statement must be a .csv file.");
      return;
    }
    if (file.size > MAX_PAYMENT_FILE_BYTES) {
      setStatementError("Bank statement CSV must be 5 MB or smaller.");
      return;
    }

    try {
      const preview = parseStatementCsv(await file.text());
      setStatementPreview(preview);
      setMapping(guessStatementColumns(preview.headers));
    } catch (err) {
      setStatementError(
        err instanceof Error ? err.message : "Could not read the bank statement CSV."
      );
    }
  };

  const handleMappingChange = (field: keyof StatementColumnMapping, rawValue: string) => {
    const value = rawValue === "" ? null : Number(rawValue);
    setMapping((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const resetFileInputs = () => {
    if (sheetInputRef.current) sheetInputRef.current.value = "";
    if (screenshotsInputRef.current) screenshotsInputRef.current.value = "";
    if (statementInputRef.current) statementInputRef.current.value = "";
  };

  const handleRun = async () => {
    if (running) return;
    setError(null);
    setNotice(null);

    if (!eventId) {
      setError("Choose the event this payment batch belongs to.");
      return;
    }
    if (!sheetFile) {
      setError("Choose the claims sheet (.xlsx or .csv).");
      return;
    }
    if (sheetError) {
      setError(sheetError);
      return;
    }
    if (sheetParsing || !claims || claims.length === 0) {
      setError(claims ? "The claims sheet has no payment rows." : "Wait for the claims sheet to finish parsing.");
      return;
    }
    if (screenshotFiles.length === 0) {
      setError("Choose the payment screenshots listed in the sheet.");
      return;
    }
    if (!statementFile) {
      setError("Choose the bank statement CSV.");
      return;
    }
    if (statementError) {
      setError(statementError);
      return;
    }
    if (!statementPreview) {
      setError("The bank statement CSV has not been read yet.");
      return;
    }
    if (!mappedStatement) {
      setError("Map the bank statement columns to UTR, amount, and date.");
      return;
    }
    if (mappedStatement.errors.length > 0) {
      setError(mappedStatement.errors[0].message);
      return;
    }
    if (mappedStatement.rows.length === 0) {
      setError("The bank statement CSV has no data rows.");
      return;
    }

    const contentTypes = new Map<File, string>();
    for (const file of screenshotFiles) {
      const contentType = screenshotContentType(file);
      if (!contentType) {
        setError(`Screenshot "${file.name}" must be a PNG, JPG, or WEBP image.`);
        return;
      }
      if (file.size > MAX_PAYMENT_FILE_BYTES) {
        setError(`Screenshot "${file.name}" must be 5 MB or smaller.`);
        return;
      }
      contentTypes.set(file, contentType);
    }

    const resolved = resolveScreenshots(claims, screenshotFiles);
    if (resolved.missing.length > 0) {
      const names = Array.from(new Set(resolved.missing)).join(", ");
      setError(`Missing screenshot file${resolved.missing.length === 1 ? "" : "s"} for: ${names}.`);
      return;
    }
    if (resolved.ambiguous.length > 0) {
      const names = Array.from(new Set(resolved.ambiguous)).join(", ");
      setError(`More than one selected screenshot matches: ${names}. Keep screenshot file names unique.`);
      return;
    }

    setRunning(true);
    setProgress("Hashing screenshots...");

    const uploadedPaths: string[] = [];
    let batchSaved = false;
    let supabase: ReturnType<typeof createBrowserSupabaseClient> | null = null;

    try {
      const client = createBrowserSupabaseClient();
      supabase = client;
      const hashes = new Map<File, string>();
      for (const file of screenshotFiles) {
        const buffer = await file.arrayBuffer();
        hashes.set(file, await sha256Hex(buffer));
      }

      const ocrSummaries = new Map<number, OcrSummary>();
      let ocrSession: OcrSession | null = null;
      let ocrInitError: string | null = null;
      try {
        setProgress("Starting screenshot OCR...");
        ocrSession = await createOcrSession();
      } catch (err) {
        ocrInitError =
          err instanceof Error ? err.message : "OCR could not be started in this browser.";
      }

      try {
        for (let i = 0; i < claims.length; i += 1) {
          const claim = claims[i];
          const file = resolved.matches.get(i)!;
          setProgress(
            `Reading screenshot ${i + 1} of ${claims.length}: ${claim.screenshotFile}`
          );
          if (!ocrSession) {
            ocrSummaries.set(
              i,
              extractOcrSummary(
                {
                  text: "",
                  confidence: null,
                  error: ocrInitError ?? "OCR is unavailable.",
                },
                { utr: claim.utr, amount: claim.amount }
              )
            );
            continue;
          }
          const raw = await ocrSession.recognize(file);
          ocrSummaries.set(
            i,
            extractOcrSummary(raw, { utr: claim.utr, amount: claim.amount })
          );
        }
      } finally {
        if (ocrSession) await ocrSession.terminate();
      }

      setProgress("Uploading files to private storage...");
      const folder = randomId();
      const sheetPath = makeStoragePath(clubId, folder, "sheet", 0, sheetFile.name);

      const uploadFile = async (path: string, file: File, contentType: string) => {
        const { error: uploadError } = await client.storage
          .from(PAYMENT_BUCKET)
          .upload(path, file, { contentType, upsert: false });
        if (uploadError) {
          throw new Error(`Could not upload ${file.name}: ${uploadError.message}`);
        }
        uploadedPaths.push(path);
      };

      await uploadFile(sheetPath, sheetFile, sheetContentType(sheetFile));

      const screenshotPaths = new Map<number, string>();
      for (let i = 0; i < claims.length; i += 1) {
        const file = resolved.matches.get(i)!;
        const path = makeStoragePath(clubId, folder, "screenshot", i, file.name);
        await uploadFile(path, file, contentTypes.get(file)!);
        screenshotPaths.set(i, path);
      }

      const payloadClaims = claims.map((claim, index) => {
        const file = resolved.matches.get(index)!;
        const ocr = ocrSummaries.get(index)!;
        return {
          name: claim.name,
          utr: claim.utr,
          amount: claim.amount,
          screenshotFile: claim.screenshotFile,
          screenshotPath: screenshotPaths.get(index)!,
          screenshotHash: hashes.get(file)!,
          ocrReadable: ocr.readable,
          ocrUtr: ocr.utr,
          ocrAmount: ocr.amount,
          ocrConfidence: ocr.confidence,
          ocrNote: ocr.note,
        };
      });

      setProgress("Saving payment batch...");
      const batchResponse = await fetch("/api/payments/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          label: label.trim(),
          sheetPath,
          claims: payloadClaims,
          statementRows: mappedStatement.rows,
        }),
      });

      const batchData = (await batchResponse.json()) as {
        batch?: PaymentBatchRow;
        payments?: PaymentRow[];
        error?: string;
      };

      if (!batchResponse.ok || !batchData.batch || !batchData.payments) {
        throw new Error(batchData.error || "Could not save the payment batch.");
      }

      batchSaved = true;
      const createdBatch = batchData.batch;
      const createdPayments = batchData.payments;

      setProgress("Matching against the bank statement...");
      let finalPayments = createdPayments;
      let matchWarning: string | null = null;
      try {
        const matchResponse = await fetch("/api/payments/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ batchId: createdBatch.id }),
        });
        const matchData = (await matchResponse.json()) as {
          payments?: PaymentRow[];
          error?: string;
        };
        if (!matchResponse.ok || !matchData.payments) {
          matchWarning = matchData.error || "Matching request failed.";
        } else {
          finalPayments = mergePaymentRows(createdPayments, matchData.payments);
        }
      } catch {
        matchWarning = "Network error while matching.";
      }

      await onCompleted(createdBatch, finalPayments);

      setSheetFile(null);
      setClaims(null);
      setSheetError(null);
      setScreenshotFiles([]);
      setStatementFile(null);
      setStatementPreview(null);
      setStatementError(null);
      setMapping({ utr: null, amount: null, date: null });
      setLabel("");
      resetFileInputs();

      if (matchWarning) {
        setError(
          `Batch uploaded, but matching failed: ${matchWarning} Use "Re-run matching" on the results.`
        );
      } else {
        setNotice(
          `Saved ${finalPayments.length} claim${finalPayments.length === 1 ? "" : "s"} and ran matching.`
        );
      }
    } catch (err) {
      if (!batchSaved && supabase && uploadedPaths.length > 0) {
        await supabase.storage.from(PAYMENT_BUCKET).remove(uploadedPaths);
      }
      setError(err instanceof Error ? err.message : "Could not verify this batch.");
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const mappedErrorCount = mappedStatement?.errors.length ?? 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Upload batch files</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Files go to private storage. The bank statement CSV is parsed in your browser;
            only its UTR, amount, and date are saved.
          </p>
        </div>
        <span className="inline-flex w-fit items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          Chair &amp; treasurer only
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="payment-event" className="block text-xs font-medium text-slate-700">
            Event
          </label>
          <select
            id="payment-event"
            value={eventId}
            disabled={running || events.length === 0}
            onChange={(e) => setEventId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          >
            {events.length === 0 ? (
              <option value="">No events yet — create one first</option>
            ) : (
              events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                  {event.date ? ` (${event.date})` : ""}
                </option>
              ))
            )}
          </select>
        </div>
        <div>
          <label htmlFor="payment-label" className="block text-xs font-medium text-slate-700">
            Batch label (optional)
          </label>
          <input
            id="payment-label"
            type="text"
            maxLength={120}
            disabled={running}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Early-bird batch 1"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">1. Claims sheet</span>
          <span className="mt-1 text-xs text-slate-500">
            Columns: name, utr, amount, screenshot_file
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {sheetParsing
              ? "Parsing..."
              : sheetFile
                ? sheetFile.name
                : "Choose .xlsx or .csv file"}
          </span>
          <span className="mt-1 text-[11px] text-slate-500">
            {sheetError
              ? sheetError
              : claims
                ? `${claims.length} claim row${claims.length === 1 ? "" : "s"} parsed`
                : "Read in the browser, up to 5 MB"}
          </span>
          <input
            ref={sheetInputRef}
            type="file"
            accept=".xlsx,.csv"
            disabled={running}
            className="sr-only"
            onChange={handleSheetChange}
          />
        </label>

        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">2. Payment screenshots</span>
          <span className="mt-1 text-xs text-slate-500">
            File names must match the screenshot_file column
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {screenshotFiles.length > 0
              ? `${screenshotFiles.length} image${screenshotFiles.length === 1 ? "" : "s"} selected`
              : "Choose PNG, JPG, or WEBP images"}
          </span>
          <span className="mt-1 text-[11px] text-slate-500">
            {resolvedScreenshots
              ? resolvedScreenshots.missing.length > 0
                ? `${resolvedScreenshots.missing.length} claim screenshot${resolvedScreenshots.missing.length === 1 ? "" : "s"} still missing`
                : resolvedScreenshots.ambiguous.length > 0
                  ? "Duplicate file names selected"
                  : resolvedScreenshots.extra.length > 0
                    ? `${resolvedScreenshots.extra.length} extra image${resolvedScreenshots.extra.length === 1 ? "" : "s"} not used`
                    : "All claims have a matching screenshot"
              : "Up to 5 MB per image"}
          </span>
          <input
            ref={screenshotsInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            multiple
            disabled={running}
            className="sr-only"
            onChange={handleScreenshotsChange}
          />
        </label>

        <label className="flex cursor-pointer flex-col rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 transition-colors hover:border-slate-400 hover:bg-slate-100/70">
          <span className="text-sm font-semibold text-slate-900">3. Bank statement CSV</span>
          <span className="mt-1 text-xs text-slate-500">
            Source of truth for UTR, amount, and date
          </span>
          <span className="mt-3 truncate text-xs font-medium text-slate-700">
            {statementFile ? statementFile.name : "Choose bank statement .csv"}
          </span>
          <span className="mt-1 text-[11px] text-slate-500">
            {statementError
              ? statementError
              : statementPreview
                ? `${statementPreview.rows.length} data row${statementPreview.rows.length === 1 ? "" : "s"} found`
                : "Parsed in browser, up to 5 MB"}
          </span>
          <input
            ref={statementInputRef}
            type="file"
            accept=".csv,text/csv"
            disabled={running}
            className="sr-only"
            onChange={handleStatementChange}
          />
        </label>
      </div>

      {claims && claims.length > 0 && !sheetError && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <p className="text-xs font-medium text-slate-700">
            Claims preview ({claims.length})
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="py-1 pr-3">Name</th>
                  <th className="py-1 pr-3">UTR</th>
                  <th className="py-1 pr-3 text-right">Amount</th>
                  <th className="py-1">Screenshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {claims.slice(0, 5).map((claim) => (
                  <tr key={`${claim.rowNumber}-${claim.utr}`}>
                    <td className="py-1.5 pr-3 text-slate-800">{claim.name}</td>
                    <td className="py-1.5 pr-3 font-mono text-slate-700">{claim.utr}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums text-slate-800">
                      {formatAmount(claim.amount)}
                    </td>
                    <td className="py-1.5 font-mono text-[11px] text-slate-500">
                      {claim.screenshotFile}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {claims.length > 5 && (
            <p className="mt-1 text-[11px] text-slate-500">
              Showing the first 5 of {claims.length} rows.
            </p>
          )}
        </div>
      )}

      {statementPreview && !statementError && (
        <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div>
            <p className="text-xs font-medium text-slate-700">
              Match statement columns
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Headers were guessed from the CSV. Change the columns below if needed.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                ["utr", "UTR column"],
                ["amount", "Amount column"],
                ["date", "Date received column"],
              ] as const
            ).map(([field, fieldLabel]) => (
              <div key={field}>
                <label
                  htmlFor={`statement-${field}`}
                  className="block text-[11px] font-medium text-slate-600"
                >
                  {fieldLabel}
                </label>
                <select
                  id={`statement-${field}`}
                  value={mapping[field] ?? ""}
                  disabled={running}
                  onChange={(e) => handleMappingChange(field, e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="">Select column...</option>
                  {statementPreview.headers.map((header, index) => (
                    <option key={`${field}-${index}`} value={index}>
                      {header || `Column ${index + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {mappedStatement && mappedErrorCount > 0 && (
            <ul className="space-y-0.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
              {mappedStatement.errors.slice(0, 4).map((err, index) => (
                <li key={`${err.rowNumber}-${index}`}>{err.message}</li>
              ))}
              {mappedErrorCount > 4 && (
                <li>+{mappedErrorCount - 4} more issue{mappedErrorCount - 4 === 1 ? "" : "s"}</li>
              )}
            </ul>
          )}

          {mappedStatement && mappedErrorCount === 0 && (
            <div>
              <p className="text-[11px] text-slate-600">
                {mappedStatement.rows.length} valid statement row
                {mappedStatement.rows.length === 1 ? "" : "s"} will be saved (UTR, amount, date only).
              </p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-500">
                    <tr>
                      <th className="py-1 pr-3">UTR</th>
                      <th className="py-1 pr-3 text-right">Amount</th>
                      <th className="py-1">Date received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {mappedStatement.rows.slice(0, 5).map((row) => (
                      <tr key={`${row.utr}-${row.date}`}>
                        <td className="py-1.5 pr-3 font-mono text-slate-700">{row.utr}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums text-slate-800">
                          {formatAmount(row.amount)}
                        </td>
                        <td className="py-1.5 tabular-nums text-slate-700">{row.date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {mappedStatement.rows.length > 5 && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Showing the first 5 of {mappedStatement.rows.length} rows.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          OCR runs in your browser with Tesseract.js. OCR helps catch mismatches, but only a
          matching UTR and amount in the saved bank statement can mark a payment verified.
        </p>
        <button
          type="button"
          onClick={handleRun}
          disabled={running}
          className="shrink-0 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {running ? "Verifying..." : "Upload and verify batch"}
        </button>
      </div>

      {progress && (
        <p
          role="status"
          aria-live="polite"
          className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
        >
          {progress}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          {error}
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {notice}
        </p>
      )}
    </section>
  );
}
