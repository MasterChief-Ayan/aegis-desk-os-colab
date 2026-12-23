import { describe, expect, it } from "vitest";

import type { SplitResult } from "@/lib/email-splitter";
import { GmailApiError } from "@/lib/gmail/gmail-api.server";
import type { GmailMessage } from "@/lib/gmail/message";
import {
  checkMailboxes,
  processJob,
  runIntakeBatch,
  type IntakeDeps,
  type IntakeJob,
  type IntakeStore,
  type MailAi,
  type MailSource,
  type ProcessedMail,
} from "@/lib/intake/processor";

const AGENCY = "agency-a";
const STARTED = new Date("2026-12-14T00:00:00Z");
const b64url = (text: string) => Buffer.from(text, "utf8").toString("base64url");

function gmailMessage(
  id: string,
  from: string,
  subject: string,
  body: string,
  at = "2026-12-14T10:00:00Z",
): GmailMessage {
  return {
    id,
    threadId: `thread-${id}`,
    internalDate: String(new Date(at).getTime()),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: from },
        { name: "Subject", value: subject },
      ],
      body: { data: b64url(body) },
    },
  };
}

function setup(
  options: {
    enabled?: boolean;
    lastHistoryId?: string | null;
    messages?: GmailMessage[];
    split?: Partial<SplitResult>;
  } = {},
) {
  const stored: ProcessedMail[] = [];
  const queued: string[] = [];
  const events: string[] = [];
  let historyId = options.lastHistoryId === undefined ? "100" : options.lastHistoryId;
  const messages = new Map((options.messages ?? []).map((m) => [m.id, m]));

  const store: IntakeStore = {
    claimJobs: async () => [],
    completeJob: async (id, note) => void events.push(`done:${id}:${note}`),
    failJob: async (id, error, giveUp) =>
      void events.push(`fail:${id}:${giveUp ? "stop" : "retry"}:${error}`),
    releaseJob: async (id) => void events.push(`release:${id}`),
    enqueueMessageJobs: async (_agency, ids) => void queued.push(...ids),
    getMailbox: async () => ({
      agencyId: AGENCY,
      emailAddress: "inbox@agency.example",
      refreshTokenCiphertext: "v1.x.y",
      lastHistoryId: historyId,
    }),
    saveHistoryId: async (_agency, id) => void (historyId = id),
    markMailboxNeedsReconnect: async () => void events.push("needs_reconnect"),
    setMailboxError: async (_agency, error) => void events.push(`mailbox_error:${error}`),
    listCheckableAgencies: async () => [AGENCY],
    getIntakeState: async () => ({
      enabled: options.enabled ?? true,
      startedAt: options.enabled === false ? null : STARTED,
    }),
    messageExists: async (_agency, id) => stored.some((m) => m.gmailMessageId === id),
    loadDirectory: async () => ({
      students: [
        {
          id: "s1",
          code: "STU-0001",
          displayName: "Priya Sharma",
          status: "active",
          mergedInto: null,
        },
        {
          id: "s2",
          code: "STU-0002",
          displayName: "Rahul Verma",
          status: "active",
          mergedInto: null,
        },
      ],
      identifiers: [
        { studentId: "s1", type: "email", value: "priya@example.com", relationship: "self" },
      ],
    }),
    storeProcessedMail: async (mail) => void stored.push(mail),
  };
  const source: MailSource = {
    accessToken: async () => "access",
    newMessageIds: async () => ({
      messageIds: ["m1", "m2"],
      latestHistoryId: "105",
      expired: false,
    }),
    recentInboxMessageIds: async () => ["r1"],
    currentHistoryId: async () => "200",
    message: async (_token, id) => {
      const message = messages.get(id);
      if (!message) throw new GmailApiError(404, "not found");
      return message;
    },
  };
  const ai: MailAi = {
    classify: async () => ({ destination: "general", reason: "Routine question" }) as never,
    split: async () => ({
      items: [
        {
          topic: "fees",
          summary: "Asks about fees",
          concernLevel: "none",
          concernReason: null,
          evidenceChecked: true,
        },
      ],
      mentionsMultipleStudents: false,
      inventedQuotes: 0,
      ...options.split,
    }),
  };
  const deps: IntakeDeps = { store, source, ai };
  return { deps, stored, queued, events, getHistoryId: () => historyId };
}

const job = (kind: IntakeJob["kind"], payload: IntakeJob["payload"] = {}, id = 1): IntakeJob => ({
  id,
  agencyId: AGENCY,
  kind,
  payload,
  attempts: 1,
});

describe("intake: checking the mailbox", () => {
  it("queues each new email and moves the mailbox position forward", async () => {
    const t = setup();
    const result = await processJob(job("history"), t.deps);
    expect(result.outcome).toBe("enqueued");
    expect(t.queued).toEqual(["m1", "m2"]);
    expect(t.getHistoryId()).toBe("105");
  });

  it("on the first notice after connecting, starts from now and pulls in no older mail", async () => {
    const t = setup({ lastHistoryId: null });
    await processJob(job("history"), t.deps);
    expect(t.queued).toEqual([]);
    expect(t.getHistoryId()).toBe("200");
  });

  it("does nothing while the founder has intake switched off", async () => {
    const t = setup({ enabled: false });
    expect((await processJob(job("history"), t.deps)).outcome).toBe("skipped");
    expect(t.queued).toEqual([]);
  });

  it("falls back to recent inbox mail when Gmail no longer has the history", async () => {
    const t = setup();
    t.deps.source.newMessageIds = async () => ({
      messageIds: [],
      latestHistoryId: "100",
      expired: true,
    });
    await processJob(job("history"), t.deps);
    expect(t.queued).toEqual(["r1"]);
    expect(t.getHistoryId()).toBe("200");
  });
});

describe("intake: processing one email", () => {
  it("stores a matched email with its topics, and keeps no email text", async () => {
    const t = setup({
      messages: [
        gmailMessage(
          "m1",
          "Priya <PRIYA@example.com>",
          "Fees question",
          "SECRET BODY: how much are fees?",
        ),
      ],
    });
    const result = await processJob(job("message", { messageId: "m1" }), t.deps);
    expect(result.outcome).toBe("stored");
    const mail = t.stored[0]!;
    expect(mail.match).toMatchObject({ status: "matched", studentId: "s1" });
    expect(mail.fromAddress).toBe("priya@example.com");
    expect(mail.gmailThreadId).toBe("thread-m1");
    expect(mail.subItems).toHaveLength(1);
    expect(JSON.stringify(mail)).not.toContain("SECRET BODY");
  });

  it("leaves an unknown sender unsure, for a person to assign", async () => {
    const t = setup({
      messages: [gmailMessage("m1", "someone@else.example", "Hello", "Question about Rahul Verma")],
    });
    await processJob(job("message", { messageId: "m1" }), t.deps);
    expect(t.stored[0]!.match.status).toBe("unsure");
    expect(t.stored[0]!.match.suggestionIds).toContain("s2");
  });

  it("asks a person when a known sender writes about more than one student", async () => {
    const t = setup({
      messages: [
        gmailMessage("m1", "priya@example.com", "Two students", "Update for me and my friend"),
      ],
      split: { mentionsMultipleStudents: true },
    });
    await processJob(job("message", { messageId: "m1" }), t.deps);
    expect(t.stored[0]!.match).toMatchObject({ status: "unsure", suggestionIds: ["s1"] });
  });

  it("sends an email with a medium or high concern to Flagged, whatever the lane suggestion", async () => {
    const t = setup({
      messages: [gmailMessage("m1", "priya@example.com", "IELTS", "My test was in 2021")],
      split: {
        items: [
          {
            topic: "fees",
            summary: "Fees",
            concernLevel: "low",
            concernReason: "minor",
            evidenceChecked: true,
          },
          {
            topic: "english_test",
            summary: "IELTS",
            concernLevel: "high",
            concernReason: "Test date looks old",
            evidenceChecked: true,
          },
        ],
      },
    });
    await processJob(job("message", { messageId: "m1" }), t.deps);
    expect(t.stored[0]!.folderKey).toBe("flagged");
    expect(t.stored[0]!.faultDetail).toBe("Test date looks old");
  });

  it("skips mail received before intake was switched on", async () => {
    const t = setup({
      messages: [
        gmailMessage("m1", "priya@example.com", "Old", "old mail", "2026-12-01T00:00:00Z"),
      ],
    });
    expect((await processJob(job("message", { messageId: "m1" }), t.deps)).outcome).toBe("skipped");
    expect(t.stored).toEqual([]);
  });

  it("stores an email only once even if its job runs twice", async () => {
    const t = setup({ messages: [gmailMessage("m1", "priya@example.com", "Fees", "fees?")] });
    await processJob(job("message", { messageId: "m1" }), t.deps);
    expect((await processJob(job("message", { messageId: "m1" }), t.deps)).outcome).toBe("skipped");
    expect(t.stored).toHaveLength(1);
  });
});

describe("intake: runs, retries and failures", () => {
  it("completes good jobs and records failures for retry", async () => {
    const t = setup({ messages: [gmailMessage("m1", "priya@example.com", "Fees", "fees?")] });
    t.deps.store.claimJobs = async () => [
      job("message", { messageId: "m1" }, 1),
      job("message", { messageId: "missing" }, 2),
    ];
    const result = await runIntakeBatch(t.deps, { limit: 10, timeBudgetMs: 10_000 });
    expect(result).toMatchObject({ claimed: 2, stored: 1, failed: 1 });
    expect(t.events).toContain("done:1:Stored and matched");
    expect(t.events.find((e) => e.startsWith("fail:2"))).toMatch(/^fail:2:retry:GmailApiError/);
  });

  it("stops retrying and asks for reconnection when mailbox access was removed", async () => {
    const t = setup();
    t.deps.source.accessToken = async () => {
      throw new GmailApiError(401, "Google returned HTTP 401.");
    };
    t.deps.store.claimJobs = async () => [job("history")];
    await runIntakeBatch(t.deps, { limit: 10, timeBudgetMs: 10_000 });
    expect(t.events).toContain("needs_reconnect");
    expect(t.events.some((e) => e.startsWith("fail:1:stop"))).toBe(true);
  });

  it("gives back jobs it has no time left for, without using an attempt", async () => {
    const t = setup();
    t.deps.store.claimJobs = async () => [job("history", {}, 1), job("history", {}, 2)];
    await runIntakeBatch(t.deps, { limit: 10, timeBudgetMs: -1 });
    expect(t.events).toEqual(["release:1", "release:2"]);
  });

  it("an AI failure is recorded without any email text", async () => {
    const t = setup({
      messages: [gmailMessage("m1", "priya@example.com", "Fees", "PRIVATE TEXT")],
    });
    t.deps.ai.split = async () => {
      throw new Error("The AI provider returned HTTP 503.");
    };
    t.deps.store.claimJobs = async () => [job("message", { messageId: "m1" })];
    await runIntakeBatch(t.deps, { limit: 10, timeBudgetMs: 10_000 });
    const failure = t.events.find((e) => e.startsWith("fail:"))!;
    expect(failure).toContain("HTTP 503");
    expect(failure).not.toContain("PRIVATE TEXT");
  });
});

describe("intake: checking inboxes without Pub/Sub", () => {
  it("asks each connected inbox for new mail and queues it", async () => {
    const t = setup();
    const result = await checkMailboxes(t.deps);
    expect(result).toEqual({ checked: 1, queued: 2, failed: 0 });
    expect(t.queued).toEqual(["m1", "m2"]);
    expect(t.events).toContain("mailbox_error:null");
  });

  it("shows a friendly problem on the card when a check fails, without stopping others", async () => {
    const t = setup();
    t.deps.source.newMessageIds = async () => {
      throw new GmailApiError(503, "Google returned HTTP 503.");
    };
    const result = await checkMailboxes(t.deps);
    expect(result.failed).toBe(1);
    expect(t.events).toContain("mailbox_error:Could not check the inbox. Will try again.");
  });

  it("asks for reconnection when Gmail access was removed", async () => {
    const t = setup();
    t.deps.source.accessToken = async () => {
      throw new GmailApiError(401, "Google returned HTTP 401.");
    };
    await checkMailboxes(t.deps);
    expect(t.events).toContain("needs_reconnect");
  });
});
