import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/integrations/supabase/types";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  canEnableAgencyIntake,
  calculateNetLifetimeValue,
  NEW_AGENCY_INTAKE_STATE,
} from "@/lib/meridian-constants";
import { canClassifyIncomingMail } from "@/lib/mailroom-access";
import { incomingMailSchema, mailDestinations } from "@/lib/mailroom-classification";
import { MAILROOM_SAFE_COLUMNS } from "@/lib/mailroom-privacy";

const textSchema = (min: number, max: number) => z.string().trim().min(min).max(max);

type AuthedContext = { supabase: SupabaseClient<Database>; userId: string };

/** The agency the signed-in user works for. Every new record is filed under it. */
async function requireMyAgencyId(context: AuthedContext): Promise<string> {
  const { data, error } = await context.supabase
    .from("agency_members")
    .select("agency_id, created_at")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new Error("Your agency could not be checked. Please try again.");
  const agencyId = data?.[0]?.agency_id as string | undefined;
  if (!agencyId)
    throw new Error("Your account is not linked to an agency yet. Ask the founder to add you.");
  return agencyId;
}

async function requireFounder(
  context: AuthedContext,
  message = "Administrator access is required.",
) {
  const { data: allowed, error } = await context.supabase.rpc("is_platform_admin");
  if (error || !allowed) throw new Error(message);
}

const folderInput = z.object({
  name: textSchema(2, 48),
  rule: textSchema(8, 300),
});

const messageInput = z.object({ body: textSchema(1, 2000) });

const approvalInput = z.object({
  itemId: z.string().uuid(),
  confirmation: z.literal(
    "I reviewed this item and accept responsibility for recording this decision.",
  ),
});

const ledgerInput = z.object({
  agencyName: textSchema(2, 120),
  authorizedDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(?=.{3,255}$)[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/i),
  milestone1Status: z.enum(["PENDING", "PAID"]),
  milestone2Status: z.enum(["PENDING", "PAID"]),
});

export const getWorkspaceData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [items, folders, messages, memberships] = await Promise.all([
      context.supabase
        .from("mailroom_items")
        .select(MAILROOM_SAFE_COLUMNS)
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
      context.supabase.from("custom_folders").select("*").order("created_at", { ascending: true }),
      context.supabase
        .from("support_messages")
        .select("*")
        .order("created_at", { ascending: true }),
      context.supabase.from("agency_members").select("agency_id").eq("user_id", context.userId),
    ]);
    if (items.error || folders.error || messages.error || memberships.error) {
      throw new Error("Workspace data could not be loaded.");
    }
    return {
      items: items.data,
      folders: folders.data,
      messages: messages.data,
      linkedToAgency: memberships.data.length > 0,
    };
  });

export const classifyIncomingMail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => incomingMailSchema.parse(input))
  .handler(async ({ data, context }) => {
    const [membership, founder] = await Promise.all([
      context.supabase
        .from("agency_members")
        .select("agency_id")
        .eq("user_id", context.userId)
        .limit(1),
      context.supabase.rpc("is_platform_admin"),
    ]);
    if (
      membership.error ||
      founder.error ||
      !canClassifyIncomingMail((membership.data?.length ?? 0) > 0, founder.data === true)
    ) {
      throw new Error("Agency access is required to classify incoming mail.");
    }

    const { classifyMail, ClassifierOutputError } = await import("@/lib/mail-classifier");
    const { createStructuredGenerator, AiProviderError } = await import("@/lib/ai-provider.server");
    try {
      const classification = await classifyMail(data.mailText, createStructuredGenerator());
      return { ...classification, destinationLabel: mailDestinations[classification.destination] };
    } catch (error) {
      if (error instanceof AiProviderError) {
        console.warn("Incoming-mail classification failed", { code: error.code });
        if (error.code === "payment_required") {
          throw new Error(
            "AI classification is paused because the AI account needs billing attention.",
          );
        }
        if (error.code === "not_configured" || error.code === "authentication_error") {
          throw new Error(
            "AI classification is unavailable. Please ask a workspace administrator to review access.",
          );
        }
        if (error.code === "rate_limited") {
          throw new Error("AI classification is busy. Please wait before trying again.");
        }
        throw new Error(
          "The message could not be classified. Your pasted text has not been saved.",
        );
      }
      if (error instanceof ClassifierOutputError) {
        throw new Error(
          "The classification result could not be checked. Your pasted text has not been saved.",
        );
      }
      throw new Error("The message could not be classified. Your pasted text has not been saved.");
    }
  });

export const getLedgerData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireFounder(context);
    // The founder sees billing, support messages and folder rules, but never agencies' student mail.
    const [transactions, messages, folders] = await Promise.all([
      context.supabase
        .from("ledger_transactions")
        .select("*")
        .order("created_at", { ascending: false }),
      context.supabase
        .from("support_messages")
        .select("*")
        .order("created_at", { ascending: false }),
      context.supabase.from("custom_folders").select("*").order("created_at", { ascending: false }),
    ]);
    if (transactions.error || messages.error || folders.error) {
      throw new Error("Ledger data could not be loaded.");
    }
    return { transactions: transactions.data, messages: messages.data, folders: folders.data };
  });

export const createCustomFolder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => folderInput.parse(input))
  .handler(async ({ data, context }) => {
    const agencyId = await requireMyAgencyId(context);
    const { data: folder, error } = await context.supabase
      .from("custom_folders")
      .insert({ created_by: context.userId, name: data.name, rule: data.rule, agency_id: agencyId })
      .select("*")
      .single();
    if (error) throw new Error("This folder could not be saved.");
    return folder;
  });

export const sendSupportMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => messageInput.parse(input))
  .handler(async ({ data, context }) => {
    const agencyId = await requireMyAgencyId(context);
    const { data: message, error } = await context.supabase
      .from("support_messages")
      .insert({ user_id: context.userId, body: data.body, agency_id: agencyId })
      .select("*")
      .single();
    if (error) throw new Error("Your message could not be sent.");
    return message;
  });

export const approveMailroomItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => approvalInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("approve_mailroom_item", {
      _item_id: data.itemId,
      _user_id: context.userId,
      _confirmation: data.confirmation,
    });
    if (error) throw new Error("The decision and its audit record could not be saved.");
    return { ok: true };
  });

export const createLedgerTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ledgerInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireFounder(context);
    // Creates the agency and its ledger row together (see create_agency_record in the migrations).
    const { data: rows, error } = await context.supabase.rpc("create_agency_record", {
      _agency_name: data.agencyName,
      _authorized_domain: data.authorizedDomain,
      _milestone_1_status: data.milestone1Status,
      _milestone_2_status: data.milestone2Status,
      _net_lifetime_value: calculateNetLifetimeValue(
        data.milestone1Status === "PAID",
        data.milestone2Status === "PAID",
      ),
    });
    const transaction = rows?.[0];
    if (error || !transaction) {
      if (error?.code === "23505") throw new Error("An agency with this domain already exists.");
      throw new Error("The ledger entry could not be saved.");
    }
    return { ...transaction, ...NEW_AGENCY_INTAKE_STATE };
  });

const memberInput = z.object({
  agencyId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(255),
  role: z.enum(["agency_admin", "counselor"]),
});

/** Founder links an already-invited person to an agency. */
export const addAgencyMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => memberInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireFounder(context);
    const { error } = await context.supabase.rpc("add_agency_member", {
      _agency_id: data.agencyId,
      _email: data.email,
      _role: data.role,
    });
    if (error) {
      if (error.message.includes("Invite the person first")) {
        throw new Error(
          "No account exists for this email yet. Invite them first in Supabase (Authentication → Users).",
        );
      }
      throw new Error("The team member could not be added.");
    }
    return { ok: true };
  });

const archiveInput = z.object({ itemId: z.string().uuid(), reason: textSchema(3, 300) });

/** Hides an item from the active list without deleting it. The action is written to the audit log. */
export const archiveMailroomItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => archiveInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("archive_mailroom_item", {
      _item_id: data.itemId,
      _reason: data.reason,
    });
    if (error) throw new Error("The item could not be archived.");
    return { ok: true };
  });

const ledgerUpdateInput = z.object({
  id: z.string().uuid(),
  milestone1Status: z.enum(["PENDING", "PAID"]),
  milestone2Status: z.enum(["PENDING", "PAID"]),
});

const agencyIntakeInput = z.object({
  transactionId: z.string().uuid(),
  enabled: z.boolean(),
});

export const updateLedgerTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ledgerUpdateInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireFounder(context);
    const { data: current, error: readError } = await context.supabase
      .from("ledger_transactions")
      .select("milestone_1_status, milestone_1_paid_at, milestone_2_status")
      .eq("id", data.id)
      .single();
    if (readError || !current) throw new Error("The ledger entry could not be found.");
    const { error } = await context.supabase
      .from("ledger_transactions")
      .update({
        milestone_1_status: data.milestone1Status,
        milestone_1_paid_at:
          data.milestone1Status === "PAID"
            ? current.milestone_1_status === "PAID" && current.milestone_1_paid_at
              ? current.milestone_1_paid_at
              : new Date().toISOString()
            : null,
        milestone_2_status: data.milestone2Status,
        net_lifetime_value: calculateNetLifetimeValue(
          data.milestone1Status === "PAID",
          data.milestone2Status === "PAID",
        ),
      })
      .eq("id", data.id);
    if (error) throw new Error("The ledger status could not be updated.");
    return { ok: true };
  });

export const setAgencyIntake = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => agencyIntakeInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireFounder(context, "Founder access is required.");

    if (data.enabled) {
      const { data: agency, error: agencyError } = await context.supabase
        .from("ledger_transactions")
        .select("milestone_1_status")
        .eq("id", data.transactionId)
        .maybeSingle();
      if (agencyError || !agency) throw new Error("The agency record could not be found.");
      if (!canEnableAgencyIntake(agency.milestone_1_status)) {
        throw new Error("Mark the first onboarding payment as paid before connecting intake.");
      }
    }

    const { data: updated, error } = await context.supabase.rpc("set_agency_intake", {
      _transaction_id: data.transactionId,
      _enabled: data.enabled,
    });
    if (error) {
      if (data.enabled && error.message.includes("First onboarding milestone")) {
        throw new Error("Mark the first onboarding payment as paid before connecting intake.");
      }
      throw new Error("The agency intake setting could not be changed.");
    }
    const current = updated?.[0];
    if (!current) throw new Error("The agency intake setting could not be confirmed.");
    return current;
  });
