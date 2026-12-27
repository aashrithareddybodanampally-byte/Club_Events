import Papa from "papaparse";
import { cleanUtr, normalizeAmount } from "@/lib/money";

export interface ParsedClaim {
  rowNumber: number;
  name: string;
  utr: string;
  amount: string;
  screenshotFile: string;
}

export interface StatementCsvPreview {
  headers: string[];
  rows: string[][];
}

export interface StatementColumnMapping {
  utr: number | null;
  amount: number | null;
  date: number | null;
}

export interface StatementRowInput {
  utr: string;
  amount: string;
  date: string;
}

export interface StatementRowError {
  rowNumber: number;
  message: string;
}

export interface MappedStatementRows {
  rows: StatementRowInput[];
  errors: StatementRowError[];
}

export const REQUIRED_CLAIM_COLUMNS = [
  "name",
  "utr",
  "amount",
  "screenshot_file",
] as const;

const MAX_ROWS = 2000;

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function isBlankRow(cells: string[]): boolean {
  return cells.every((cell) => cell.trim() === "");
}

function parseClaimRows(rawRows: string[][]): ParsedClaim[] {
  if (rawRows.length === 0) {
    throw new Error("The claims sheet is empty.");
  }

  const headerRow = rawRows[0].map(normalizeHeader);
  const columnIndex = new Map<string, number>();
  headerRow.forEach((header, index) => {
    if (header && !columnIndex.has(header)) columnIndex.set(header, index);
  });

  const missing = REQUIRED_CLAIM_COLUMNS.filter((column) => !columnIndex.has(column));
  if (missing.length > 0) {
    throw new Error(
      `Claims sheet is missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}. Required columns are name, utr, amount, screenshot_file.`
    );
  }

  const claims: ParsedClaim[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rawRows.length; i += 1) {
    const cells = rawRows[i];
    if (isBlankRow(cells)) continue;

    const rowNumber = i + 1;
    const name = (cells[columnIndex.get("name")!] ?? "").trim();
    const utr = cleanUtr(cells[columnIndex.get("utr")!] ?? "");
    const amount = normalizeAmount(cells[columnIndex.get("amount")!] ?? "");
    const screenshotFile = (cells[columnIndex.get("screenshot_file")!] ?? "").trim();

    if (!name) errors.push(`Row ${rowNumber}: name is required.`);
    if (!utr) errors.push(`Row ${rowNumber}: utr is required.`);
    if (!amount) {
      errors.push(
        `Row ${rowNumber}: amount "${(cells[columnIndex.get("amount")!] ?? "").trim()}" is not a valid amount (up to 2 decimals).`
      );
    }
    if (!screenshotFile) {
      errors.push(`Row ${rowNumber}: screenshot_file is required.`);
    }

    if (!name || !utr || !amount || !screenshotFile) continue;

    claims.push({
      rowNumber,
      name: name.slice(0, 120),
      utr: utr.slice(0, 120),
      amount,
      screenshotFile: screenshotFile.slice(0, 255),
    });

    if (claims.length > MAX_ROWS) {
      throw new Error(`Claims sheet has too many rows (limit ${MAX_ROWS}).`);
    }
  }

  if (errors.length > 0) {
    const shown = errors.slice(0, 6).join(" ");
    const extra = errors.length > 6 ? ` (+${errors.length - 6} more issue${errors.length - 6 === 1 ? "" : "s"})` : "";
    throw new Error(`Could not read claims sheet. ${shown}${extra}`);
  }

  if (claims.length === 0) {
    throw new Error("The claims sheet has no payment rows.");
  }

  return claims;
}

export function parseClaimsCsv(text: string): ParsedClaim[] {
  const result = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
    dynamicTyping: false,
  });
  return parseClaimRows(result.data);
}

export async function parseClaimsXlsx(
  data: ArrayBuffer | Uint8Array
): Promise<ParsedClaim[]> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    data as unknown as Parameters<typeof workbook.xlsx.load>[0]
  );

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error("The Excel workbook has no worksheet.");
  }

  const rawRows: string[][] = [];
  const columnCount = Math.max(1, worksheet.columnCount);
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= columnCount; c += 1) {
      cells.push((row.getCell(c).text ?? "").trim());
    }
    rawRows.push(cells);
  });

  return parseClaimRows(rawRows);
}

export async function parseClaimsFile(file: File): Promise<ParsedClaim[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    return parseClaimsCsv(await file.text());
  }
  if (name.endsWith(".xlsx")) {
    return parseClaimsXlsx(await file.arrayBuffer());
  }
  throw new Error("Claims sheet must be an .xlsx or .csv file.");
}

export function parseStatementCsv(text: string): StatementCsvPreview {
  if (!text.trim()) {
    throw new Error("The bank statement CSV is empty.");
  }

  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
    dynamicTyping: false,
  });

  if (result.data.length === 0) {
    throw new Error("The bank statement CSV has no header row.");
  }

  const headers = result.data[0].map((header) => String(header ?? "").trim());
  if (headers.every((header) => header === "")) {
    throw new Error("The bank statement CSV has no header row.");
  }

  const rows = result.data
    .slice(1)
    .filter((row) => !isBlankRow(row.map((cell) => String(cell ?? ""))))
    .map((row) =>
      headers.map((_, index) => String(row[index] ?? "").trim())
    );

  if (rows.length > MAX_ROWS) {
    throw new Error(`Bank statement CSV has too many rows (limit ${MAX_ROWS}).`);
  }

  return { headers, rows };
}

const UTR_HEADER_HINTS = [
  "utr",
  "utr_no",
  "utr_number",
  "transaction_id",
  "transaction_ref",
  "transaction_reference",
  "txn_id",
  "txn_ref",
  "reference",
  "reference_no",
  "ref_no",
  "ref",
  "upi_ref",
  "bank_reference",
  "cheque_no",
];

const AMOUNT_HEADER_HINTS = [
  "amount",
  "amt",
  "credit",
  "credit_amount",
  "amount_inr",
  "amount_inr",
  "value",
  "deposit",
];

const DATE_HEADER_HINTS = [
  "date",
  "value_date",
  "txn_date",
  "transaction_date",
  "received_date",
  "date_of_receipt",
  "received_on",
  "payment_date",
];

function pickHeaderColumn(
  headers: string[],
  hints: string[],
  used: Set<number>,
  partialTokens: string[]
): number | null {
  const normalized = headers.map(normalizeHeader);
  let best: { index: number; score: number } | null = null;

  normalized.forEach((header, index) => {
    if (!header || used.has(index)) return;
    let score = 0;
    if (hints.includes(header)) score = 100;
    else if (hints.some((hint) => header.includes(hint))) score = 70;
    else if (partialTokens.some((token) => header.includes(token))) score = 30;

    if (score > 0 && (!best || score > best.score)) {
      best = { index, score };
    }
  });

  return best ? (best as { index: number; score: number }).index : null;
}

export function guessStatementColumns(headers: string[]): StatementColumnMapping {
  const used = new Set<number>();
  const utr = pickHeaderColumn(headers, UTR_HEADER_HINTS, used, [
    "utr",
    "txn",
    "transaction",
    "reference",
    "ref",
  ]);
  if (utr !== null) used.add(utr);

  const amount = pickHeaderColumn(headers, AMOUNT_HEADER_HINTS, used, [
    "amount",
    "amt",
    "credit",
  ]);
  if (amount !== null) used.add(amount);

  const date = pickHeaderColumn(headers, DATE_HEADER_HINTS, used, [
    "date",
    "received",
  ]);
  if (date !== null) used.add(date);

  return { utr, amount, date };
}

function buildIsoDate(year: number, month: number, day: number): string | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2200 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeYear(raw: string): number {
  const year = Number(raw);
  if (raw.length === 2) return year >= 70 ? 1900 + year : 2000 + year;
  return year;
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function parseStatementDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    return buildIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const numeric = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    let day = first;
    let month = second;
    if (first <= 12 && second > 12) {
      month = first;
      day = second;
    } else if (first > 12 && second <= 12) {
      day = first;
      month = second;
    }
    return buildIsoDate(normalizeYear(numeric[3]), month, day);
  }

  const namedFirst = text.match(
    /^(\d{1,2})[\s\-/]+([A-Za-z]{3,9})[\s\-/,]+(\d{2,4})$/
  );
  if (namedFirst) {
    const month = MONTH_NAMES[namedFirst[2].toLowerCase()];
    if (month) {
      return buildIsoDate(
        normalizeYear(namedFirst[3]),
        month,
        Number(namedFirst[1])
      );
    }
  }

  const namedMonthFirst = text.match(
    /^([A-Za-z]{3,9})[\s\-/]+(\d{1,2})[\s\-/,]+(\d{2,4})$/
  );
  if (namedMonthFirst) {
    const month = MONTH_NAMES[namedMonthFirst[1].toLowerCase()];
    if (month) {
      return buildIsoDate(
        normalizeYear(namedMonthFirst[3]),
        month,
        Number(namedMonthFirst[2])
      );
    }
  }

  return null;
}

export function mapStatementRows(
  preview: StatementCsvPreview,
  mapping: StatementColumnMapping
): MappedStatementRows {
  const errors: StatementRowError[] = [];
  if (mapping.utr === null) {
    errors.push({ rowNumber: 0, message: "Choose the UTR column." });
  }
  if (mapping.amount === null) {
    errors.push({ rowNumber: 0, message: "Choose the amount column." });
  }
  if (mapping.date === null) {
    errors.push({ rowNumber: 0, message: "Choose the date column." });
  }
  if (errors.length > 0) {
    return { rows: [], errors };
  }

  const rows: StatementRowInput[] = [];
  preview.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const utr = cleanUtr(row[mapping.utr!] ?? "");
    const rawAmount = row[mapping.amount!] ?? "";
    const amount = normalizeAmount(rawAmount);
    const rawDate = row[mapping.date!] ?? "";
    const date = parseStatementDate(rawDate);

    if (!utr) {
      errors.push({ rowNumber, message: `Row ${rowNumber}: UTR is empty.` });
    }
    if (!amount) {
      errors.push({
        rowNumber,
        message: `Row ${rowNumber}: amount "${rawAmount}" is invalid (up to 2 decimals).`,
      });
    }
    if (!date) {
      errors.push({
        rowNumber,
        message: `Row ${rowNumber}: date "${rawDate}" is not recognised (use YYYY-MM-DD or DD/MM/YYYY).`,
      });
    }

    if (utr && amount && date) {
      rows.push({
        utr: utr.slice(0, 120),
        amount,
        date,
      });
    }
  });

  if (errors.length === 0 && rows.length === 0) {
    errors.push({ rowNumber: 0, message: "The bank statement has no data rows." });
  }

  return { rows, errors };
}
