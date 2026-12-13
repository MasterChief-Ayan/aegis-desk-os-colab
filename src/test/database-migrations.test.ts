import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Quick guards that run with the normal test suite. The full security behaviour is tested
// against a real database by scripts/test-db.sh.
const dir = "supabase/migrations";
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const all = files.map((name) => readFileSync(join(dir, name), "utf8")).join("\n");

describe("database migrations", () => {
  it("never put demo or sample rows into the real database", () => {
    // Inserts inside functions use variables; a demo row starts its VALUES with a quoted literal.
    expect(all).not.toMatch(/INSERT INTO public\.\w+[^;]*VALUES\s*\(\s*'/i);
    // The original demo emails must stay in seed.sql only.
    expect(all).not.toMatch(/northstar\.example|atlasadvisory\.example/);
  });

  it("turn on row-level security for every table they create", () => {
    const created = [...all.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?public\.(\w+)/gi)].map(
      (match) => match[1]!,
    );
    expect(created.length).toBeGreaterThan(0);
    for (const table of created) {
      expect(all, `RLS for ${table}`).toMatch(
        new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, "i"),
      );
    }
  });

  it("remove the automatic staff role and the hard-coded founder email", () => {
    const hardening = readFileSync(join(dir, files.at(-1)!), "utf8");
    expect(hardening).toMatch(/DROP TRIGGER IF EXISTS assign_initial_role_after_signup/);
    expect(hardening).toMatch(/DROP FUNCTION IF EXISTS public\.assign_initial_role/);
  });

  it("leave signed-in users no way to delete mail items", () => {
    const hardening = readFileSync(join(dir, files.at(-1)!), "utf8");
    expect(hardening).toMatch(
      /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.mailroom_items FROM authenticated/,
    );
    expect(hardening).not.toMatch(/FOR DELETE TO authenticated[\s\S]{0,40}mailroom/i);
  });
});
