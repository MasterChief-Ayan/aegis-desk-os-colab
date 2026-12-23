// Checks the server settings (.env locally, or the hosting provider's settings) and says, in plain
// words, what is missing or wrong and where to get it. Used by `bun run setup:check`.
// Never prints a secret's value.

export type SettingStatus = "ok" | "missing" | "wrong" | "optional";

export type SettingCheck = {
  name: string;
  group: string;
  status: SettingStatus;
  message: string;
};

type Rule = {
  name: string;
  group: string;
  required: boolean;
  where: string;
  validate?: (value: string, env: Record<string, string | undefined>) => string | null;
};

const PLACEHOLDER = /YOUR-|\.\.\.|^""$|^paste/i;

const isUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1"
    );
  } catch {
    return false;
  }
};

const base64Bytes = (value: string) => {
  try {
    return atob(value.replace(/-/g, "+").replace(/_/g, "/")).length;
  } catch {
    return 0;
  }
};

const GROUPS = {
  supabase: "1. Supabase (you, after accepting the invite)",
  ai: "2. AI key (you: free Gemini key now, paid later)",
  google: "3. Google sign-in client (Rimsha's Google Cloud project, Part B)",
  app: "4. App address (you, after the first deploy)",
  generated: "5. Random secrets (run: bun run setup:secrets)",
  push: "6. Optional: Pub/Sub push (needs Google billing; leave empty)",
};

const RULES: Rule[] = [
  {
    name: "VITE_SUPABASE_URL",
    group: GROUPS.supabase,
    required: true,
    where: "Supabase → Project Settings → Data API → Project URL",
    validate: (v) =>
      /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(v)
        ? null
        : "should look like https://abcd1234.supabase.co",
  },
  {
    name: "VITE_SUPABASE_PUBLISHABLE_KEY",
    group: GROUPS.supabase,
    required: true,
    where: "Supabase → Project Settings → API Keys → Publishable key",
    validate: (v) =>
      v.startsWith("sb_secret_")
        ? "this is the SECRET key: it must never be in a VITE_ setting"
        : null,
  },
  {
    name: "SUPABASE_URL",
    group: GROUPS.supabase,
    required: true,
    where: "same value as VITE_SUPABASE_URL",
    validate: (v, env) =>
      v.replace(/\/$/, "") === (env["VITE_SUPABASE_URL"] ?? "").trim().replace(/\/$/, "")
        ? null
        : "must equal VITE_SUPABASE_URL",
  },
  {
    name: "SUPABASE_PUBLISHABLE_KEY",
    group: GROUPS.supabase,
    required: true,
    where: "same value as VITE_SUPABASE_PUBLISHABLE_KEY",
    validate: (v, env) =>
      v === (env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "").trim()
        ? null
        : "must equal VITE_SUPABASE_PUBLISHABLE_KEY",
  },
  {
    name: "SUPABASE_SERVICE_ROLE_KEY",
    group: GROUPS.supabase,
    required: true,
    where: "Supabase → Project Settings → API Keys → Secret key (server only, never share)",
    validate: (v, env) => {
      if (v.startsWith("sb_publishable_"))
        return "this is the publishable key; paste the Secret key";
      if (v === (env["SUPABASE_PUBLISHABLE_KEY"] ?? "").trim())
        return "must differ from the publishable key";
      return null;
    },
  },
  {
    name: "AI_API_KEY",
    group: GROUPS.ai,
    required: true,
    where:
      "aistudio.google.com → Get API key (free, test data only) or platform.openai.com → API keys",
  },
  {
    name: "AI_MODEL",
    group: GROUPS.ai,
    required: true,
    where: "the model name from the provider's model list (Gemini: a current 'flash' model)",
  },
  {
    name: "AI_BASE_URL",
    group: GROUPS.ai,
    required: false,
    where: "Gemini: https://generativelanguage.googleapis.com/v1beta/openai · OpenAI: leave empty",
    validate: (v) => (isUrl(v) ? null : "must be a web address"),
  },
  {
    name: "GOOGLE_CLIENT_ID",
    group: GROUPS.google,
    required: true,
    where: "Google Cloud → Google Auth Platform → Clients → AEGIS web → Client ID",
    validate: (v) =>
      v.endsWith(".apps.googleusercontent.com")
        ? null
        : "should end with .apps.googleusercontent.com",
  },
  {
    name: "GOOGLE_CLIENT_SECRET",
    group: GROUPS.google,
    required: true,
    where: "same client → Client secret (Rimsha pastes it herself on a call; never sent in chat)",
  },
  {
    name: "APP_URL",
    group: GROUPS.app,
    required: true,
    where:
      "the address the app runs at, e.g. https://aegis-os.<you>.workers.dev (localhost while testing)",
    validate: (v) => (isUrl(v) ? null : "must be a full https:// address"),
  },
  {
    name: "TOKEN_ENCRYPTION_KEY",
    group: GROUPS.generated,
    required: true,
    where: "bun run setup:secrets",
    validate: (v) =>
      base64Bytes(v) === 32 ? null : "must be 32 random bytes, base64 (use bun run setup:secrets)",
  },
  {
    name: "OAUTH_STATE_SECRET",
    group: GROUPS.generated,
    required: true,
    where: "bun run setup:secrets",
    validate: (v) => (v.length >= 32 ? null : "must be at least 32 characters"),
  },
  {
    name: "INTAKE_CRON_SECRET",
    group: GROUPS.generated,
    required: true,
    where: "bun run setup:secrets",
    validate: (v) => (v.length >= 32 ? null : "must be at least 32 characters"),
  },
  {
    name: "GMAIL_PUBSUB_TOPIC",
    group: GROUPS.push,
    required: false,
    where: "only if Google billing is on: projects/PROJECT-ID/topics/gmail-intake",
    validate: (v, env) =>
      !/^projects\/[^/]+\/topics\/[^/]+$/.test(v)
        ? "should look like projects/PROJECT-ID/topics/gmail-intake"
        : !(env["GMAIL_PUSH_SERVICE_ACCOUNT"] ?? "").trim()
          ? "set GMAIL_PUSH_SERVICE_ACCOUNT too, or leave both empty"
          : null,
  },
  {
    name: "GMAIL_PUSH_SERVICE_ACCOUNT",
    group: GROUPS.push,
    required: false,
    where: "only if Google billing is on: gmail-push@PROJECT-ID.iam.gserviceaccount.com",
    validate: (v, env) =>
      !(env["GMAIL_PUBSUB_TOPIC"] ?? "").trim()
        ? "set GMAIL_PUBSUB_TOPIC too, or leave both empty"
        : null,
  },
];

export function checkSettings(env: Record<string, string | undefined>): SettingCheck[] {
  return RULES.map((rule) => {
    const value = (env[rule.name] ?? "").trim();
    if (!value || PLACEHOLDER.test(value)) {
      return {
        name: rule.name,
        group: rule.group,
        status: rule.required ? "missing" : "optional",
        message: rule.where,
      };
    }
    const problem = rule.validate?.(value, env) ?? null;
    return problem
      ? {
          name: rule.name,
          group: rule.group,
          status: "wrong",
          message: `${problem} (${rule.where})`,
        }
      : { name: rule.name, group: rule.group, status: "ok", message: "set" };
  });
}

/** Random values for the three generated secrets. */
export function generateSecrets(): Record<string, string> {
  const random = (bytes: number) => {
    const values = crypto.getRandomValues(new Uint8Array(bytes));
    return btoa(String.fromCharCode(...values));
  };
  return {
    TOKEN_ENCRYPTION_KEY: random(32),
    OAUTH_STATE_SECRET: random(36).replace(/[+/=]/g, "x"),
    INTAKE_CRON_SECRET: random(36).replace(/[+/=]/g, "x"),
  };
}
