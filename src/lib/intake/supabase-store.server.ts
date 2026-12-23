// The intake queue and mail storage, backed by Supabase (service role). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { IntakeJob, IntakeStore, Mailbox, ProcessedMail } from "@/lib/intake/processor";

type Admin = SupabaseClient<Database>;

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error)
    throw new Error(`Database error while ${what}: ${result.error.message}`.slice(0, 280));
  return result.data;
}

export function createSupabaseIntakeStore(db: Admin): IntakeStore {
  return {
    async claimJobs(limit) {
      const rows =
        check(await db.rpc("claim_intake_jobs", { _limit: limit }), "claiming jobs") ?? [];
      return rows.map((row): IntakeJob => ({
        id: row.id,
        agencyId: row.agency_id,
        kind: row.kind === "history" ? "history" : "message",
        payload: (row.payload ?? {}) as IntakeJob["payload"],
        attempts: row.attempts,
      }));
    },
    async completeJob(jobId, note) {
      check(
        await db.rpc("complete_intake_job", { _job_id: jobId, _note: note ?? "" }),
        "completing a job",
      );
    },
    async failJob(jobId, error, giveUp = false) {
      check(
        await db.rpc("fail_intake_job", { _job_id: jobId, _error: error, _give_up: giveUp }),
        "recording a failure",
      );
    },
    async releaseJob(jobId) {
      check(await db.rpc("release_intake_job", { _job_id: jobId }), "releasing a job");
    },
    async enqueueMessageJobs(agencyId, messageIds) {
      for (const messageId of messageIds) {
        check(
          await db.rpc("enqueue_intake_job", {
            _agency_id: agencyId,
            _kind: "message",
            _payload: { messageId },
            _dedupe_key: `${agencyId}:message:${messageId}`,
          }),
          "queueing an email",
        );
      }
    },
    async getMailbox(agencyId) {
      const row = check(
        await db
          .from("agency_mailboxes")
          .select("agency_id,email_address,refresh_token_ciphertext,last_history_id,status")
          .eq("agency_id", agencyId)
          .maybeSingle(),
        "reading the mailbox",
      );
      if (!row || row.status !== "connected" || !row.refresh_token_ciphertext) return null;
      return {
        agencyId: row.agency_id,
        emailAddress: row.email_address,
        refreshTokenCiphertext: row.refresh_token_ciphertext,
        lastHistoryId: row.last_history_id,
      } satisfies Mailbox;
    },
    async saveHistoryId(agencyId, historyId) {
      check(
        await db
          .from("agency_mailboxes")
          .update({ last_history_id: historyId, updated_at: new Date().toISOString() })
          .eq("agency_id", agencyId),
        "saving the mailbox position",
      );
    },
    async markMailboxNeedsReconnect(agencyId, reason) {
      check(
        await db
          .from("agency_mailboxes")
          .update({
            status: "needs_reconnect",
            last_error: reason.slice(0, 300),
            updated_at: new Date().toISOString(),
          })
          .eq("agency_id", agencyId)
          .eq("status", "connected"),
        "marking the mailbox for reconnection",
      );
    },
    async setMailboxError(agencyId, error) {
      let query = db
        .from("agency_mailboxes")
        .update({ last_error: error, updated_at: new Date().toISOString() })
        .eq("agency_id", agencyId);
      // Clearing touches the row only when there is something to clear (avoids a write per check).
      if (error === null) query = query.not("last_error", "is", null);
      check(await query, "saving the mailbox status");
    },
    async listCheckableAgencies() {
      const mailboxes = check(
        await db.from("agency_mailboxes").select("agency_id").eq("status", "connected"),
        "listing mailboxes",
      );
      const ids = (mailboxes ?? []).map((row) => row.agency_id);
      if (!ids.length) return [];
      const enabled = check(
        await db
          .from("ledger_transactions")
          .select("agency_id")
          .in("agency_id", ids)
          .eq("intake_enabled", true),
        "reading the intake switches",
      );
      return (enabled ?? []).map((row) => row.agency_id).filter((id): id is string => !!id);
    },
    async getIntakeState(agencyId) {
      const row = check(
        await db
          .from("ledger_transactions")
          .select("intake_enabled,intake_started_at")
          .eq("agency_id", agencyId)
          .maybeSingle(),
        "reading the intake switch",
      );
      return {
        enabled: row?.intake_enabled === true,
        startedAt: row?.intake_started_at ? new Date(row.intake_started_at) : null,
      };
    },
    async messageExists(agencyId, gmailMessageId) {
      const result = await db
        .from("mailroom_items")
        .select("id", { count: "exact", head: true })
        .eq("agency_id", agencyId)
        .eq("gmail_message_id", gmailMessageId);
      check({ data: null, error: result.error }, "checking for a stored email");
      return (result.count ?? 0) > 0;
    },
    async loadDirectory(agencyId) {
      const students = check(
        await db
          .from("students")
          .select("id,student_code,display_name,status,merged_into")
          .eq("agency_id", agencyId),
        "loading students",
      );
      const identifiers = check(
        await db
          .from("student_identifiers")
          .select("student_id,type,value,relationship")
          .eq("agency_id", agencyId)
          .eq("type", "email"),
        "loading student addresses",
      );
      return {
        students: (students ?? []).map((s) => ({
          id: s.id,
          code: s.student_code,
          displayName: s.display_name,
          status: s.status === "merged" ? ("merged" as const) : ("active" as const),
          mergedInto: s.merged_into,
        })),
        identifiers: (identifiers ?? []).map((i) => ({
          studentId: i.student_id,
          type: "email" as const,
          value: i.value,
          relationship: i.relationship,
        })),
      };
    },
    async storeProcessedMail(mail: ProcessedMail) {
      const payload = {
        agency_id: mail.agencyId,
        gmail_message_id: mail.gmailMessageId,
        gmail_thread_id: mail.gmailThreadId,
        received_at: mail.receivedAt,
        from_address: mail.fromAddress,
        subject: mail.subject,
        folder_key: mail.folderKey,
        fault_detail: mail.faultDetail,
        student_id: mail.match.studentId,
        match_reason: mail.match.reason,
        match_suggestion_ids: mail.match.suggestionIds,
        sub_items: mail.subItems.map((item) => ({
          position: item.position,
          topic: item.topic,
          summary: item.summary,
          concern_level: item.concernLevel,
          concern_reason: item.concernReason,
          evidence_checked: item.evidenceChecked,
        })),
      } satisfies Json;
      check(await db.rpc("store_processed_mail", { _mail: payload }), "storing the email");
    },
  };
}
