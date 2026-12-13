// Processes waiting intake jobs and renews Gmail notifications. Call it every minute from a
// scheduler with the header "Authorization: Bearer <INTAKE_CRON_SECRET>". See SETUP.md, step 7.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/intake/run")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { readIntakeConfig } = await import("@/lib/intake/config.server");
        const { secretsMatch } = await import("@/lib/security/token-crypto");
        let config;
        try {
          config = readIntakeConfig();
        } catch {
          return Response.json({ error: "Intake is not set up" }, { status: 503 });
        }
        const provided =
          /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
        if (!secretsMatch(provided, config.cronSecret))
          return new Response("Unauthorized", { status: 401 });

        const { AiProviderError, readProviderConfig } = await import("@/lib/ai-provider.server");
        try {
          readProviderConfig();
        } catch (error) {
          if (error instanceof AiProviderError) {
            return Response.json({ error: "The AI key is not set up yet" }, { status: 503 });
          }
          throw error;
        }
        if (!process.env["SUPABASE_SERVICE_ROLE_KEY"] || !process.env["SUPABASE_URL"]) {
          return Response.json(
            { error: "The Supabase secret key is not set up yet" },
            { status: 503 },
          );
        }

        const { runIntake, renewExpiringWatches } = await import("@/lib/intake/runtime.server");
        try {
          const watches = await renewExpiringWatches(config);
          const batch = await runIntake(config);
          return Response.json({
            ...batch,
            watchesRenewed: watches.renewed,
            watchRenewalsFailed: watches.failed,
          });
        } catch (error) {
          console.error("intake run failed", error instanceof Error ? error.message : "unknown");
          return Response.json({ error: "Intake run failed" }, { status: 500 });
        }
      },
    },
  },
});
