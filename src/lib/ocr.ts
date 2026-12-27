import {
  normalizeAmount,
  normalizeUtr,
  parseAmountToPaise,
  paiseToAmountString,
} from "@/lib/money";

export const OCR_MIN_CONFIDENCE = 30;

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export interface RawOcrResult {
  text: string;
  confidence: number | null;
  error: string | null;
}

export interface OcrSummary {
  readable: boolean;
  utr: string | null;
  amount: string | null;
  confidence: number | null;
  note: string;
}

function findUtrCandidate(text: string, expectedUtr?: string): string | null {
  const upper = text.toUpperCase();
  const expected = expectedUtr ? normalizeUtr(expectedUtr) : "";
  if (expected) {
    const compressed = upper.replace(/[^A-Z0-9]/g, "");
    if (compressed.includes(expected)) {
      return expectedUtr!.trim();
    }
  }

  const labelled = upper.match(
    /(?:UTR|REF(?:ERENCE)?|TXN|TRANSACTION)(?:\s*(?:NO|NUMBER|ID|#))?[^A-Z0-9]{0,10}([A-Z0-9]{8,32})/
  );
  if (labelled && labelled[1]) {
    return labelled[1];
  }

  const digitRun = upper.match(/\d{8,30}/);
  if (digitRun) return digitRun[0];

  const longToken = upper.match(/[A-Z0-9]{10,32}/);
  return longToken ? longToken[0] : null;
}

function findAmountCandidate(text: string, expectedAmount?: string): string | null {
  const tokenRegex = /(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
  const found: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    const raw = match[1];
    const wholeDigits = raw.split(".")[0].replace(/,/g, "").length;
    // Long digit runs are almost always UTRs, not payment amounts.
    if (wholeDigits > 9) continue;
    const normalized = normalizeAmount(raw);
    if (normalized && !found.includes(normalized)) {
      found.push(normalized);
    }
  }

  if (expectedAmount) {
    const expectedPaise = parseAmountToPaise(expectedAmount);
    if (expectedPaise !== null) {
      const canonical = paiseToAmountString(expectedPaise);
      if (found.includes(canonical)) return canonical;
    }
  }

  return found.length > 0 ? found[0] : null;
}

export function extractOcrSummary(
  raw: RawOcrResult,
  expected?: { utr?: string; amount?: string }
): OcrSummary {
  const confidence =
    typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
      ? Math.max(0, Math.min(100, Math.round(raw.confidence * 100) / 100))
      : null;

  if (raw.error) {
    return {
      readable: false,
      utr: null,
      amount: null,
      confidence,
      note: `OCR could not read this screenshot: ${raw.error}`.slice(0, 500),
    };
  }

  const text = raw.text.trim();
  if (!text) {
    return {
      readable: false,
      utr: null,
      amount: null,
      confidence,
      note: "Screenshot OCR returned no readable text.",
    };
  }

  const utr = findUtrCandidate(text, expected?.utr);
  const amount = findAmountCandidate(text, expected?.amount);

  if (confidence !== null && confidence < OCR_MIN_CONFIDENCE) {
    return {
      readable: false,
      utr,
      amount,
      confidence,
      note: `Screenshot OCR confidence was too low (${Math.round(confidence)}%).`,
    };
  }

  return {
    readable: true,
    utr,
    amount,
    confidence,
    note: "",
  };
}

export interface OcrSession {
  recognize(file: File | Blob): Promise<RawOcrResult>;
  terminate(): Promise<void>;
}

export async function createOcrSession(): Promise<OcrSession> {
  const mod = await import("tesseract.js");
  type CreateWorker = (langs?: string | string[]) => Promise<{
    recognize(image: File | Blob): Promise<{
      data: { text?: string; confidence?: number };
    }>;
    terminate(): Promise<unknown>;
  }>;
  const modWithDefault = mod as unknown as {
    createWorker?: CreateWorker;
    default?: { createWorker?: CreateWorker };
  };
  const createWorker = modWithDefault.createWorker ?? modWithDefault.default?.createWorker;
  if (!createWorker) {
    throw new Error("Tesseract.js could not be loaded.");
  }

  const worker = await createWorker("eng");

  return {
    async recognize(file: File | Blob): Promise<RawOcrResult> {
      try {
        const result = await worker.recognize(file);
        return {
          text: result.data.text ?? "",
          confidence:
            typeof result.data.confidence === "number"
              ? result.data.confidence
              : null,
          error: null,
        };
      } catch (err) {
        return {
          text: "",
          confidence: null,
          error: err instanceof Error ? err.message : "Unknown OCR error.",
        };
      }
    },
    async terminate() {
      try {
        await worker.terminate();
      } catch {
        // Worker may already be closed after an error.
      }
    },
  };
}
