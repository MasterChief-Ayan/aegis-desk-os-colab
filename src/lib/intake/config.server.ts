// Server-only settings for Gmail intake. Every value comes from the server environment.
//
// Two ways for new mail to arrive:
//   * Checking (default, free, no card): every run of /api/intake/run asks Gmail for new mail.
//   * Push (optional): Gmail notifies Google Pub/Sub, which calls /api/gmail/push. Needs a
//     Google Cloud billing account. Turned on only when both Pub/Sub settings are filled in.
export type PushSettings = { topic: string; audience: string; serviceAccountEmail: string };

export type IntakeConfig = {
  google: { clientId: string; clientSecret: string; redirectUri: string };
  /** null = Pub/Sub not set up: intake checks each inbox on every run instead. */
  push: PushSettings | null;
  tokenEncryptionKey: string;
  stateSecret: string;
  cronSecret: string;
};

export class IntakeNotConfigured extends Error {
  constructor(public readonly missing: string[]) {
    super(`Email intake is not set up yet. Missing: ${missing.join(", ")}. See FILL-IN.md.`);
    this.name = "IntakeNotConfigured";
  }
}

export const REQUIRED_INTAKE_SETTINGS = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "APP_URL",
  "TOKEN_ENCRYPTION_KEY",
  "OAUTH_STATE_SECRET",
  "INTAKE_CRON_SECRET",
] as const;

const PUSH_SETTINGS = ["GMAIL_PUBSUB_TOPIC", "GMAIL_PUSH_SERVICE_ACCOUNT"] as const;

export function readIntakeConfig(
  env: Record<string, string | undefined> = process.env,
): IntakeConfig {
  const value = (name: string) => env[name]?.trim() ?? "";
  const missing: string[] = REQUIRED_INTAKE_SETTINGS.filter((name) => !value(name));
  const pushFilled = PUSH_SETTINGS.filter((name) => value(name));
  // Half-filled push settings are a mistake worth reporting, not a silent fallback.
  if (pushFilled.length === 1) missing.push(...PUSH_SETTINGS.filter((name) => !value(name)));
  if (missing.length) throw new IntakeNotConfigured(missing);

  const appUrl = value("APP_URL").replace(/\/+$/, "");
  return {
    google: {
      clientId: value("GOOGLE_CLIENT_ID"),
      clientSecret: value("GOOGLE_CLIENT_SECRET"),
      redirectUri: `${appUrl}/api/gmail/oauth/callback`,
    },
    push:
      pushFilled.length === 2
        ? {
            topic: value("GMAIL_PUBSUB_TOPIC"),
            audience: value("GMAIL_PUSH_AUDIENCE") || `${appUrl}/api/gmail/push`,
            serviceAccountEmail: value("GMAIL_PUSH_SERVICE_ACCOUNT"),
          }
        : null,
    tokenEncryptionKey: value("TOKEN_ENCRYPTION_KEY"),
    stateSecret: value("OAUTH_STATE_SECRET"),
    cronSecret: value("INTAKE_CRON_SECRET"),
  };
}
