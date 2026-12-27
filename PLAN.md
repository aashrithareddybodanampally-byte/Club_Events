# College Club Events App: Plan

## 1. Summary and assumptions
A web app where a college club runs events together. The chair sets up portfolios and leads, work is assigned, approved and handed between portfolios, and the treasurer verifies payments against the bank statement.

**Users:** chair, leads, treasurer, coordinators.

**Must-have**
1. Chair creates portfolios and names leads with positions
2. Task assignment with a view across all portfolios
3. Approval of finished work
4. Handoff between portfolios
5. Payment verification (Excel + screenshots + bank statement)

**Out of scope for v1:** QR check-in, budgets, AI meeting notes, payment gateway, reading UPI apps, image-forensics "fake" detection, PDF statements, native mobile app, email or push notifications.

**Assumptions (change any before Phase 1)**
- The brief's fields were blank, so they come from our discussion.
- One club in the interface; tables carry `club_id` so more can be added.
- Mobile-first web app. Free tiers only. No fixed deadline.
- The treasurer can export the statement as CSV, with UTR, amount and date.
- The Excel sheet has columns: `name`, `utr`, `amount`, `screenshot_file`.
- All members see all tasks. Only chair and treasurer see payments.
- "AI" means OCR plus matching rules. The statement decides.

## 2. Stack
| Choice | Reason |
|---|---|
| Next.js + TypeScript | UI and server code in one project |
| Tailwind CSS | Fast mobile-first styling |
| Supabase (Postgres, Auth, Storage) | Database, login and files with row-level security |
| Tesseract.js | OCR in the browser, no paid API |
| ExcelJS, Papa Parse | Read the sheet and the statement |
| Vitest | Test matching and permission logic |
| Vercel | Simple Next.js hosting |

**Design:** clean dashboard, card lists on phones, board view on desktop, status shown by colour and text.

## 3. Data model and routes
| Table | Main fields |
|---|---|
| profiles | id, name, email |
| clubs | id, name |
| portfolios | id, club_id, name |
| memberships | id, club_id, user_id, portfolio_id, role, position, active |
| invites | id, club_id, email, portfolio_id, role, position, token, expires_at, used_at |
| events | id, club_id, name, date |
| tasks | id, event_id, portfolio_id, assignee_id, title, due, status, needs_chair_approval, blocked_by |
| task_updates | id, task_id, author_id, comment, file_path, from_status, to_status |
| payment_batches | id, event_id, uploaded_by |
| payments | id, batch_id, name, utr, amount, screenshot_path, screenshot_hash, status, reason, reviewed_by |
| statement_rows | id, event_id, utr, amount, date |
| activity_log | id, club_id, actor_id, action, target, created_at |

**Task status:** `todo → in_progress → submitted → lead_approved → approved`, or `changes_requested`. Tasks without chair approval go from `submitted` to `approved`. Nobody approves their own work; a lead's task goes to the chair.

**Handoff:** a task with `blocked_by` unlocks only when that task is `approved`, and its files become visible on the new task.

**Payment status:** `verified`, `not_found`, `amount_mismatch`, `duplicate`, `needs_review`.

**Server routes**
- `POST /api/invites`, `POST /api/invites/accept`
- `POST /api/tasks`, `PATCH /api/tasks/[id]/status`
- `POST /api/payments/batch`, `POST /api/payments/match`, `PATCH /api/payments/[id]`

Other reads and writes use the Supabase client under row-level security.

## 4. Environment and services
- Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (server only)
- Services: Supabase, Vercel, GitHub

## 5. Target structure
```
.
├── PLAN.md
├── .env.example
├── supabase/migrations/  0001_core.sql  0002_tasks.sql  0003_approval.sql  0004_payments.sql  0005_fixes.sql
├── src/
│   ├── app/
│   │   ├── layout.tsx  page.tsx  globals.css
│   │   ├── login/page.tsx
│   │   ├── invite/[token]/page.tsx
│   │   ├── dashboard/page.tsx
│   │   ├── admin/page.tsx
│   │   ├── tasks/page.tsx  tasks/[id]/page.tsx
│   │   ├── payments/page.tsx
│   │   └── api/  invites/  tasks/  payments/
│   ├── components/  Nav  TaskCard  TaskForm  PortfolioForm  InviteForm  UploadPanel  PaymentTable
│   └── lib/  supabase.ts  permissions.ts  workflow.ts  parse.ts  ocr.ts  match.ts  storage.ts
└── tests/  workflow.test.ts  match.test.ts  permissions.test.ts
```

## 6. Phases

Status: Phase 5 polish changes are in the working tree (lint, 59 tests across 4 test files, and build pass; awaiting `0003_approval.sql`–`0005_fixes.sql` run in Supabase SQL editor and manual browser/phone checks).

### Phase 1: Codebase setup
**Goal:** an empty app that runs and tests.
**Files:** `package.json`, `.env.example`, `.gitignore`, `vitest.config.ts`, `src/app/{layout,page}.tsx`, `src/app/globals.css`
- [x] Create the Next.js project with TypeScript and Tailwind
- [x] Add Vitest and a `test` script
- [x] Add `.env.example`; keep `.env.local` out of Git

**Verify:** `npm run dev` shows the home page at `localhost:3000`. `npm run build` passes. `npx vitest run --passWithNoTests` exits cleanly.

### Phase 2: Core layout and UI
**Goal:** every screen is clickable with sample data.
**Files:** `src/app/{login,dashboard,admin,tasks,payments}/page.tsx`, `src/app/tasks/[id]/page.tsx`, all `src/components/*.tsx`, `src/lib/mock.ts`
- [x] Navigation for phone and desktop
- [x] Dashboard with progress per portfolio
- [x] Admin forms for portfolios and invites
- [x] Task list and detail screens
- [x] Payment upload and results table

**Verify:** `npm run dev`, open each page at 375px and desktop width. No sideways scrolling; sample data shows.

### Phase 3a: Login and club setup
**Goal:** the chair can build the club with real data.
**Files:** `supabase/migrations/0001_core.sql`, `src/lib/{supabase,permissions}.ts`, `src/app/api/invites/route.ts`, `src/app/api/invites/accept/route.ts`, `src/app/invite/[token]/page.tsx`, login and admin pages, `tests/permissions.test.ts`
- [ ] Core tables and row-level security
- [ ] Sign up, log in, log out
- [ ] Chair creates, renames and removes portfolios
- [ ] Single-use invite links, shared by the chair
- [ ] Replace a lead and transfer the chair role
- [ ] Log role changes

**Verify:** run the migration in the Supabase SQL editor, then `npm test`. Chair invites a lead; the lead opens the link and appears with the right position. That lead cannot open `/admin`.

### Phase 3b: Tasks
**Goal:** tasks are saved and visible across portfolios.
**Files:** `supabase/migrations/0002_tasks.sql`, `src/app/api/tasks/route.ts`, task and dashboard pages
- [ ] Create events and tasks, assign coordinators
- [ ] Coordinators update only their own tasks
- [ ] Dashboard reads real counts

**Verify:** assign a task as a lead; the coordinator and another lead both see it after refreshing.

### Phase 4a: Approval and handoff
**Goal:** finished work is approved before moving on.
**Files:** `src/lib/workflow.ts`, `src/app/api/tasks/[id]/status/route.ts`, `src/app/tasks/[id]/page.tsx`, `tests/workflow.test.ts`
- [ ] Submit with a file or link
- [ ] Approve or request changes, with a comment
- [ ] Optional chair approval
- [ ] Unlock the next portfolio's task on approval
- [ ] Show pending approvals on the dashboard

**Verify:** `npm test`. Design submits a poster; Publicity's task stays locked until approval, then shows the file.

### Phase 4b: Payment verification
**Goal:** the treasurer sees which claims match the statement.
**Files:** `supabase/migrations/0004_payments.sql`, `src/lib/{parse,ocr,match}.ts`, `src/app/api/payments/{batch,match}/route.ts`, `src/app/api/payments/[id]/route.ts`, `src/app/payments/page.tsx`, `tests/match.test.ts`
- [ ] Upload sheet and screenshots to private storage
- [x] Read the statement in the browser; save only UTR, amount, date
- [x] OCR the screenshots
- [x] Flag repeated UTRs and identical screenshots
- [x] Send unreadable or conflicting OCR to `needs_review`
- [ ] Manual review with a logged reason

**Verify:** `npm test`. Upload a test set with one correct, one missing UTR, one wrong amount and one reused screenshot. Each gets the matching status.

### Phase 5: Testing and polish
**Goal:** safe and ready to demo.
**Files:** `tests/*.test.ts`, affected pages, `README.md`
- [x] Loading, empty and error states
- [x] File type and size limits
- [ ] Check each role cannot reach others' data
- [x] README with setup and demo steps
- [ ] Deploy to Vercel

**Verify:** `npm test && npm run build` pass. Run the full flow on a phone using the deployed link, with made-up payment data.
