import Link from "next/link";
import {
  formatShortDate,
  TASK_STATUS_META,
  type ClubMemberRow,
  type PortfolioRow,
  type TaskRow,
} from "@/lib/tasks";

interface TaskCardProps {
  task: TaskRow;
  portfolio?: PortfolioRow;
  assignee?: ClubMemberRow;
  blockerTask?: TaskRow;
  compact?: boolean;
}

export default function TaskCard({
  task,
  portfolio,
  assignee,
  blockerTask,
  compact = false,
}: TaskCardProps) {
  const statusMeta = TASK_STATUS_META[task.status];

  return (
    <Link
      href={`/tasks/${task.id}`}
      className={`block rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300 hover:bg-slate-50/70 ${
        compact ? "p-3" : "p-4"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
          {portfolio?.name ?? "Unassigned"}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
            aria-hidden="true"
          />
          {statusMeta.label}
        </span>
      </div>

      <h3
        className={`mt-2.5 font-semibold text-slate-900 ${
          compact ? "text-sm leading-snug" : "text-base"
        }`}
      >
        {task.title}
      </h3>

      {!compact && task.description && (
        <p className="mt-1 line-clamp-2 text-sm text-slate-600">
          {task.description}
        </p>
      )}

      {(blockerTask || task.needs_chair_approval) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {blockerTask && (
            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              Depends on: {blockerTask.title}
            </span>
          )}
          {task.needs_chair_approval && (
            <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
              Chair approval
            </span>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="truncate">{assignee?.name ?? "Unassigned"}</span>
        <span className="shrink-0 tabular-nums">
          {task.due ? `Due ${formatShortDate(task.due)}` : "No due date"}
        </span>
      </div>
    </Link>
  );
}
