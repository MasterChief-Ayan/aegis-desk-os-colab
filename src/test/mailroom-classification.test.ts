import { describe, expect, it } from "vitest";

import { incomingMailSchema, mailClassificationSchema } from "@/lib/mailroom-classification";

describe("incoming mail classification validation", () => {
  it("accepts pasted messages up to 10,000 characters and rejects longer input", () => {
    expect(incomingMailSchema.safeParse({ mailText: "x".repeat(10_000) }).success).toBe(true);
    expect(incomingMailSchema.safeParse({ mailText: "x".repeat(10_001) }).success).toBe(false);
  });

  it("rejects destinations outside the four mailroom lanes", () => {
    const result = mailClassificationSchema.safeParse({
      destination: "arbitrary",
      confidence: 80,
      urgency: "routine",
      rationale: "The destination is not supported.",
      summary: "Review this message.",
    });
    expect(result.success).toBe(false);
  });
});