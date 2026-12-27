"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import TaskForm from "@/components/TaskForm";
import {
  canCommentOnTask,
  canEditTaskFields,
  type MembershipContext,
  type TaskStatus,
} from "@/lib/permissions";
import {
  ALLOWED_TASK_FILE_MIME_TYPES,
  MAX_TASK_FILE_BYTES,
  TASK_FILE_BUCKET,
} from "@/lib/storage";
import { createBrowserSupabaseClient } from "@/lib/supabase";
import {
  formatShortDate,
  TASK_STATUS_META,
  type ClubEventRow,
  type ClubMemberRow,
  type PortfolioRow,
  type TaskRow,
  type TaskUpdateRow,
} from "@/lib/tasks";
import {
  checkWorkflowTransition,
  isBlockedUntilApproved,
  type WorkflowTaskState,
} from "@/lib/workflow";

interface BlockerProof {
  taskId: string;
  title: string;
  fileUrl: string | null;
  link: string | null;
}

interface TaskDetailClientProps {
  actor: MembershipContext;
  initialTask: TaskRow;
  initialUpdates: TaskUpdateRow[];
  events: ClubEventRow[];
  portfolios: PortfolioRow[];
  members: ClubMemberRow[];
  allTasks: TaskRow[];
  submissionFileUrl: string | null;
  blockerProof: BlockerProof | null;
}

interface TransitionOptions {
  comment?: string;
  filePath?: string | null;
  link?: string | null;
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
  submissionFileUrl,
  blockerProof,
}: TaskDetailClientProps) {
  const router = useRouter();
  const [task, setTask] = useState<TaskRow>(initialTask);
  const [updates, setUpdates] = useState<TaskUpdateRow[]>(initialUpdates);
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [proofLink, setProofLink] = useState("");
  const [proofComment, setProofComment] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const taskTarget = {
    clubId: task.club_id,
    portfolioId: task.portfolio_id,
    assigneeId: task.assignee_id,
    status: task.status,
    needsChairApproval: task.needs_chair_approval,
  };

  const canEdit = canEditTaskFields(actor, taskTarget);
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

  const workflowState: WorkflowTaskState = {
    clubId: task.club_id,
    portfolioId: task.portfolio_id,
    assigneeId: task.assignee_id,
    assigneeRole: assignee?.role ?? null,
    status: task.status,
    needsChairApproval: task.needs_chair_approval,
    blockedBy: task.blocked_by,
    blockerStatus: blockerTask?.status ?? null,
    submissionFilePath: task.submission_file_path,
    submissionLink: task.submission_link,
  };

  const isLocked = isBlockedUntilApproved(workflowState);

  const canStart = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "in_progress",
  }).ok;
  const canMoveToTodo = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "todo",
  }).ok;
  const canSubmitForApproval = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "submitted",
    filePath: "proof",
  }).ok;
  const canApproveAsLead = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "lead_approved",
  }).ok;
  const canApproveFinal = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "approved",
  }).ok;
  const approveTarget: "lead_approved" | "approved" | null = canApproveAsLead
    ? "lead_approved"
    : canApproveFinal
      ? "approved"
      : null;
  const canRequestChanges = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "changes_requested",
    comment: "reason",
  }).ok;

  const submitNowDecision = checkWorkflowTransition({
    actor,
    task: workflowState,
    toStatus: "submitted",
    comment: proofComment,
    filePath: selectedFile ? selectedFile.name : null,
    link: proofLink.trim() || null,
  });

  const postTransition = async (
    toStatus: TaskStatus,
    options: TransitionOptions = {}
  ): Promise<boolean> => {
    try {
      const response = await fetch(`/api/tasks/${task.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: toStatus,
          comment: options.comment ?? "",
          filePath: options.filePath ?? null,
          link: options.link ?? null,
        }),
      });

      const data = (await response.json()) as {
        task?: TaskRow;
        update?: TaskUpdateRow | null;
        error?: string;
      };

      if (!response.ok || !data.task) {
        setError(data.error || "Could not update task status.");
        return false;
      }

      setTask(data.task);
      if (data.update) {
        setUpdates((prev) => [...prev, data.update!]);
      }
      setNotice(`Status updated to ${TASK_STATUS_META[toStatus].label}.`);
      router.refresh();
      return true;
    } catch {
      setError("Network error while updating status.");
      return false;
    }
  };

  const handleTransition = async (
    toStatus: TaskStatus,
    options: TransitionOptions = {}
  ) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const ok = await postTransition(toStatus, options);
      if (ok && toStatus === "changes_requested") {
        setReviewComment("");
      }
      if (ok && toStatus === "approved") {
        setReviewComment("");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitWork = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const link = proofLink.trim();
    if (!selectedFile && !link) {
      setError("Attach a file or paste a link as proof before submitting.");
      return;
    }

    if (selectedFile) {
      if (
        !(ALLOWED_TASK_FILE_MIME_TYPES as readonly string[]).includes(
          selectedFile.type
        )
      ) {
        setError("File must be a PNG, JPG, WEBP, GIF, or PDF.");
        return;
      }
      if (selectedFile.size > MAX_TASK_FILE_BYTES) {
        setError("File must be 5 MB or smaller.");
        return;
      }
    }

    setBusy(true);
    try {
      let uploadedPath: string | null = null;

      if (selectedFile) {
        try {
          const supabase = createBrowserSupabaseClient();
          const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
          const randomPart =
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          uploadedPath = `${actor.clubId}/${task.id}/${randomPart}-${safeName}`;
          const { error: uploadError } = await supabase.storage
            .from(TASK_FILE_BUCKET)
            .upload(uploadedPath, selectedFile, {
              contentType: selectedFile.type,
              upsert: false,
            });

          if (uploadError) {
            setError(`Could not upload file: ${uploadError.message}`);
            return;
          }
        } catch (uploadErr) {
          setError(
            uploadErr instanceof Error
              ? uploadErr.message
              : "Could not upload file."
          );
          return;
        }
      }

      const ok = await postTransition("submitted", {
        comment: proofComment.trim(),
        filePath: uploadedPath,
        link: link || null,
      });

      if (ok) {
        setSelectedFile(null);
        setProofLink("");
        setProofComment("");
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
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

  const showSubmitForm = canSubmitForApproval;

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
              Needs chair approval
            </span>
          )}
          {isLocked && task.blocked_by && (
            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
              Locked by dependency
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

      {(task.submission_file_path || task.submission_link) && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-2">
          <h2 className="text-base font-semibold text-slate-900">Submission proof</h2>
          {task.submission_file_path && (
            <p className="text-sm text-slate-700">
              File:{" "}
              {submissionFileUrl ? (
                <a
                  href={submissionFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-slate-900 underline underline-offset-2"
                >
                  Open submitted file ({task.submission_file_path.split("/").pop()})
                </a>
              ) : (
                <span className="break-all text-slate-600">
                  {task.submission_file_path}
                </span>
              )}
            </p>
          )}
          {task.submission_link && (
            <p className="text-sm text-slate-700">
              Link:{" "}
              <a
                href={task.submission_link}
                target="_blank"
                rel="noreferrer"
                className="break-all font-medium text-slate-900 underline underline-offset-2"
              >
                {task.submission_link}
              </a>
            </p>
          )}
        </section>
      )}

      {(blockerTask || downstreamTasks.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Handoff</h2>
            <p className="text-xs text-slate-500">
              A dependent task unlocks only after its prerequisite task is approved.
            </p>
          </div>

          {blockerTask && blockerTask.status === "approved" && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900 space-y-2">
              <p>
                Unlocked by{" "}
                <Link
                  href={`/tasks/${blockerTask.id}`}
                  className="font-semibold underline underline-offset-2"
                >
                  {blockerTask.title}
                </Link>{" "}
                (approved). Approved handoff files and links:
              </p>
              {blockerProof?.fileUrl && (
                <a
                  href={blockerProof.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block font-medium underline underline-offset-2"
                >
                  Open approved file
                  {blockerTask.submission_file_path
                    ? ` (${blockerTask.submission_file_path.split("/").pop()})`
                    : ""}
                </a>
              )}
              {!blockerProof?.fileUrl && blockerTask.submission_file_path && (
                <p className="break-all text-xs">{blockerTask.submission_file_path}</p>
              )}
              {blockerProof?.link && (
                <a
                  href={blockerProof.link}
                  target="_blank"
                  rel="noreferrer"
                  className="block break-all font-medium underline underline-offset-2"
                >
                  {blockerProof.link}
                </a>
              )}
              {!blockerTask.submission_file_path && !blockerTask.submission_link && (
                <p className="text-xs">No file or link was attached to that task.</p>
              )}
            </div>
          )}

          {blockerTask && blockerTask.status !== "approved" && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              Locked: depends on{" "}
              <Link
                href={`/tasks/${blockerTask.id}`}
                className="font-semibold underline underline-offset-2"
              >
                {blockerTask.title}
              </Link>{" "}
              ({TASK_STATUS_META[blockerTask.status].label}). This task cannot start
              until that task is approved.
            </div>
          )}

          {downstreamTasks.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Tasks that unlock when this task is approved:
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

                  {(upd.file_path || upd.link) && (
                    <div className="mt-1.5 space-y-1 text-xs">
                      {upd.file_path && (
                        <p className="break-all text-slate-500">
                          File: {upd.file_path.split("/").pop()}
                        </p>
                      )}
                      {upd.link && (
                        <a
                          href={upd.link}
                          target="_blank"
                          rel="noreferrer"
                          className="block break-all font-medium text-slate-700 underline underline-offset-2"
                        >
                          {upd.link}
                        </a>
                      )}
                    </div>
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
          <div className="space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Workflow</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                todo → in progress → submitted → approved (with optional lead and chair
                review).
              </p>
            </div>

            {task.status === "todo" && (
              <div className="space-y-2">
                {canStart ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition("in_progress")}
                    className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    Start work
                  </button>
                ) : (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {isLocked
                      ? "Blocked until the prerequisite task is approved."
                      : "Only the assignee, portfolio lead, or chair can start this task."}
                  </p>
                )}
              </div>
            )}

            {task.status === "in_progress" && (
              <div className="space-y-3">
                {canMoveToTodo && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition("todo")}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Move back to To do
                  </button>
                )}
                {!canMoveToTodo && (
                  <p className="text-xs text-slate-500">
                    Work is in progress.
                  </p>
                )}
              </div>
            )}

            {task.status === "changes_requested" && (
              <div className="space-y-2">
                {canStart && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTransition("in_progress")}
                    className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    Resume work
                  </button>
                )}
                {!canStart && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    Changes were requested. Only the assignee can resume and resubmit.
                  </p>
                )}
              </div>
            )}

            {showSubmitForm &&
              (task.status === "in_progress" || task.status === "changes_requested") && (
                <form
                  onSubmit={handleSubmitWork}
                  className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                >
                  <p className="text-sm font-medium text-slate-900">
                    {task.status === "changes_requested"
                      ? "Resubmit for approval"
                      : "Submit for approval"}
                  </p>
                  <p className="text-xs text-slate-500">
                    Attach a file (PNG, JPG, WEBP, GIF, or PDF up to 5 MB) or add a link
                    as proof.
                  </p>

                  <div>
                    <label
                      htmlFor="proof-file"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Proof file
                    </label>
                    <input
                      id="proof-file"
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                      disabled={busy}
                      onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 file:mr-2 file:rounded-md file:border-0 file:bg-slate-900 file:px-2 file:py-1 file:text-xs file:text-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="proof-link"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Or proof link
                    </label>
                    <input
                      id="proof-link"
                      type="url"
                      disabled={busy}
                      value={proofLink}
                      onChange={(e) => setProofLink(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="proof-comment"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Note (optional)
                    </label>
                    <textarea
                      id="proof-comment"
                      rows={2}
                      maxLength={2000}
                      disabled={busy}
                      value={proofComment}
                      onChange={(e) => setProofComment(e.target.value)}
                      placeholder="What should the reviewer know?"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy || !submitNowDecision.ok}
                    className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy
                      ? "Submitting..."
                      : task.status === "changes_requested"
                        ? "Resubmit for approval"
                        : "Submit for approval"}
                  </button>
                  {!submitNowDecision.ok && (
                    <p className="text-xs text-slate-500">
                      {submitNowDecision.reason}
                    </p>
                  )}
                </form>
              )}

            {(approveTarget || canRequestChanges) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (approveTarget) {
                    handleTransition(approveTarget, { comment: reviewComment.trim() });
                  }
                }}
                className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
              >
                <p className="text-sm font-medium text-slate-900">Review submission</p>
                <div>
                  <label
                    htmlFor="review-comment"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Review comment {canRequestChanges ? "(required to request changes)" : "(optional)"}
                  </label>
                  <textarea
                    id="review-comment"
                    rows={3}
                    maxLength={2000}
                    disabled={busy}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Share feedback or approval notes..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {approveTarget && (
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full rounded-lg bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      {approveTarget === "lead_approved"
                        ? "Approve as lead"
                        : "Approve"}
                    </button>
                  )}
                  {canRequestChanges && (
                    <button
                      type="button"
                      disabled={busy || !reviewComment.trim()}
                      onClick={() =>
                        handleTransition("changes_requested", {
                          comment: reviewComment.trim(),
                        })
                      }
                      className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Request changes
                    </button>
                  )}
                </div>
              </form>
            )}

            {(task.status === "submitted" || task.status === "lead_approved") &&
              !approveTarget &&
              !canRequestChanges && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Waiting for review by the portfolio lead / chair.
                </p>
              )}

            {task.status === "approved" && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                This task is approved and complete.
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
        </section>
      </div>
    </div>
  );
}
