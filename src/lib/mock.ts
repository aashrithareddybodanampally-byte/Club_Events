export type Role = "chair" | "lead" | "treasurer" | "coordinator";

export type TaskStatus =
  | "todo"
  | "in_progress"
  | "submitted"
  | "lead_approved"
  | "approved"
  | "changes_requested";

export type PaymentStatus =
  | "verified"
  | "not_found"
  | "amount_mismatch"
  | "duplicate"
  | "needs_review";

export interface ClubMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  position: string;
  portfolioId: string | null;
}

export interface Portfolio {
  id: string;
  clubId: string;
  name: string;
  leadName: string;
  leadPosition: string;
}

export interface Invite {
  id: string;
  clubId: string;
  email: string;
  portfolioId: string | null;
  role: Role;
  position: string;
  token: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface ClubEvent {
  id: string;
  clubId: string;
  name: string;
  date: string;
}

export interface Task {
  id: string;
  eventId: string;
  portfolioId: string;
  assigneeId: string;
  title: string;
  description: string;
  due: string;
  status: TaskStatus;
  needsChairApproval: boolean;
  blockedBy: string | null;
}

export interface TaskUpdate {
  id: string;
  taskId: string;
  authorId: string;
  comment: string;
  fileName: string | null;
  fileUrl: string | null;
  fromStatus: TaskStatus | null;
  toStatus: TaskStatus | null;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  batchId: string;
  name: string;
  utr: string;
  amount: number;
  statementAmount: number | null;
  screenshotFile: string;
  status: PaymentStatus;
  reason: string;
  reviewedBy: string | null;
}

export const CLUB_NAME = "College Club Events";
export const SAMPLE_CLUB_ID = "club-1";

export const TASK_STATUS_ORDER: TaskStatus[] = [
  "todo",
  "in_progress",
  "submitted",
  "lead_approved",
  "approved",
  "changes_requested",
];

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  todo: {
    label: "To do",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    dotClass: "bg-slate-500",
  },
  in_progress: {
    label: "In progress",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-600",
  },
  submitted: {
    label: "Submitted",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
  lead_approved: {
    label: "Lead approved",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    dotClass: "bg-indigo-600",
  },
  approved: {
    label: "Approved",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-600",
  },
  changes_requested: {
    label: "Changes requested",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
  },
};

export const PAYMENT_STATUS_ORDER: PaymentStatus[] = [
  "verified",
  "needs_review",
  "amount_mismatch",
  "not_found",
  "duplicate",
];

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  verified: {
    label: "Verified",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-600",
  },
  not_found: {
    label: "Not found",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
  },
  amount_mismatch: {
    label: "Amount mismatch",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
  },
  duplicate: {
    label: "Duplicate",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
    dotClass: "bg-purple-600",
  },
  needs_review: {
    label: "Needs review",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
};

export const ROLE_LABELS: Record<Role, string> = {
  chair: "Chair",
  lead: "Lead",
  treasurer: "Treasurer",
  coordinator: "Coordinator",
};

export const INITIAL_PORTFOLIOS: Portfolio[] = [
  {
    id: "port-design",
    clubId: SAMPLE_CLUB_ID,
    name: "Design",
    leadName: "Ananya Rao",
    leadPosition: "Creative Lead",
  },
  {
    id: "port-publicity",
    clubId: SAMPLE_CLUB_ID,
    name: "Publicity",
    leadName: "Kabir Mehta",
    leadPosition: "Outreach Lead",
  },
  {
    id: "port-logistics",
    clubId: SAMPLE_CLUB_ID,
    name: "Logistics",
    leadName: "Sneha Nair",
    leadPosition: "Operations Lead",
  },
  {
    id: "port-finance",
    clubId: SAMPLE_CLUB_ID,
    name: "Finance",
    leadName: "Rohan Iyer",
    leadPosition: "Treasurer",
  },
];

export const INITIAL_MEMBERS: ClubMember[] = [
  {
    id: "mem-chair",
    name: "Meera Kulkarni",
    email: "meera@club.example",
    role: "chair",
    position: "Club Chair",
    portfolioId: null,
  },
  {
    id: "mem-rohan",
    name: "Rohan Iyer",
    email: "rohan@club.example",
    role: "treasurer",
    position: "Treasurer",
    portfolioId: "port-finance",
  },
  {
    id: "mem-ananya",
    name: "Ananya Rao",
    email: "ananya@club.example",
    role: "lead",
    position: "Creative Lead",
    portfolioId: "port-design",
  },
  {
    id: "mem-kabir",
    name: "Kabir Mehta",
    email: "kabir@club.example",
    role: "lead",
    position: "Outreach Lead",
    portfolioId: "port-publicity",
  },
  {
    id: "mem-sneha",
    name: "Sneha Nair",
    email: "sneha@club.example",
    role: "lead",
    position: "Operations Lead",
    portfolioId: "port-logistics",
  },
  {
    id: "mem-dev",
    name: "Dev Patel",
    email: "dev@club.example",
    role: "coordinator",
    position: "Design Coordinator",
    portfolioId: "port-design",
  },
  {
    id: "mem-tara",
    name: "Tara Menon",
    email: "tara@club.example",
    role: "coordinator",
    position: "Social Media Coordinator",
    portfolioId: "port-publicity",
  },
  {
    id: "mem-arjun",
    name: "Arjun Verma",
    email: "arjun@club.example",
    role: "coordinator",
    position: "Venue Coordinator",
    portfolioId: "port-logistics",
  },
];

export const INITIAL_EVENTS: ClubEvent[] = [
  {
    id: "evt-spring-fest",
    clubId: SAMPLE_CLUB_ID,
    name: "Spring Fest 2027",
    date: "2027-02-14",
  },
  {
    id: "evt-workshop",
    clubId: SAMPLE_CLUB_ID,
    name: "UI/UX Bootcamp",
    date: "2027-01-24",
  },
];

export const INITIAL_INVITES: Invite[] = [
  {
    id: "inv-1",
    clubId: SAMPLE_CLUB_ID,
    email: "vikram@club.example",
    portfolioId: "port-logistics",
    role: "coordinator",
    position: "Stage Coordinator",
    token: "demo-invite-stage-01",
    expiresAt: "2027-01-10",
    usedAt: null,
  },
  {
    id: "inv-2",
    clubId: SAMPLE_CLUB_ID,
    email: "priya@club.example",
    portfolioId: "port-design",
    role: "coordinator",
    position: "Video Editor",
    token: "demo-invite-video-02",
    expiresAt: "2027-01-05",
    usedAt: "2026-12-22",
  },
];

export const INITIAL_TASKS: Task[] = [
  {
    id: "task-poster",
    eventId: "evt-spring-fest",
    portfolioId: "port-design",
    assigneeId: "mem-dev",
    title: "Main event poster",
    description:
      "Create the A3 print and Instagram square poster for Spring Fest 2027 with date, venue, and registration link.",
    due: "2027-01-08",
    status: "approved",
    needsChairApproval: true,
    blockedBy: null,
  },
  {
    id: "task-reel",
    eventId: "evt-spring-fest",
    portfolioId: "port-publicity",
    assigneeId: "mem-tara",
    title: "Publish launch reel & captions",
    description:
      "Use the approved main event poster assets to schedule the Instagram launch reel and WhatsApp broadcast.",
    due: "2027-01-12",
    status: "in_progress",
    needsChairApproval: false,
    blockedBy: "task-poster",
  },
  {
    id: "task-sponsor-deck",
    eventId: "evt-spring-fest",
    portfolioId: "port-design",
    assigneeId: "mem-dev",
    title: "Sponsor pitch deck",
    description:
      "Finalise the 8-slide sponsorship PDF with revised footfall numbers and tier pricing.",
    due: "2027-01-10",
    status: "submitted",
    needsChairApproval: true,
    blockedBy: null,
  },
  {
    id: "task-sponsor-outreach",
    eventId: "evt-spring-fest",
    portfolioId: "port-publicity",
    assigneeId: "mem-kabir",
    title: "Send deck to local sponsors",
    description:
      "Locked until the sponsor pitch deck is approved by the lead and chair.",
    due: "2027-01-15",
    status: "todo",
    needsChairApproval: false,
    blockedBy: "task-sponsor-deck",
  },
  {
    id: "task-stage-layout",
    eventId: "evt-spring-fest",
    portfolioId: "port-logistics",
    assigneeId: "mem-arjun",
    title: "Auditorium seating & mic plan",
    description:
      "Confirm 250-seat layout, two wireless mics, and projector backup with campus admin.",
    due: "2027-01-14",
    status: "lead_approved",
    needsChairApproval: true,
    blockedBy: null,
  },
  {
    id: "task-standee",
    eventId: "evt-workshop",
    portfolioId: "port-design",
    assigneeId: "mem-ananya",
    title: "Workshop registration standee",
    description:
      "Adjust contrast on the footer date and swap in the updated club logo.",
    due: "2027-01-06",
    status: "changes_requested",
    needsChairApproval: false,
    blockedBy: null,
  },
  {
    id: "task-receipt-sheet",
    eventId: "evt-spring-fest",
    portfolioId: "port-finance",
    assigneeId: "mem-rohan",
    title: "Collect early-bird payment sheet",
    description:
      "Gather the Excel sheet, UPI screenshots, and bank statement CSV for batch verification.",
    due: "2027-01-11",
    status: "submitted",
    needsChairApproval: false,
    blockedBy: null,
  },
  {
    id: "task-volunteers",
    eventId: "evt-workshop",
    portfolioId: "port-logistics",
    assigneeId: "mem-arjun",
    title: "Assign check-in desk volunteers",
    description:
      "Build a two-shift desk roster covering 9:00 AM to 4:00 PM at Block B lobby.",
    due: "2027-01-16",
    status: "todo",
    needsChairApproval: false,
    blockedBy: null,
  },
];

export const INITIAL_TASK_UPDATES: TaskUpdate[] = [
  {
    id: "upd-1",
    taskId: "task-poster",
    authorId: "mem-dev",
    comment: "Uploaded final A3 PDF and square PNG exports.",
    fileName: "spring-fest-poster-v3.pdf",
    fileUrl: "https://example.com/files/spring-fest-poster-v3.pdf",
    fromStatus: "in_progress",
    toStatus: "submitted",
    createdAt: "2026-12-23 14:20",
  },
  {
    id: "upd-2",
    taskId: "task-poster",
    authorId: "mem-ananya",
    comment: "Typography and spacing look sharp. Passing to chair.",
    fileName: null,
    fileUrl: null,
    fromStatus: "submitted",
    toStatus: "lead_approved",
    createdAt: "2026-12-23 18:05",
  },
  {
    id: "upd-3",
    taskId: "task-poster",
    authorId: "mem-chair",
    comment: "Approved! Publicity can now start the launch reel.",
    fileName: null,
    fileUrl: null,
    fromStatus: "lead_approved",
    toStatus: "approved",
    createdAt: "2026-12-24 10:15",
  },
  {
    id: "upd-4",
    taskId: "task-sponsor-deck",
    authorId: "mem-dev",
    comment: "Revised sponsor tiers and updated last year's turnout numbers.",
    fileName: "sponsor-pitch-deck-v2.pdf",
    fileUrl: "https://example.com/files/sponsor-pitch-deck-v2.pdf",
    fromStatus: "in_progress",
    toStatus: "submitted",
    createdAt: "2026-12-25 16:40",
  },
  {
    id: "upd-5",
    taskId: "task-stage-layout",
    authorId: "mem-sneha",
    comment: "Layout checks out with fire exits. Needs chair sign-off on budget for extra mic.",
    fileName: "auditorium-plan.png",
    fileUrl: "https://example.com/files/auditorium-plan.png",
    fromStatus: "submitted",
    toStatus: "lead_approved",
    createdAt: "2026-12-25 19:10",
  },
  {
    id: "upd-6",
    taskId: "task-standee",
    authorId: "mem-chair",
    comment: "Please brighten the footer text so it reads cleanly from a distance.",
    fileName: null,
    fileUrl: null,
    fromStatus: "submitted",
    toStatus: "changes_requested",
    createdAt: "2026-12-25 11:30",
  },
];

export const INITIAL_PAYMENTS: PaymentRecord[] = [
  {
    id: "pay-1",
    batchId: "batch-early-bird",
    name: "Aarav Sharma",
    utr: "635910284712",
    amount: 300,
    statementAmount: 300,
    screenshotFile: "aarav_upi.png",
    status: "verified",
    reason: "UTR and amount match the bank statement.",
    reviewedBy: null,
  },
  {
    id: "pay-2",
    batchId: "batch-early-bird",
    name: "Diya Krishnan",
    utr: "635910993104",
    amount: 300,
    statementAmount: null,
    screenshotFile: "diya_receipt.jpg",
    status: "not_found",
    reason: "No matching UTR found in the uploaded CSV statement.",
    reviewedBy: null,
  },
  {
    id: "pay-3",
    batchId: "batch-early-bird",
    name: "Ishaan Gupta",
    utr: "635911450288",
    amount: 500,
    statementAmount: 300,
    screenshotFile: "ishaan_pay.png",
    status: "amount_mismatch",
    reason: "Claimed ₹500, but bank statement shows ₹300.",
    reviewedBy: null,
  },
  {
    id: "pay-4",
    batchId: "batch-early-bird",
    name: "Neha Reddy",
    utr: "635910284712",
    amount: 300,
    statementAmount: 300,
    screenshotFile: "neha_copy.png",
    status: "duplicate",
    reason: "Same UTR and identical screenshot hash as Aarav Sharma.",
    reviewedBy: null,
  },
  {
    id: "pay-5",
    batchId: "batch-early-bird",
    name: "Siddharth Das",
    utr: "63591200881?",
    amount: 300,
    statementAmount: null,
    screenshotFile: "sid_blurry.jpg",
    status: "needs_review",
    reason: "Screenshot OCR was blurry; UTR could not be confirmed automatically.",
    reviewedBy: null,
  },
  {
    id: "pay-6",
    batchId: "batch-early-bird",
    name: "Riya Joshi",
    utr: "635912774519",
    amount: 500,
    statementAmount: 500,
    screenshotFile: "riya_upi.png",
    status: "verified",
    reason: "UTR and amount match the bank statement.",
    reviewedBy: "Rohan Iyer",
  },
];

export const SAMPLE_STATEMENT_SUMMARY = {
  batchName: "Early-Bird Batch #1 (sample)",
  eventName: "Spring Fest 2027",
  uploadedAt: "2026-12-26",
  statementRows: 48,
};

export function getPortfolioById(id: string | null): Portfolio | undefined {
  if (!id) return undefined;
  return INITIAL_PORTFOLIOS.find((p) => p.id === id);
}

export function getMemberById(id: string | null): ClubMember | undefined {
  if (!id) return undefined;
  return INITIAL_MEMBERS.find((m) => m.id === id);
}

export function getEventById(id: string | null): ClubEvent | undefined {
  if (!id) return undefined;
  return INITIAL_EVENTS.find((e) => e.id === id);
}

export function getTaskById(id: string | null): Task | undefined {
  if (!id) return undefined;
  return INITIAL_TASKS.find((t) => t.id === id);
}

export function formatCurrency(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}
