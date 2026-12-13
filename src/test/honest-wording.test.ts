import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { mailDestinations, mailDestinationSubtitles } from "@/lib/mailroom-classification";

// The app only flags things for a person to check. It must never claim to have verified a
// document or proven a forgery, in the folder names or anywhere on screen.
const OVER_PROMISING =
  /\bverified docs?\b|\bforged\b|\bforgery\b|\bcleared for processing\b|\bfake\b/i;

describe("honest wording", () => {
  it("folder names and descriptions never claim verification or forgery", () => {
    for (const text of [
      ...Object.values(mailDestinations),
      ...Object.values(mailDestinationSubtitles),
    ]) {
      expect(text).not.toMatch(OVER_PROMISING);
    }
  });

  it("the main screens contain no over-promising words", () => {
    for (const file of [
      "src/components/meridian-workspace.tsx",
      "src/routes/super-admin-ledger.tsx",
      "supabase/seed.sql",
    ]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(OVER_PROMISING);
    }
  });
});
