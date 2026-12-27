# Phase 4b manual-test fixtures (made-up data)

All names, UTRs, amounts, and dates here are invented for testing payment verification.

| File | Purpose |
|---|---|
| `sample-claims.xlsx` / `sample-claims.csv` | Claims sheet with columns `name`, `utr`, `amount`, `screenshot_file` (4 claims) |
| `sample-statement.csv` | Bank statement CSV with 3 credit rows; headers are guessed automatically |
| `sample-statement-unusual-headers.csv` | Bank statement CSV with `When, Bank Ref, Paid, Notes`; map UTR / Amount / Date manually in the UI |
| `aarav_correct.png` | UPI receipt for `635910284712`, ₹300.00 |
| `diya_missing.png` | UPI receipt for `635910993104`, ₹300.00 (UTR not in statement) |
| `ishaan_wrong_amount.png` | UPI receipt for `635911450288`, ₹500.00 (statement shows ₹300.00) |
| `neha_reused.png` | Byte-identical copy of `aarav_correct.png` (same SHA-256 hash) |

Expected result after uploading `sample-claims.xlsx` (or `.csv`), all four PNGs, and
`sample-statement.csv`:

- **Aarav Sharma** → `verified`
- **Diya Krishnan** → `not_found`
- **Ishaan Gupta** → `amount_mismatch`
- **Neha Reddy** → `duplicate`

Upload the same batch again for the same event to see UTR/screenshot duplicates flagged
across earlier batches. Manual reviews require a reason and cannot be done by the person
who uploaded the batch.
