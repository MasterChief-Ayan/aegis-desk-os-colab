// Google Pub/Sub calls this when a connected Gmail inbox changes.
// It only queues a "check for new mail" job; the work happens in /api/intake/run.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/gmail/push")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { readIntakeConfig } = await import("@/lib/intake/config.server");
        const { verifyPushRequest, decodePushBody, PushRejected } =
          await import("@/lib/gmail/push");
        const { queueMailboxCheck } = await import("@/lib/intake/runtime.server");
        let config;
        try {
          config = readIntakeConfig();
        } catch {
          return new Response("Intake is not set up", { status: 503 });
        }
        // Push is optional (it needs Google Cloud billing). Without it, intake checks inboxes itself.
        if (!config.push) return new Response("Push is not set up", { status: 404 });
        try {
          await verifyPushRequest(request.headers.get("authorization"), config.push);
          const notice = decodePushBody(await request.json().catch(() => null));
          await queueMailboxCheck(notice);
          // 204 tells Pub/Sub the notice was received. Unknown mailboxes are acknowledged too,
          // so Pub/Sub does not keep resending them.
          return new Response(null, { status: 204 });
        } catch (error) {
          if (error instanceof PushRejected) return new Response("Rejected", { status: 403 });
          // Anything else: let Pub/Sub retry later.
          return new Response("Try again", { status: 500 });
        }
      },
    },
  },
});
