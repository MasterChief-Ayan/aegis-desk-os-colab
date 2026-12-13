import { describe, expect, it } from "vitest";

import { canClassifyIncomingMail } from "@/lib/mailroom-access";

describe("incoming mail classification access", () => {
  it("allows staff and admins but denies users without either role", () => {
    expect(canClassifyIncomingMail(true, false)).toBe(true);
    expect(canClassifyIncomingMail(false, true)).toBe(true);
    expect(canClassifyIncomingMail(false, false)).toBe(false);
  });
});