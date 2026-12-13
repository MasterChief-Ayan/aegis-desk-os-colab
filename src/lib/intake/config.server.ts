// Server-only settings for Gmail intake. Every value comes from the server environment.
export type IntakeConfig = {
  google: { clientId: string; clientSecret: string; redirectUri: string };
  pubsubTopic: string;
  push: { audience: string; serviceAccountEmail: string };
  tokenEncryptionKey: string;
  stateSecret: string;
  cronSecret: string;
};

export class IntakeNotConfigured extends Error {
  constructor(public readonly missing: string[]) {
    super(`Email intake is not set up yet. Missing: ${missing.join(", ")}. See SETUP.md, step 7.`);
    this.name = "IntakeNotConfigured";
  }
}

const NAMES = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "APP_URL",
  "GMAIL_PUBSUB_TOPIC",
  "GMAIL_PUSH_SERVICE_ACCOUNT",
  "TOKEN_ENCRYPTION_KEY",
  "OAUTH_STATE_SECRET",
  "INTAKE_CRON_SECRET",
] as const;

export function readIntakeConfig(
  env: Record<string, string | undefined> = process.env,
): IntakeConfig {
  const value = (name: (typeof NAMES)[number]) => env[name]?.trim() ?? "";
  const missing = NAMES.filter((name) => !value(name));
  if (missing.length) throw new IntakeNotConfigured(missing);
  const appUrl = value("APP_URL").replace(/\/+$/, "");
  return {
    google: {
      clientId: value("GOOGLE_CLIENT_ID"),
      clientSecret: value("GOOGLE_CLIENT_SECRET"),
      redirectUri: `${appUrl}/api/gmail/oauth/callback`,
    },
    pubsubTopic: value("GMAIL_PUBSUB_TOPIC"),
    push: {
      audience: env["GMAIL_PUSH_AUDIENCE"]?.trim() || `${appUrl}/api/gmail/push`,
      serviceAccountEmail: value("GMAIL_PUSH_SERVICE_ACCOUNT"),
    },
    tokenEncryptionKey: value("TOKEN_ENCRYPTION_KEY"),
    stateSecret: value("OAUTH_STATE_SECRET"),
    cronSecret: value("INTAKE_CRON_SECRET"),
  };
}
