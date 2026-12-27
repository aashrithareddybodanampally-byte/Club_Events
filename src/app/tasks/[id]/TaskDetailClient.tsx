"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import TaskForm from "@/components/TaskForm";
import {
  canCommentOnTask,
  canEditTaskFields,
  canUpdateTaskStatusPhase3b,
  type MembershipContext,
  type TaskStatus,
} from "@/lib/permissions";
import {
  formatShortDate,
  TASK_STATUS_META,
  type ClubEventRow,
  type ClubMemberRow,
  type PortfolioRow,
  type TaskRow,
  type TaskUpdateRow,
} from "@/lib/tasks";

interface TaskDetailClientProps {
  actor: MembershipContext;
  initialTask: TaskRow;
  initialUpdates: TaskUpdateRow[];
  events: ClubEventRow[];
  portfolios: PortfolioRow[];
  members: ClubMemberRow[];
  allTasks: TaskRow[];
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function TaskDetailClient({
  actor,
  initialTask,
  initialUpdates,
  events,
  portfolios,
  members,
  allTasks,
}: TaskDetailClientProps) {
  const router = useRouter();
  const [task, setTask] = useState<TaskRow>(initialTask);
  const [updates, setUpdates] = useState<TaskUpdateRow[]>(initialUpdates);
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const taskTarget = {
    clubId: task.club_id,
    portfolioId: task.portfolio_id,
    assigneeId: task.assignee_id,
    status: task.status,
  };

  const canEdit = canEditTaskFields(actor, taskTarget);
  const canToggleTodo = canUpdateTaskStatusPhase3b(actor, taskTarget, "todo");
  const canToggleInProgress = canUpdateTaskStatusPhase3b(
    actor,
    taskTarget,
    "in_progress"
  );
  const canComment = canCommentOnTask(actor, taskTarget);
  const canDelete = actor.role === "chair";

  const portfolio = portfolios.find((p) => p.id === task.portfolio_id);
  const event = events.find((ev) => ev.id === task.event_id);
  const assignee = task.assignee_id
    ? members.find((m) => m.user_id === task.assignee_id)
    : undefined;
  const blockerTask = task.blocked_by
    ? allTasks.find((t) => t.id === task.blocked_by)
    : undefined;
  const downstreamTasks = allTasks.filter((t) => t.blocked_by === task.id);
  const statusMeta = TASK_STATUS_META[task.status];

  const handleStatusMove = async (nextStatus: "todo" | "in_progress") => {
    if (nextStatus === task.status) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      const data = (await response.json()) as {
        task?: TaskRow;
        update?: TaskUpdateRow | null;
        error?: string;
      };

      if (!response.ok || !data.task) {
        setError(data.error || "Could not update task status.");
        return;
      }

      setTask(data.task);
      if (data.update) {
        setUpdates((prev) => [...prev, data.update!]);
      }
      setNotice(`Status updated to ${TASK_STATUS_META[nextStatus].label}.`);
      router.refresh();
    } catch {
      setError("Network error while updating status.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddComment = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const clean = comment.trim();
    if (!clean) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/tasks/${task.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: clean }),
      });

      const data = (await response.json()) as {
        update?: TaskUpdateRow;
        error?: string;
      };

      if (!response.ok || !data.update) {
        setError(data.error || "Could not post comment.");
        return;
      }

      setUpdates((prev) => [...prev, data.update!]);
      setComment("");
      setNotice("Comment added.");
    } catch {
      setError("Network error while posting comment.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!canDelete) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/tasks/${task.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not delete task.");
        setBusy(false);
        return;
      }
      router.push("/tasks");
      router.refresh();
    } catch {
      setError("Network error while deleting task.");
      setBusy(false);
    }
  };

  const findAuthorName = (authorId: string) =>
    members.find((m) => m.user_id === authorId)?.name ?? "Club Member";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/tasks"
          className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          ← Back to tasks
        </Link>

        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => setEditing((prev) => !prev)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {editing ? "Close edit" : "Edit task"}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              disabled={busy}
              onClick={handleDeleteTask}
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}

      {editing && canEdit && (
        <TaskForm
          mode="edit"
          actorRole={actor.role}
          actorPortfolioId={actor.portfolioId}
          events={events}
          portfolios={portfolios}
          members={members}
          existingTasks={allTasks}
          initialTask={task}
          onSaved={(updated) => {
            setTask(updated);
            setEditing(false);
            setNotice("Task details updated.");
            router.refresh();
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      <header className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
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
          {task.needs_chair_approval && (
            <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
              Needs chair approval (Phase 4a)
            </span>
          )}
        </div>

        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
          {task.title}
        </h1>
        {task.description ? (
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
            {task.description}
          </p>
        ) : (
          <p className="mt-2 text-sm italic text-slate-400">No description provided.</p>
        )}

        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-slate-500">Event</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{event?.name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Assignee</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {assignee?.name ?? "Unassigned"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Due date</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
              {task.due ? formatShortDate(task.due) : "No due date"}
            </dd>
          </div>
        </dl>
      </header>

      {(blockerTask || downstreamTasks.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Handoff links (enforced in Phase 4a)
            </h2>
            <p className="text-xs text-slate-500">
              Dependencies are recorded now; automatic locking and file handoff arrive in Phase 4a.
            </p>
          </div>

          {blockerTask && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              Depends on{" "}
              <Link
                href={`/tasks/${blockerTask.id}`}
                className="font-semibold underline underline-offset-2"
              >
                {blockerTask.title}
              </Link>{" "}
              ({TASK_STATUS_META[blockerTask.status].label}).
            </div>
          )}

          {downstreamTasks.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Tasks referencing this task:
              </p>
              {downstreamTasks.map((next) => (
                <Link
                  key={next.id}
                  href={`/tasks/${next.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-900">{next.title}</span>
                  <span className="text-xs text-slate-500">
                    {portfolios.find((p) => p.id === next.portfolio_id)?.name}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-3">
          <h2 className="text-base font-semibold text-slate-900">
            Activity and comments ({updates.length})
          </h2>

          <ol className="mt-4 space-y-3">
            {updates.map((upd) => {
              const fromMeta = upd.from_status
                ? TASK_STATUS_META[upd.from_status as TaskStatus]
                : null;
              const toMeta = upd.to_status
                ? TASK_STATUS_META[upd.to_status as TaskStatus]
                : null;

              return (
                <li
                  key={upd.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {findAuthorName(upd.author_id)}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {formatDateTime(upd.created_at)}
                    </span>
                  </div>

                  {fromMeta && toMeta && (
                    <p className="mt-1.5 text-[11px] font-medium text-slate-600">
                      {fromMeta.label} → {toMeta.label}
                    </p>
                  )}

                  {upd.comment && (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-700">
                      {upd.comment}
                    </p>
                  )}
                </li>
              );
            })}

            {updates.length === 0 && (
              <li className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No comments or status updates yet.
              </li>
            )}
          </ol>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Update status
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              In Phase 3b, assigned coordinators, the portfolio lead, and the chair can move tasks between To do and In progress.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy || !canToggleTodo || task.status === "todo"}
                onClick={() => handleStatusMove("todo")}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  task.status === "todo"
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                To do
              </button>
              <button
                type="button"
                disabled={busy || !canToggleInProgress || task.status === "in_progress"}
                onClick={() => handleStatusMove("in_progress")}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  task.status === "in_progress"
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                In progress
              </button>
            </div>
            {!canToggleTodo && !canToggleInProgress && (
              <p className="mt-2 text-xs text-slate-500">
                View only — you can update status on tasks assigned to you (or in your portfolio if you are a lead).
              </p>
            )}
          </div>

          <form onSubmit={handleAddComment} className="space-y-3 border-t border-slate-200 pt-4">
            <label htmlFor="update-comment" className="block text-sm font-medium text-slate-900">
              Add comment
            </label>
            <textarea
              id="update-comment"
              rows={3}
              required
              disabled={!canComment || busy}
              maxLength={2000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={
                canComment
                  ? "Share progress notes or questions..."
                  : "Only the assignee, portfolio lead, or chair can comment on this task."
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
            <button
              type="submit"
              disabled={!canComment || busy || !comment.trim()}
              className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Posting..." : "Post comment"}
            </button>
          </form>

          <div className="space-y-2 border-t border-slate-200 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Approval actions (Phase 4a)
            </p>
            <p className="text-xs text-slate-500">
              Submit, approval, and handoff controls are disabled until Phase 4a.
            </p>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-lg bg-slate-200 px-3 py-2 text-sm font-medium text-slate-500"
              >
                Submit for approval (Phase 4a)
              </button>
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-medium text-slate-400"
              >
                Approve (Phase 4a)
              </button>
              <button
                type="button"
                disabled
                className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-medium text-slate-400"
              >
                Request changes (Phase 4a)
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
