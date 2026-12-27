import type { Role, TaskStatus } from "@/lib/permissions";

export interface ClubEventRow {
  id: string;
  club_id: string;
  name: string;
  date: string | null;
  created_at: string;
}

export interface PortfolioRow {
  id: string;
  club_id: string;
  name: string;
}

export interface ClubMemberRow {
  id: string;
  club_id: string;
  user_id: string;
  portfolio_id: string | null;
  role: Role;
  position: string;
  active: boolean;
  name: string;
  email: string;
}

export interface TaskRow {
  id: string;
  club_id: string;
  event_id: string;
  portfolio_id: string;
  assignee_id: string | null;
  title: string;
  description: string;
  due: string | null;
  status: TaskStatus;
  needs_chair_approval: boolean;
  blocked_by: string | null;
  submission_file_path: string | null;
  submission_link: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskUpdateRow {
  id: string;
  task_id: string;
  club_id: string;
  author_id: string;
  comment: string;
  file_path: string | null;
  link: string | null;
  from_status: TaskStatus | null;
  to_status: TaskStatus | null;
  created_at: string;
}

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

export function normalizeMemberRows(
  rows: Array<{
    id: string;
    club_id: string;
    user_id: string;
    portfolio_id: string | null;
    role: string;
    position: string;
    active: boolean;
    profiles:
      | { name: string; email: string }
      | { name: string; email: string }[]
      | null;
  }>
): ClubMemberRow[] {
  return rows.map((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return {
      id: row.id,
      club_id: row.club_id,
      user_id: row.user_id,
      portfolio_id: row.portfolio_id,
      role: row.role as Role,
      position: row.position,
      active: row.active,
      name: profile?.name || profile?.email || "Member",
      email: profile?.email || "",
    };
  });
}

export function formatShortDate(dateValue: string | null): string {
  if (!dateValue) return "No date";
  const date = new Date(dateValue.length === 10 ? `${dateValue}T00:00:00` : dateValue);
  if (Number.isNaN(date.getTime())) return dateValue;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
