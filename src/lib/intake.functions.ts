// Server functions for the "Email intake" card: status, connecting Gmail, retrying, disconnecting.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireMyAgencyId, type AuthedContext } from "@/lib/meridian.functions";

async function myRole(context: AuthedContext, agencyId: string) {
  const { data } = await context.supabase
    .from("agency_members")
    .select("role")
    .eq("agency_id", agencyId)
    .eq("user_id", context.userId)
    .maybeSingle();
  return data?.role ?? null;
}

export const getIntakeStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const agencyId = await requireMyAgencyId(context);
    const [mailbox, health, failures, role] = await Promise.all([
      context.supabase
        .from("agency_mailboxes")
        .select("email_address,status,last_error,watch_expires_at,connected_at")
        .eq("agency_id", agencyId)
        .maybeSingle(),
      context.supabase.rpc("intake_health", { _agency_id: agencyId }),
      context.supabase.rpc("intake_failures", { _agency_id: agencyId }),
      myRole(context, agencyId),
    ]);
    if (mailbox.error || health.error || failures.error)
      throw new Error("Email intake status could not be loaded.");
    return {
      mailbox: mailbox.data,
      health: health.data?.[0] ?? {
        waiting: 0,
        working: 0,
        could_not_process: 0,
        processed_last_day: 0,
      },
      failures: failures.data ?? [],
      canManage: role === "agency_admin",
    };
  });

/** Returns the Google consent link. Only an agency admin can connect the agency's mailbox. */
export const startGmailConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const agencyId = await requireMyAgencyId(context);
    if ((await myRole(context, agencyId)) !== "agency_admin") {
      throw new Error("Only an agency admin can connect the mailbox.");
    }
    const { readIntakeConfig } = await import("@/lib/intake/config.server");
    const { gmailApi } = await import("@/lib/intake/runtime.server");
    const { signState } = await import("@/lib/security/token-crypto");
    const config = readIntakeConfig();
    const state = await signState(
      { agencyId, userId: context.userId, expiresAt: Date.now() + 10 * 60 * 1000 },
      config.stateSecret,
    );
    return { url: gmailApi(config).consentUrl(state) };
  });

export const retryIntakeJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ jobId: z.number().int().positive() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("retry_intake_job", { _job_id: data.jobId });
    if (error) throw new Error("That email could not be sent for another try.");
    return { ok: true };
  });

export const disconnectMailbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const agencyId = await requireMyAgencyId(context);
    const { error } = await context.supabase.rpc("disconnect_agency_mailbox", {
      _agency_id: agencyId,
    });
    if (error) throw new Error("Only an agency admin can disconnect the mailbox.");
    return { ok: true };
  });
