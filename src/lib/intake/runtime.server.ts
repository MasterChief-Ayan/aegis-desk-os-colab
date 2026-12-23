// Wires intake together for the real server: Supabase (service role), Gmail and the AI provider.
// Server only. Every outside service is created here so the processor itself stays testable.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createStructuredGenerator } from "@/lib/ai-provider.server";
import { splitEmail } from "@/lib/email-splitter";
import { GmailApi } from "@/lib/gmail/gmail-api.server";
import type { GmailPushNotice } from "@/lib/gmail/push";
import { readIntakeConfig, type IntakeConfig } from "@/lib/intake/config.server";
import {
  checkMailboxes,
  runIntakeBatch,
  type IntakeDeps,
  type MailSource,
} from "@/lib/intake/processor";
import { createSupabaseIntakeStore } from "@/lib/intake/supabase-store.server";
import { classifyMail } from "@/lib/mail-classifier";
import { decryptSecret, encryptSecret } from "@/lib/security/token-crypto";

const log = (event: string, details: Record<string, unknown>) =>
  console.warn(JSON.stringify({ at: new Date().toISOString(), event, ...details }));

export function gmailApi(config: IntakeConfig = readIntakeConfig()) {
  return new GmailApi(config.google);
}

function mailSource(config: IntakeConfig, gmail: GmailApi): MailSource {
  return {
    accessToken: async (mailbox) =>
      gmail.accessToken(
        await decryptSecret(mailbox.refreshTokenCiphertext, config.tokenEncryptionKey),
      ),
    newMessageIds: (token, start) => gmail.newMessageIds(token, start),
    recentInboxMessageIds: (token) => gmail.recentInboxMessageIds(token),
    currentHistoryId: async (token) => (await gmail.profile(token)).historyId,
    message: (token, id) => gmail.message(token, id),
  };
}

export function intakeDeps(config: IntakeConfig = readIntakeConfig()): IntakeDeps {
  const generate = createStructuredGenerator();
  return {
    store: createSupabaseIntakeStore(supabaseAdmin),
    source: mailSource(config, gmailApi(config)),
    ai: {
      classify: (text) => classifyMail(text, generate),
      split: (email) => splitEmail(email, generate),
    },
    log,
  };
}

/** A verified Gmail notice: queue one "check for new mail" job for the agency that owns the mailbox. */
export async function queueMailboxCheck(notice: GmailPushNotice): Promise<boolean> {
  const { data: mailbox } = await supabaseAdmin
    .from("agency_mailboxes")
    .select("agency_id")
    .eq("email_address", notice.emailAddress)
    .eq("status", "connected")
    .maybeSingle();
  if (!mailbox) return false;
  const { error } = await supabaseAdmin.rpc("enqueue_intake_job", {
    _agency_id: mailbox.agency_id,
    _kind: "history",
    _payload: { historyId: notice.historyId },
    _dedupe_key: `${mailbox.agency_id}:history:${notice.historyId}`,
  });
  if (error) throw new Error("Could not queue the mailbox check.");
  return true;
}

/** Stores a newly connected mailbox (token encrypted) and asks Gmail to start sending notices. */
export async function saveConnectedMailbox(
  config: IntakeConfig,
  agencyId: string,
  userId: string,
  code: string,
): Promise<string> {
  const gmail = gmailApi(config);
  const tokens = await gmail.exchangeCode(code);
  const profile = await gmail.profile(tokens.accessToken);
  // With Pub/Sub, ask Gmail to send notices; without it, intake checks the inbox each run.
  const watch = config.push ? await gmail.watch(tokens.accessToken, config.push.topic) : null;
  const ciphertext = await encryptSecret(tokens.refreshToken, config.tokenEncryptionKey);
  const { error } = await supabaseAdmin.from("agency_mailboxes").upsert(
    {
      agency_id: agencyId,
      email_address: profile.emailAddress.toLowerCase(),
      refresh_token_ciphertext: ciphertext,
      // Start from "now": older mail in the inbox is never pulled in.
      last_history_id: watch?.historyId ?? profile.historyId,
      watch_expires_at: watch?.expiresAt.toISOString() ?? null,
      status: "connected",
      last_error: null,
      connected_by: userId,
      connected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "agency_id" },
  );
  if (error) {
    throw new Error(
      error.message.includes("agency_mailboxes_active_email_unique")
        ? "This Gmail address is already connected to another agency."
        : "Could not save the mailbox connection.",
    );
  }
  await supabaseAdmin.from("activity_log").insert({
    agency_id: agencyId,
    user_id: userId,
    action: "connected_mailbox",
    subject_type: "agency",
    subject_id: agencyId,
  });
  return profile.emailAddress;
}

/** Gmail notices stop after 7 days unless renewed. Renews any that end within 2 days. */
export async function renewExpiringWatches(
  config: IntakeConfig,
): Promise<{ renewed: number; failed: number }> {
  if (!config.push) return { renewed: 0, failed: 0 };
  const topic = config.push.topic;
  const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  const { data: mailboxes } = await supabaseAdmin
    .from("agency_mailboxes")
    .select("agency_id,refresh_token_ciphertext,watch_expires_at")
    .eq("status", "connected")
    .or(`watch_expires_at.is.null,watch_expires_at.lt.${soon}`);
  const gmail = gmailApi(config);
  let renewed = 0;
  let failed = 0;
  for (const mailbox of mailboxes ?? []) {
    try {
      if (!mailbox.refresh_token_ciphertext) continue;
      const token = await gmail.accessToken(
        await decryptSecret(mailbox.refresh_token_ciphertext, config.tokenEncryptionKey),
      );
      const watch = await gmail.watch(token, topic);
      await supabaseAdmin
        .from("agency_mailboxes")
        .update({
          watch_expires_at: watch.expiresAt.toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("agency_id", mailbox.agency_id);
      renewed += 1;
    } catch (error) {
      failed += 1;
      const reconnect =
        typeof error === "object" &&
        error !== null &&
        "needsReconnect" in error &&
        error.needsReconnect === true;
      await supabaseAdmin
        .from("agency_mailboxes")
        .update({
          ...(reconnect ? { status: "needs_reconnect" } : {}),
          last_error: "Could not renew Gmail notifications",
          updated_at: new Date().toISOString(),
        })
        .eq("agency_id", mailbox.agency_id);
      log("watch_renewal_failed", { agencyId: mailbox.agency_id, reconnect });
    }
  }
  return { renewed, failed };
}

export async function runIntake(config: IntakeConfig) {
  const deps = intakeDeps(config);
  const checks = await checkMailboxes(deps);
  const batch = await runIntakeBatch(deps, { limit: 20, timeBudgetMs: 25_000 });
  return { ...batch, inboxesChecked: checks.checked, inboxCheckFailures: checks.failed };
}
