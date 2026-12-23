// Email intake: turns "the mailbox changed" into filed, split, matched mail items.
//
//   Gmail notice ─▶ "history" job ─▶ one "message" job per new email ─▶ processed mail item
//
// Jobs live in a database queue. If a step fails, the job is retried (up to 3 times, with a
// growing wait), then lands in "Could not process" for a person. Nothing is silently dropped.
// Each email is stored once even if it is processed twice. Email text is used in memory and
// never stored: only the sender, subject, short summaries and concern levels are kept.
import { normalizeAddress } from "@/lib/email-parsing";
import { needsAttention, type SplitResult, type SplitterEmail } from "@/lib/email-splitter";
import type { MailClassification } from "@/lib/mailroom-classification";
import { parseGmailMessage, type GmailMessage } from "@/lib/gmail/message";
import {
  matchStudent,
  type DirectoryIdentifier,
  type DirectoryStudent,
  type MatchResult,
} from "@/lib/student-matching";

export type IntakeJob = {
  id: number;
  agencyId: string;
  kind: "history" | "message";
  payload: { historyId?: string; messageId?: string };
  attempts: number;
};

export type Mailbox = {
  agencyId: string;
  emailAddress: string;
  refreshTokenCiphertext: string;
  lastHistoryId: string | null;
};

export type ProcessedMail = {
  agencyId: string;
  gmailMessageId: string;
  gmailThreadId: string;
  receivedAt: string;
  fromAddress: string;
  subject: string;
  folderKey: MailClassification["destination"];
  faultDetail: string | null;
  match: {
    status: "matched" | "unsure";
    studentId: string | null;
    reason: string;
    suggestionIds: string[];
  };
  subItems: {
    position: number;
    topic: SplitResult["items"][number]["topic"];
    summary: string;
    concernLevel: SplitResult["items"][number]["concernLevel"];
    concernReason: string | null;
    evidenceChecked: boolean;
  }[];
};

export interface IntakeStore {
  claimJobs(limit: number): Promise<IntakeJob[]>;
  completeJob(jobId: number, note?: string): Promise<void>;
  /** Records a failure. Retries later unless `giveUp` is set or attempts are used up. */
  failJob(jobId: number, error: string, giveUp?: boolean): Promise<void>;
  /** Gives a job back without using up an attempt. */
  releaseJob(jobId: number): Promise<void>;
  enqueueMessageJobs(agencyId: string, messageIds: string[]): Promise<void>;
  getMailbox(agencyId: string): Promise<Mailbox | null>;
  saveHistoryId(agencyId: string, historyId: string): Promise<void>;
  markMailboxNeedsReconnect(agencyId: string, reason: string): Promise<void>;
  /** Records (or, with null, clears) a problem checking the mailbox, shown on the intake card. */
  setMailboxError(agencyId: string, error: string | null): Promise<void>;
  /** Agencies with a connected mailbox and intake switched on. */
  listCheckableAgencies(): Promise<string[]>;
  getIntakeState(agencyId: string): Promise<{ enabled: boolean; startedAt: Date | null }>;
  messageExists(agencyId: string, gmailMessageId: string): Promise<boolean>;
  loadDirectory(
    agencyId: string,
  ): Promise<{ students: DirectoryStudent[]; identifiers: DirectoryIdentifier[] }>;
  storeProcessedMail(mail: ProcessedMail): Promise<void>;
}

export interface MailSource {
  accessToken(mailbox: Mailbox): Promise<string>;
  newMessageIds(
    accessToken: string,
    startHistoryId: string,
  ): Promise<{ messageIds: string[]; latestHistoryId: string; expired: boolean }>;
  recentInboxMessageIds(accessToken: string): Promise<string[]>;
  currentHistoryId(accessToken: string): Promise<string>;
  message(accessToken: string, messageId: string): Promise<GmailMessage>;
}

export interface MailAi {
  classify(text: string): Promise<MailClassification>;
  split(email: SplitterEmail): Promise<SplitResult>;
}

export type IntakeDeps = {
  store: IntakeStore;
  source: MailSource;
  ai: MailAi;
  log?: (event: string, details: Record<string, unknown>) => void;
};

/** Errors that mean "stop trying until a person fixes something", e.g. a revoked mailbox. */
export class PermanentIntakeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentIntakeError";
  }
}

export type JobOutcome = "stored" | "skipped" | "enqueued";

export async function processJob(
  job: IntakeJob,
  deps: IntakeDeps,
): Promise<{ outcome: JobOutcome; note: string }> {
  const { store, source } = deps;
  const intake = await store.getIntakeState(job.agencyId);
  if (!intake.enabled || !intake.startedAt)
    return { outcome: "skipped", note: "Intake is switched off for this agency" };

  const mailbox = await store.getMailbox(job.agencyId);
  if (!mailbox) return { outcome: "skipped", note: "No mailbox connected" };
  const accessToken = await source.accessToken(mailbox);

  if (job.kind === "history") {
    if (!mailbox.lastHistoryId) {
      // First notice after connecting: start from now, never backfill older mail.
      await store.saveHistoryId(job.agencyId, await source.currentHistoryId(accessToken));
      return { outcome: "skipped", note: "Started tracking the mailbox" };
    }
    const changes = await source.newMessageIds(accessToken, mailbox.lastHistoryId);
    const messageIds = changes.expired
      ? await source.recentInboxMessageIds(accessToken)
      : changes.messageIds;
    await store.enqueueMessageJobs(job.agencyId, messageIds);
    await store.saveHistoryId(
      job.agencyId,
      changes.expired ? await source.currentHistoryId(accessToken) : changes.latestHistoryId,
    );
    return { outcome: "enqueued", note: `${messageIds.length} new email(s) queued` };
  }

  const messageId = job.payload.messageId;
  if (!messageId) throw new PermanentIntakeError("The job has no message id.");
  if (await store.messageExists(job.agencyId, messageId))
    return { outcome: "skipped", note: "Already stored" };

  const email = parseGmailMessage(await source.message(accessToken, messageId));
  if (email.receivedAt < intake.startedAt) {
    return { outcome: "skipped", note: "Received before intake was switched on" };
  }

  const directory = await store.loadDirectory(job.agencyId);
  const splitterEmail: SplitterEmail = {
    subject: email.subject,
    body: email.body,
    attachments: email.attachments.map((a) => a.filename),
  };
  const emailText = `Subject: ${email.subject}\n${email.attachments.length ? `Attachments: ${splitterEmail.attachments.join(", ")}\n` : ""}\n${email.body}`;

  const [classification, split] = await Promise.all([
    deps.ai.classify(emailText),
    deps.ai.split(splitterEmail),
  ]);
  let match: MatchResult = matchStudent(
    { from: email.from, replyTo: email.replyTo, subject: email.subject, body: email.body },
    directory.students,
    directory.identifiers,
  );
  if (match.status === "matched" && split.mentionsMultipleStudents) {
    match = {
      status: "unsure",
      reason: "Unsure: the email seems to be about more than one student",
      suggestionIds: [match.studentId],
    };
  }

  const rank = { none: 0, low: 1, medium: 2, high: 3 } as const;
  const topConcern = split.items
    .filter((item) => needsAttention(item.concernLevel))
    .sort((a, b) => rank[b.concernLevel] - rank[a.concernLevel])[0];
  // A topic that needs attention always gets the email looked at, whatever the lane suggestion.
  const folderKey: ProcessedMail["folderKey"] =
    topConcern &&
    (classification.destination === "verified" || classification.destination === "general")
      ? "flagged"
      : classification.destination;

  await store.storeProcessedMail({
    agencyId: job.agencyId,
    gmailMessageId: email.messageId,
    gmailThreadId: email.threadId,
    receivedAt: email.receivedAt.toISOString(),
    fromAddress: normalizeAddress(email.from) ?? email.from.slice(0, 320),
    subject: email.subject,
    folderKey,
    faultDetail: topConcern?.concernReason?.slice(0, 500) ?? null,
    match:
      match.status === "matched"
        ? { status: "matched", studentId: match.studentId, reason: match.reason, suggestionIds: [] }
        : {
            status: "unsure",
            studentId: null,
            reason: match.reason,
            suggestionIds: match.suggestionIds,
          },
    subItems: split.items.slice(0, 12).map((item, index) => ({
      position: index + 1,
      topic: item.topic,
      summary: item.summary.slice(0, 240),
      concernLevel: item.concernLevel,
      concernReason: item.concernReason?.slice(0, 400) ?? null,
      evidenceChecked: item.evidenceChecked,
    })),
  });
  return {
    outcome: "stored",
    note: match.status === "matched" ? "Stored and matched" : "Stored, needs a person to assign",
  };
}

export type BatchResult = {
  claimed: number;
  stored: number;
  skipped: number;
  enqueued: number;
  failed: number;
};

/** Processes waiting jobs until the batch or the time budget runs out. Safe to run in parallel. */
export async function runIntakeBatch(
  deps: IntakeDeps,
  options: { limit: number; timeBudgetMs: number },
): Promise<BatchResult> {
  const started = Date.now();
  const result: BatchResult = { claimed: 0, stored: 0, skipped: 0, enqueued: 0, failed: 0 };
  const jobs = await deps.store.claimJobs(options.limit);
  result.claimed = jobs.length;

  for (const job of jobs) {
    if (Date.now() - started > options.timeBudgetMs) {
      // Out of time: hand the job back untouched for the next run.
      await deps.store.releaseJob(job.id);
      continue;
    }
    try {
      const { outcome, note } = await processJob(job, deps);
      await deps.store.completeJob(job.id, note);
      result[outcome] += 1;
    } catch (error) {
      result.failed += 1;
      const message = describeError(error);
      deps.log?.("intake_job_failed", {
        jobId: job.id,
        kind: job.kind,
        attempts: job.attempts,
        error: message,
      });
      const reconnect = isReconnectError(error);
      if (reconnect) await deps.store.markMailboxNeedsReconnect(job.agencyId, message);
      await deps.store.failJob(job.id, message, reconnect || error instanceof PermanentIntakeError);
    }
  }
  return result;
}

function isReconnectError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "needsReconnect" in error &&
    (error as { needsReconnect: unknown }).needsReconnect === true
  );
}

/** A short, safe description: never includes email content. */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 300);
  return "Unknown error";
}

export type CheckResult = { checked: number; queued: number; failed: number };

/**
 * Asks Gmail "anything new?" for every connected inbox and queues each new email.
 * This is how mail arrives when Google Pub/Sub is not set up (no card needed), and a safety
 * net when it is. Runs inside /api/intake/run, so nothing extra is stored per check.
 */
export async function checkMailboxes(deps: IntakeDeps): Promise<CheckResult> {
  const result: CheckResult = { checked: 0, queued: 0, failed: 0 };
  for (const agencyId of await deps.store.listCheckableAgencies()) {
    result.checked += 1;
    try {
      const { outcome, note } = await processJob(
        { id: 0, agencyId, kind: "history", payload: {}, attempts: 1 },
        deps,
      );
      if (outcome === "enqueued") result.queued += Number(/^(\d+)/.exec(note)?.[1] ?? 0);
      await deps.store.setMailboxError(agencyId, null);
    } catch (error) {
      result.failed += 1;
      const message = describeError(error);
      deps.log?.("mailbox_check_failed", { agencyId, error: message });
      if (isReconnectError(error)) await deps.store.markMailboxNeedsReconnect(agencyId, message);
      else await deps.store.setMailboxError(agencyId, "Could not check the inbox. Will try again.");
    }
  }
  return result;
}
