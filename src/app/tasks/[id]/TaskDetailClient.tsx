"use client";

import Link from "next/link";
import { useState } from "react";
import {
  getEventById,
  getMemberById,
  getPortfolioById,
  getTaskById,
  INITIAL_TASK_UPDATES,
  INITIAL_TASKS,
  TASK_STATUS_META,
  type Task,
  type TaskStatus,
  type TaskUpdate,
} from "@/lib/mock";

interface TaskDetailClientProps {
  initialTask: Task;
  initialUpdates: TaskUpdate[];
}

export default function TaskDetailClient({
  initialTask,
  initialUpdates,
}: TaskDetailClientProps) {
  const [task, setTask] = useState<Task>(initialTask);
  const [updates, setUpdates] = useState<TaskUpdate[]>(initialUpdates);
  const [comment, setComment] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const portfolio = getPortfolioById(task.portfolioId);
  const event = getEventById(task.eventId);
  const assignee = getMemberById(task.assigneeId);
  const blockerTask = getTaskById(task.blockedBy);
  const downstreamTasks = INITIAL_TASKS.filter((t) => t.blockedBy === task.id);
  const statusMeta = TASK_STATUS_META[task.status];
  const isLocked = Boolean(blockerTask && blockerTask.status !== "approved");

  const blockerFiles =
    blockerTask && blockerTask.status === "approved"
      ? INITIAL_TASK_UPDATES.filter(
          (u) => u.taskId === blockerTask.id && u.fileName
        )
      : [];

  const handleTransition = (nextStatus: TaskStatus, actionLabel: string) => {
    const cleanComment = comment.trim() || `${actionLabel} in sample preview.`;
    const newUpdate: TaskUpdate = {
      id: `upd-sample-${Date.now()}`,
      taskId: task.id,
      authorId: "mem-chair",
      comment: cleanComment,
      fileName: fileUrl.trim() ? fileUrl.trim().split("/").pop() || "attachment" : null,
      fileUrl: fileUrl.trim() || null,
      fromStatus: task.status,
      toStatus: nextStatus,
      createdAt: "Just now (sample)",
    };

    setTask((prev) => ({ ...prev, status: nextStatus }));
    setUpdates((prev) => [...prev, newUpdate]);
    setComment("");
    setFileUrl("");
    setNotice(
      `Preview updated to "${TASK_STATUS_META[nextStatus].label}". Real permissions and persistence arrive in Phase 4a.`
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/tasks"
          className="inline-flex items-center text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          ← Back to tasks
        </Link>
      </div>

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
          {task.needsChairApproval && (
            <span className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
              Needs chair approval
            </span>
          )}
        </div>

        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">
          {task.title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {task.description}
        </p>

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
            <dd className="mt-0.5 font-medium tabular-nums text-slate-900">{task.due}</dd>
          </div>
        </dl>
      </header>

      {(blockerTask || downstreamTasks.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">Handoff status</h2>

          {blockerTask && (
            <div
              className={`mt-3 rounded-lg border p-4 text-sm ${
                isLocked
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}
            >
              <p className="font-semibold">
                {isLocked
                  ? "Locked — waiting on upstream task approval"
                  : "Unlocked — upstream task approved"}
              </p>
              <p className="mt-1 text-xs">
                Depends on{" "}
                <Link
                  href={`/tasks/${blockerTask.id}`}
                  className="font-semibold underline underline-offset-2"
                >
                  {blockerTask.title}
                </Link>{" "}
                ({TASK_STATUS_META[blockerTask.status].label}).
              </p>
              {!isLocked && blockerFiles.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {blockerFiles.map((file) => (
                    <span
                      key={file.id}
                      className="inline-flex items-center rounded-md border border-emerald-300 bg-white px-2.5 py-1 font-mono text-xs text-emerald-800"
                    >
                      {file.fileName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {downstreamTasks.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Tasks unlocked when this task is approved:
              </p>
              {downstreamTasks.map((next) => (
                <Link
                  key={next.id}
                  href={`/tasks/${next.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm hover:bg-slate-50"
                >
                  <span className="font-medium text-slate-900">{next.title}</span>
                  <span className="text-xs text-slate-500">
                    {getPortfolioById(next.portfolioId)?.name}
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
            Activity and updates ({updates.length})
          </h2>

          <ol className="mt-4 space-y-4">
            {updates.map((upd) => {
              const author = getMemberById(upd.authorId);
              const fromMeta = upd.fromStatus ? TASK_STATUS_META[upd.fromStatus] : null;
              const toMeta = upd.toStatus ? TASK_STATUS_META[upd.toStatus] : null;

              return (
                <li
                  key={upd.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {author?.name ?? "Club Member"}
                    </span>
                    <span className="text-slate-500">{upd.createdAt}</span>
                  </div>

                  {fromMeta && toMeta && (
                    <p className="mt-1.5 text-[11px] font-medium text-slate-600">
                      {fromMeta.label} → {toMeta.label}
                    </p>
                  )}

                  <p className="mt-1.5 text-sm text-slate-700">{upd.comment}</p>

                  {upd.fileName && (
                    <p className="mt-2 inline-flex items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-slate-700">
                      {upd.fileName}
                    </p>
                  )}
                </li>
              );
            })}

            {updates.length === 0 && (
              <li className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                No updates yet. Use the sample action panel to preview one.
              </li>
            )}
          </ol>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900">
            Update or review
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Sample mode — buttons update local state only.
          </p>

          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="update-comment" className="block text-sm font-medium text-slate-700">
                Comment
              </label>
              <textarea
                id="update-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add review feedback or handoff notes..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="update-file" className="block text-sm font-medium text-slate-700">
                File name or link (optional)
              </label>
              <input
                id="update-file"
                type="text"
                value={fileUrl}
                onChange={(e) => setFileUrl(e.target.value)}
                placeholder="https://... or poster-final.pdf"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleTransition("submitted", "Submitted work")}
                className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {isLocked ? "Locked until handoff approved" : "Submit for approval"}
              </button>
              <button
                type="button"
                onClick={() => handleTransition("approved", "Approved task")}
                className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() =>
                  handleTransition("changes_requested", "Requested changes")
                }
                className="w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100"
              >
                Request changes
              </button>
            </div>

            {notice && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                {notice}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
