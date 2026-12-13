// Google sends the agency admin back here after they allow read-only Gmail access.
import { createFileRoute } from "@tanstack/react-router";

const back = (message: string) =>
  new Response(null, {
    status: 302,
    headers: { location: `/?intake=${encodeURIComponent(message)}` },
  });

export const Route = createFileRoute("/api/gmail/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("error")) return back("Gmail access was not given.");
        const code = url.searchParams.get("code");
        const stateToken = url.searchParams.get("state");
        if (!code || !stateToken) return back("The Gmail connection link was incomplete.");

        const { readIntakeConfig } = await import("@/lib/intake/config.server");
        const { verifyState } = await import("@/lib/security/token-crypto");
        const { saveConnectedMailbox } = await import("@/lib/intake/runtime.server");
        try {
          const config = readIntakeConfig();
          const state = await verifyState(stateToken, config.stateSecret);
          const email = await saveConnectedMailbox(config, state.agencyId, state.userId, code);
          return back(`Connected ${email}. New emails will appear here.`);
        } catch (error) {
          const message =
            error instanceof Error && /already connected|expired|offline access/.test(error.message)
              ? error.message
              : "Gmail could not be connected. Please try again.";
          return back(message);
        }
      },
    },
  },
});
