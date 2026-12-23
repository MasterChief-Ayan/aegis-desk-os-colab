// Setup helper. Bun loads .env automatically.
//   bun run setup:secrets        → prints the 3 random secrets to paste into .env
//   bun run setup:check          → says what is missing or wrong in .env, and where to get it
//   bun run setup:check --online → also tests the Supabase keys, the database and the AI key
import { checkSettings, generateSecrets } from "@/lib/setup-check";

const command = process.argv[2];

if (command === "secrets") {
  console.log(
    "Paste these 3 lines into .env (and into the hosting settings). Keep them private.\n",
  );
  for (const [name, value] of Object.entries(generateSecrets())) console.log(`${name}="${value}"`);
  console.log(
    "\nGenerate them once. Changing TOKEN_ENCRYPTION_KEY later means agencies reconnect Gmail.",
  );
  process.exit(0);
}

if (command !== "check") {
  console.log("Usage: bun run setup:secrets | bun run setup:check [--online]");
  process.exit(1);
}

const icons = { ok: "✅", missing: "❌", wrong: "⚠️ ", optional: "➖" } as const;
const results = checkSettings(process.env);
let group = "";
for (const item of results) {
  if (item.group !== group) {
    group = item.group;
    console.log(`\n${group}`);
  }
  console.log(
    `  ${icons[item.status]} ${item.name.padEnd(30)} ${item.status === "ok" ? "" : item.message}`,
  );
}
const blocking = results.filter((item) => item.status === "missing" || item.status === "wrong");

if (process.argv.includes("--online")) {
  console.log("\nOnline checks");
  const env = process.env;
  const report = (ok: boolean, label: string, detail = "") =>
    console.log(`  ${ok ? "✅" : "❌"} ${label}${detail ? `: ${detail}` : ""}`);
  const url = (env["SUPABASE_URL"] ?? "").replace(/\/$/, "");

  if (url && env["SUPABASE_PUBLISHABLE_KEY"]) {
    const response = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: env["SUPABASE_PUBLISHABLE_KEY"] },
    }).catch(() => null);
    report(
      !!response?.ok,
      "Supabase publishable key",
      response ? `HTTP ${response.status}` : "not reachable",
    );
    if (response?.ok) {
      const settings = (await response.json()) as { disable_signup?: boolean };
      report(
        settings.disable_signup === true,
        "Sign-ups switched off",
        settings.disable_signup ? "" : "turn off 'Allow new users to sign up' (SETUP.md step 3)",
      );
    }
  }
  if (url && env["SUPABASE_SERVICE_ROLE_KEY"]) {
    const key = env["SUPABASE_SERVICE_ROLE_KEY"];
    const response = await fetch(`${url}/rest/v1/agency_mailboxes?select=id&limit=1`, {
      headers: { apikey: key, authorization: `Bearer ${key}` },
    }).catch(() => null);
    report(
      !!response?.ok,
      "Supabase secret key + database set up",
      !response
        ? "not reachable"
        : response.ok
          ? ""
          : response.status === 404
            ? "tables missing: run supabase db push"
            : `HTTP ${response.status}`,
    );
  }
  if (env["AI_API_KEY"] && env["AI_MODEL"]) {
    const { createStructuredGenerator } = await import("@/lib/ai-provider.server");
    try {
      const answer = await createStructuredGenerator()({
        instructions: "Reply with the JSON asked for.",
        input: "Say ok.",
        schemaName: "setup_check",
        jsonSchema: {
          type: "object",
          properties: { status: { type: "string", enum: ["ok"] } },
          required: ["status"],
          additionalProperties: false,
        },
      });
      report(JSON.parse(answer).status === "ok", "AI key and model", "structured answers work");
    } catch (error) {
      report(false, "AI key and model", error instanceof Error ? error.message : "failed");
    }
  }
}

console.log(
  blocking.length
    ? `\n${blocking.length} setting(s) to fill in or fix. Details: FILL-IN.md`
    : "\nAll required settings are filled in.",
);
process.exit(blocking.length ? 1 : 0);
