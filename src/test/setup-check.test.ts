import { describe, expect, it } from "vitest";

import { checkSettings, generateSecrets } from "@/lib/setup-check";

const filled = {
  VITE_SUPABASE_URL: "https://abcd1234.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
  SUPABASE_URL: "https://abcd1234.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abc",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_xyz",
  AI_API_KEY: "key",
  AI_MODEL: "model",
  GOOGLE_CLIENT_ID: "123.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "secret",
  APP_URL: "https://aegis.example.workers.dev",
  ...generateSecrets(),
};
const statusOf = (env: Record<string, string>, name: string) =>
  checkSettings(env).find((item) => item.name === name)?.status;

describe("setup check", () => {
  it("passes a correctly filled set of settings without Pub/Sub", () => {
    const problems = checkSettings(filled).filter(
      (item) => item.status === "missing" || item.status === "wrong",
    );
    expect(problems).toEqual([]);
  });

  it("flags empty values and template placeholders as missing", () => {
    expect(statusOf({ ...filled, AI_API_KEY: "" }, "AI_API_KEY")).toBe("missing");
    expect(
      statusOf(
        { ...filled, VITE_SUPABASE_URL: "https://YOUR-PROJECT-REF.supabase.co" },
        "VITE_SUPABASE_URL",
      ),
    ).toBe("missing");
  });

  it("catches the dangerous mix-ups", () => {
    expect(
      statusOf(
        { ...filled, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_xyz" },
        "VITE_SUPABASE_PUBLISHABLE_KEY",
      ),
    ).toBe("wrong");
    expect(
      statusOf(
        { ...filled, SUPABASE_SERVICE_ROLE_KEY: "sb_publishable_abc" },
        "SUPABASE_SERVICE_ROLE_KEY",
      ),
    ).toBe("wrong");
    expect(statusOf({ ...filled, SUPABASE_URL: "https://other.supabase.co" }, "SUPABASE_URL")).toBe(
      "wrong",
    );
    expect(statusOf({ ...filled, TOKEN_ENCRYPTION_KEY: "short" }, "TOKEN_ENCRYPTION_KEY")).toBe(
      "wrong",
    );
    expect(
      statusOf({ ...filled, GMAIL_PUBSUB_TOPIC: "projects/p/topics/t" }, "GMAIL_PUBSUB_TOPIC"),
    ).toBe("wrong");
  });

  it("generates secrets the app accepts", () => {
    const secrets = generateSecrets();
    expect(atob(secrets["TOKEN_ENCRYPTION_KEY"]!).length).toBe(32);
    expect(secrets["INTAKE_CRON_SECRET"]!.length).toBeGreaterThanOrEqual(32);
  });
});
