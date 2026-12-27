import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matchPayments, type MatchClaim, type MatchPriorPayment } from "@/lib/match";
import { amountsEqual, formatAmount, normalizeAmount, parseAmountToPaise } from "@/lib/money";
import { extractOcrSummary, sha256Hex } from "@/lib/ocr";
import {
  guessStatementColumns,
  mapStatementRows,
  parseClaimsCsv,
  parseClaimsXlsx,
  parseStatementCsv,
  parseStatementDate,
} from "@/lib/parse";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

const STATEMENT = [
  { utr: "635910284712", amount: "300.00", date: "2027-02-05" },
  { utr: "635911450288", amount: "300.00", date: "2027-02-06" },
  { utr: "100000000001", amount: "100.10", date: "2027-02-06" },
];

function makeClaim(overrides: Partial<MatchClaim> & { utr: string; amount: string }): MatchClaim {
  const base: MatchClaim = {
    name: "Test Claimant",
    utr: overrides.utr,
    amount: overrides.amount,
    screenshotFile: "receipt.png",
    screenshotHash: HASH_A,
    ocr: {
      readable: true,
      utr: overrides.utr,
      amount: overrides.amount,
      confidence: 91,
      note: "",
    },
  };
  return { ...base, ...overrides };
}

describe("exact money handling", () => {
  it("parses ruppee strings into exact paise without floating point", () => {
    expect(parseAmountToPaise("₹1,234.50")).toBe(BigInt(123450));
    expect(parseAmountToPaise("Rs. 300")).toBe(BigInt(30000));
    expect(parseAmountToPaise("INR 99.9")).toBe(BigInt(9990));
    expect(parseAmountToPaise("300.001")).toBeNull();
    expect(parseAmountToPaise("-50")).toBeNull();
    expect(parseAmountToPaise("abc")).toBeNull();
    expect(normalizeAmount("300")).toBe("300.00");
    expect(normalizeAmount("0.3")).toBe("0.30");
  });

  it("compares decimal amounts exactly", () => {
    expect(amountsEqual("100.10", "100.1")).toBe(true);
    expect(amountsEqual("0.30", "0.3")).toBe(true);
    expect(amountsEqual(0.1 + 0.2, "0.30")).toBe(false);
    expect(amountsEqual("300.00", "300.01")).toBe(false);
    expect(formatAmount("1234.50")).toBe("₹1,234.50");
    expect(formatAmount("300.00")).toBe("₹300");
  });
});

describe("payment matching statuses", () => {
  it("marks a claim verified only when OCR and the statement both match UTR and amount", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "635910284712", amount: "300.00" })],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("verified");
    expect(results[0].statementAmount).toBe("300.00");
    expect(results[0].reason).toContain("2027-02-05");
  });

  it("compares amounts exactly across equivalent decimal formatting", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "100000000001", amount: "100.1" })],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("verified");
    expect(results[0].statementAmount).toBe("100.10");
  });

  it("flags a claim as not_found when its UTR is missing from the statement", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "999999999999", amount: "300.00" })],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("not_found");
  });

  it("never marks a payment verified from OCR alone when the statement is missing the UTR", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "888888888888", amount: "300.00" })],
      statementRows: [],
    });
    expect(results[0].status).toBe("not_found");
  });

  it("flags amount_mismatch when the statement amount differs from the claim", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "635911450288", amount: "500.00" })],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("amount_mismatch");
    expect(results[0].reason).toContain("₹500");
    expect(results[0].reason).toContain("₹300");
  });

  it("flags repeated UTRs within the same batch, keeping the first claim as primary", () => {
    const results = matchPayments({
      claims: [
        makeClaim({
          name: "First Claimant",
          utr: "635910284712",
          amount: "300.00",
          screenshotHash: HASH_A,
        }),
        makeClaim({
          name: "Repeat Claimant",
          utr: "635910284712",
          amount: "300.00",
          screenshotHash: HASH_B,
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("verified");
    expect(results[1].status).toBe("duplicate");
    expect(results[1].reason).toContain("First Claimant");
    expect(results[1].reason).toContain("earlier in this batch");
  });

  it("flags repeated UTRs from an earlier batch of the same event", () => {
    const priorPayments: MatchPriorPayment[] = [
      {
        name: "Earlier Claimant",
        utr: "635910284712",
        screenshotHash: HASH_C,
      },
    ];
    const results = matchPayments({
      claims: [makeClaim({ utr: "635910284712", amount: "300.00" })],
      statementRows: STATEMENT,
      priorPayments,
    });
    expect(results[0].status).toBe("duplicate");
    expect(results[0].reason).toContain("Earlier Claimant");
    expect(results[0].reason).toContain("earlier batch");
  });

  it("flags identical screenshots by SHA-256 hash, even when UTRs differ", () => {
    const withinBatch = matchPayments({
      claims: [
        makeClaim({
          name: "Original",
          utr: "635910284712",
          amount: "300.00",
          screenshotHash: HASH_A,
        }),
        makeClaim({
          name: "Copy",
          utr: "100000000001",
          amount: "100.10",
          screenshotHash: HASH_A,
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(withinBatch[0].status).toBe("verified");
    expect(withinBatch[1].status).toBe("duplicate");
    expect(withinBatch[1].reason).toContain("screenshot is identical");
    expect(withinBatch[1].reason).toContain("Original");

    const acrossBatches = matchPayments({
      claims: [
        makeClaim({
          name: "New Copy",
          utr: "635910284712",
          amount: "300.00",
          screenshotHash: HASH_A,
        }),
      ],
      statementRows: STATEMENT,
      priorPayments: [
        { name: "Old Uploader", utr: "000000000000", screenshotHash: HASH_A },
      ],
    });
    expect(acrossBatches[0].status).toBe("duplicate");
    expect(acrossBatches[0].reason).toContain("Old Uploader");
    expect(acrossBatches[0].reason).toContain("earlier batch");
  });

  it("flags duplicate UTRs case-insensitively and ignoring surrounding spaces", () => {
    const results = matchPayments({
      claims: [
        makeClaim({ utr: "abc12345xy", amount: "300.00", screenshotHash: HASH_A }),
        makeClaim({ utr: " ABC12345XY ", amount: "300.00", screenshotHash: HASH_B }),
      ],
      statementRows: [{ utr: "ABC12345XY", amount: "300.00", date: "2027-02-05" }],
    });
    expect(results[0].status).toBe("verified");
    expect(results[1].status).toBe("duplicate");
  });

  it("sends unreadable or low-confidence OCR to needs_review even if the statement matches", () => {
    const unreadable = matchPayments({
      claims: [
        makeClaim({
          utr: "635910284712",
          amount: "300.00",
          ocr: {
            readable: false,
            utr: null,
            amount: null,
            confidence: 12,
            note: "Screenshot is blurry.",
          },
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(unreadable[0].status).toBe("needs_review");
    expect(unreadable[0].reason).toContain("blurry");

    const lowConfidence = matchPayments({
      claims: [
        makeClaim({
          utr: "635910284712",
          amount: "300.00",
          ocr: {
            readable: true,
            utr: "635910284712",
            amount: "300.00",
            confidence: 15,
            note: "",
          },
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(lowConfidence[0].status).toBe("needs_review");
    expect(lowConfidence[0].reason).toContain("confidence");
  });

  it("sends OCR that conflicts with the sheet to needs_review", () => {
    const utrConflict = matchPayments({
      claims: [
        makeClaim({
          utr: "635910284712",
          amount: "300.00",
          ocr: {
            readable: true,
            utr: "635910000000",
            amount: "300.00",
            confidence: 90,
            note: "",
          },
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(utrConflict[0].status).toBe("needs_review");
    expect(utrConflict[0].reason).toContain("does not match");

    const amountConflict = matchPayments({
      claims: [
        makeClaim({
          utr: "635910284712",
          amount: "300.00",
          ocr: {
            readable: true,
            utr: "635910284712",
            amount: "200.00",
            confidence: 90,
            note: "",
          },
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(amountConflict[0].status).toBe("needs_review");
    expect(amountConflict[0].reason).toContain("sheet claims");

    const missingOcrAmount = matchPayments({
      claims: [
        makeClaim({
          utr: "635910284712",
          amount: "300.00",
          ocr: {
            readable: true,
            utr: "635910284712",
            amount: null,
            confidence: 90,
            note: "",
          },
        }),
      ],
      statementRows: STATEMENT,
    });
    expect(missingOcrAmount[0].status).toBe("needs_review");
  });

  it("sends claims without an uploaded screenshot to needs_review", () => {
    const results = matchPayments({
      claims: [makeClaim({ utr: "635910284712", amount: "300.00", screenshotHash: null })],
      statementRows: STATEMENT,
    });
    expect(results[0].status).toBe("needs_review");
    expect(results[0].reason.toLowerCase()).toContain("screenshot");
  });
});

describe("OCR text extraction", () => {
  it("extracts the expected UTR and amount from receipt text", () => {
    const summary = extractOcrSummary(
      {
        text: "Payment Successful\nAmount: Rs 300.00\nUTR: 635910284712\nPaid to: College Club Events",
        confidence: 88,
        error: null,
      },
      { utr: "635910284712", amount: "300.00" }
    );
    expect(summary.readable).toBe(true);
    expect(summary.utr).toBe("635910284712");
    expect(summary.amount).toBe("300.00");
    expect(summary.confidence).toBe(88);
  });

  it("prefers the claimed amount among several numbers on the receipt", () => {
    const summary = extractOcrSummary(
      {
        text: "Date: 05 Feb 2027\nFee: Rs 10\nAmount: Rs 500.00\nUTR: 635911450288",
        confidence: 75,
        error: null,
      },
      { utr: "635911450288", amount: "500.00" }
    );
    expect(summary.amount).toBe("500.00");
  });

  it("treats empty text, OCR errors, and low confidence as unreadable", () => {
    expect(
      extractOcrSummary({ text: "   ", confidence: 90, error: null }).readable
    ).toBe(false);
    expect(
      extractOcrSummary({ text: "", confidence: null, error: "Worker failed" }).readable
    ).toBe(false);
    expect(
      extractOcrSummary({ text: "UTR: 635910284712 300.00", confidence: 10, error: null })
        .readable
    ).toBe(false);
  });
});

describe("claims and statement parsing", () => {
  it("parses a claims CSV with the required columns", () => {
    const claims = parseClaimsCsv(
      "name,utr,amount,screenshot_file\nAsha,635910284712,300,a.png\nRavi,635910000000,\"Rs 1,200.50\",b.jpg\n"
    );
    expect(claims).toHaveLength(2);
    expect(claims[0]).toMatchObject({
      name: "Asha",
      utr: "635910284712",
      amount: "300.00",
      screenshotFile: "a.png",
    });
    expect(claims[1].amount).toBe("1200.50");
  });

  it("rejects claims sheets with missing columns or invalid amounts", () => {
    expect(() => parseClaimsCsv("name,utr,amount\nAsha,123,300")).toThrow(
      /screenshot_file/
    );
    expect(() =>
      parseClaimsCsv("name,utr,amount,screenshot_file\nAsha,123,abc,a.png")
    ).toThrow(/not a valid amount/);
  });

  it("guesses statement columns and saves only UTR, amount, and date", () => {
    const preview = parseStatementCsv(
      "Value Date,Transaction Reference,Credit Amount,Remarks\n2027-02-05,635910284712,\"1,200.50\",Fee\n"
    );
    const mapping = guessStatementColumns(preview.headers);
    expect(mapping).toEqual({ utr: 1, amount: 2, date: 0 });

    const mapped = mapStatementRows(preview, mapping);
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows).toEqual([
      { utr: "635910284712", amount: "1200.50", date: "2027-02-05" },
    ]);
  });

  it("asks for manual mapping when headers are unusual", () => {
    const preview = parseStatementCsv(
      "When,Bank Ref,Paid,Notes\n2027-02-05,635910284712,300.00,Early bird\n"
    );
    const guessed = guessStatementColumns(preview.headers);
    expect(guessed.utr).toBe(1);
    expect(guessed.amount).toBeNull();
    expect(guessed.date).toBeNull();

    const incomplete = mapStatementRows(preview, guessed);
    expect(incomplete.errors.map((e) => e.message)).toEqual([
      "Choose the amount column.",
      "Choose the date column.",
    ]);

    const mapped = mapStatementRows(preview, { utr: 1, amount: 2, date: 0 });
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows).toEqual([
      { utr: "635910284712", amount: "300.00", date: "2027-02-05" },
    ]);
  });

  it("parses common statement date formats and rejects invalid dates", () => {
    expect(parseStatementDate("2027-02-05")).toBe("2027-02-05");
    expect(parseStatementDate("05/02/2027")).toBe("2027-02-05");
    expect(parseStatementDate("5-Feb-2027")).toBe("2027-02-05");
    expect(parseStatementDate("02/25/2027")).toBe("2027-02-25");
    expect(parseStatementDate("31/02/2027")).toBeNull();
    expect(parseStatementDate("not a date")).toBeNull();
  });
});

describe("sample manual-test fixtures", () => {
  const fixtureDir = path.join(process.cwd(), "tests", "fixtures");

  it("parses both sample claims files identically", async () => {
    const csvClaims = parseClaimsCsv(
      readFileSync(path.join(fixtureDir, "sample-claims.csv"), "utf8")
    );
    const xlsxBuffer = readFileSync(path.join(fixtureDir, "sample-claims.xlsx"));
    const xlsxClaims = await parseClaimsXlsx(new Uint8Array(xlsxBuffer));

    expect(csvClaims.map((c) => c.name)).toEqual([
      "Aarav Sharma",
      "Diya Krishnan",
      "Ishaan Gupta",
      "Neha Reddy",
    ]);
    expect(xlsxClaims.map((c) => ({ name: c.name, utr: c.utr, amount: c.amount, file: c.screenshotFile }))).toEqual(
      csvClaims.map((c) => ({ name: c.name, utr: c.utr, amount: c.amount, file: c.screenshotFile }))
    );
  });

  it("gives the four expected statuses for the sample batch", async () => {
    const claims = parseClaimsCsv(
      readFileSync(path.join(fixtureDir, "sample-claims.csv"), "utf8")
    );
    const preview = parseStatementCsv(
      readFileSync(path.join(fixtureDir, "sample-statement.csv"), "utf8")
    );
    const mapping = guessStatementColumns(preview.headers);
    expect(mapping).toEqual({ utr: 1, amount: 2, date: 0 });
    const mapped = mapStatementRows(preview, mapping);
    expect(mapped.errors).toEqual([]);

    const hashes = new Map<string, string>();
    for (const file of [
      "aarav_correct.png",
      "diya_missing.png",
      "ishaan_wrong_amount.png",
      "neha_reused.png",
    ]) {
      const bytes = new Uint8Array(readFileSync(path.join(fixtureDir, file)));
      hashes.set(file, await sha256Hex(bytes));
    }
    expect(hashes.get("neha_reused.png")).toBe(hashes.get("aarav_correct.png"));
    expect(hashes.get("diya_missing.png")).not.toBe(hashes.get("aarav_correct.png"));

    const ocrTextByFile: Record<string, string> = {
      "aarav_correct.png":
        "Payment Successful\nAmount: Rs 300.00\nUTR: 635910284712\nPaid to: College Club Events",
      "diya_missing.png":
        "Payment Successful\nAmount: Rs 300.00\nUTR: 635910993104\nPaid to: College Club Events",
      "ishaan_wrong_amount.png":
        "Payment Successful\nAmount: Rs 500.00\nUTR: 635911450288\nPaid to: College Club Events",
      "neha_reused.png":
        "Payment Successful\nAmount: Rs 300.00\nUTR: 635910284712\nPaid to: College Club Events",
    };

    const matchClaims: MatchClaim[] = claims.map((claim) => ({
      name: claim.name,
      utr: claim.utr,
      amount: claim.amount,
      screenshotFile: claim.screenshotFile,
      screenshotHash: hashes.get(claim.screenshotFile) ?? null,
      ocr: extractOcrSummary(
        {
          text: ocrTextByFile[claim.screenshotFile] ?? "",
          confidence: 90,
          error: null,
        },
        { utr: claim.utr, amount: claim.amount }
      ),
    }));

    const results = matchPayments({
      claims: matchClaims,
      statementRows: mapped.rows,
    });

    expect(results.map((r) => r.status)).toEqual([
      "verified",
      "not_found",
      "amount_mismatch",
      "duplicate",
    ]);
    expect(results[3].reason).toContain("screenshot is identical");
  });

  it("supports manual mapping for the unusual-header statement fixture", () => {
    const preview = parseStatementCsv(
      readFileSync(path.join(fixtureDir, "sample-statement-unusual-headers.csv"), "utf8")
    );
    const mapped = mapStatementRows(preview, { utr: 1, amount: 2, date: 0 });
    expect(mapped.errors).toEqual([]);
    expect(mapped.rows).toHaveLength(3);
    expect(mapped.rows[0]).toEqual({
      utr: "635910284712",
      amount: "300.00",
      date: "2027-02-05",
    });
  });
});
