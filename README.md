# College Club Events

A mobile-first Next.js + Supabase app for running college club events: the chair sets up portfolios and leads, members work on tasks with an approval workflow and handoff locks, and the chair/treasurer verify payment claims against an exported bank statement.

## Stack

- Next.js 16 (App Router) + TypeScript + Tailwind CSS
- Supabase (Postgres, Auth, private Storage, Row-Level Security)
- ExcelJS and Papa Parse for reading claims sheets and bank statement CSVs in the browser
- Tesseract.js for browser-side OCR of payment screenshots
- Vitest for unit tests of permission, workflow, matching, and storage-path logic

## Prerequisites

- Node.js 20+ and npm
- A Supabase project (free tier is enough)
- Access to the Supabase SQL editor for your project

## Environment variables

Copy `.env.example` to `.env.local` and fill in the values. Never commit `.env.local` or any real keys.

| Variable | Where it is used | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Browser and server | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser and server | Supabase publishable (anon) key; safe for the browser only because RLS protects every table and bucket |
| `SUPABASE_SECRET_KEY` | Server only | Supabase secret/service-role key used by server-only invite acceptance. Never expose it with a `NEXT_PUBLIC_` prefix or in client code |

`.env.example` lists only these variable names with empty values.

## Database setup (run in order)

Open **Supabase → SQL Editor** and run the migration files in this exact order:

1. `supabase/migrations/0001_core.sql` — profiles, clubs, portfolios, memberships, invites, activity log, helper functions, RLS, and audited RPCs
2. `supabase/migrations/0002_tasks.sql` — events, tasks, task updates, RLS, and task permission triggers
3. `supabase/migrations/0003_approval.sql` — approval workflow, proof fields, private `task-files` bucket, and strict workflow enforcement
4. `supabase/migrations/0004_payments.sql` — payment batches, payments, statement rows, private `payment-files` bucket, and payment RPCs
5. `supabase/migrations/0005_fixes.sql` — Phase 5 security and data-integrity fixes (storage path scoping, proof validation, immutable statement rows, active-club profile visibility)

Notes:

- Each script is idempotent-safe where practical (`if not exists`, `create or replace`, `drop policy if exists`), but always run them in order on a fresh project.
- The migrations create the private storage buckets `task-files` (5 MB limit; PNG, JPEG, WEBP, GIF, PDF) and `payment-files` (5 MB limit; XLSX, CSV, PNG, JPEG, WEBP). Do not make either bucket public.
- In **Authentication → Providers**, make sure Email sign-up/sign-in is enabled.
- To let invited members open invite links from your local or deployed URL, add the app URL to **Authentication → URL Configuration** (Site URL and Redirect URLs) as appropriate for your environment.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Quality checks:

```bash
npm run lint
npm test
npm run build
```

## Using the app (with made-up sample data)

The app starts empty; all real data is stored in your Supabase project. All fixture files in `tests/fixtures/` contain invented names, UTRs, amounts, dates, and screenshots for manual testing.

1. **Create the club**
   - Sign up on `/login` with any email/password.
   - Open `/dashboard` or `/admin` and create a club. Your account becomes the chair.
   - In `/admin`, add portfolios (for example, Design, Publicity, Logistics) and use **Invite** to create single-use invite links for leads, treasurer, and coordinators.
   - Open an invite link in another browser/session while signed in as the invited email to accept it. Only the chair can open `/admin`.

2. **Create events and tasks**
   - On `/tasks`, create an event (for example, `Spring Fest`) as the chair.
   - Add tasks under a portfolio, assign members, and optionally require chair approval or set a blocking task.
   - As the assignee, start the task, upload a proof file or link, and submit it. As lead/chair, approve it or request changes with a comment. A blocked task unlocks only after its prerequisite is approved and then shows the approved proof.
   - Check `/dashboard` for live counts, pending approvals, and portfolio progress.

3. **Payment verification demo**
   - Sign in as the chair or treasurer and open `/payments`.
   - Pick the event (create one first on `/tasks` if needed).
   - Download the files in `tests/fixtures/`:
     - Claims sheet: `sample-claims.xlsx` (or `sample-claims.csv`)
     - Screenshots: `aarav_correct.png`, `diya_missing.png`, `ishaan_wrong_amount.png`, `neha_reused.png`
     - Bank statement: `sample-statement.csv`
   - Upload the claims sheet and screenshots; the browser runs OCR on the screenshots. Upload the bank statement CSV and confirm the UTR / amount / date column mapping.
   - Click through the batch upload. Expected results after matching:
     - **Aarav Sharma** → `verified`
     - **Diya Krishnan** → `not_found`
     - **Ishaan Gupta** → `amount_mismatch`
     - **Neha Reddy** → `duplicate`
   - Try `sample-statement-unusual-headers.csv` to test manually mapping the statement columns.
   - Select a payment to review it manually. A reason is required, manual reviews are logged, and the person who uploaded the batch cannot review their own claims. Uploading the same claims/screenshots again under the same event demonstrates duplicate detection across batches.

## Deploying to Vercel

The app has not been deployed yet; these are the steps to deploy it yourself.

1. Run all five migrations (`0001_core.sql` through `0005_fixes.sql`) in your production Supabase project, in order.
2. Push the repository to GitHub (never commit `.env.local` or real keys).
3. In Vercel, **Add New → Project** and import the repository. Framework preset: Next.js. Build command: `npm run build`. Output: default `.next`.
4. Add the environment variables in **Project Settings → Environment Variables** for Production, Preview, and Development:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY` (mark as sensitive; server-only)
5. Deploy, then update **Supabase → Authentication → URL Configuration** with your Vercel URL (Site URL and redirect URLs) so auth and invite links work on the deployed domain.
6. Open the deployed URL, run through the demo steps above on a desktop browser, and test the layout and flows at 375px width on a phone.

## Security notes

- All application tables have Row-Level Security enabled. Role and club-scope checks are enforced in both server routes and database triggers/RPCs.
- Storage buckets are private; storage policies scope paths to the signed-in user's club, task, or payment-batches folder, as defined in the migrations.
- Submitted task proof files and payment batch sheets/screenshots are recorded as immutable evidence by `0005_fixes.sql`. After submission/batch creation, storage update, delete, and re-upload at the same path are denied for every authenticated user, including the chair and treasurer.
- `SUPABASE_SECRET_KEY` is read only in `src/lib/supabase-server.ts` on the server. Browser code uses only `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Uploads are limited to 5 MB per file with fixed MIME-type allowlists in both the UI and the storage buckets.
