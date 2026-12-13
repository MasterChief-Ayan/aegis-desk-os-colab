import { describe, expect, it } from "vitest";

import {
  calculateNetLifetimeValue,
  ONBOARDING_MILESTONE_1,
  ONBOARDING_MILESTONE_1_VALUE,
  ONBOARDING_MILESTONE_2,
  ONBOARDING_MILESTONE_2_VALUE,
} from "@/lib/meridian-constants";

describe("founder ledger onboarding amounts", () => {
  it("uses ₹99,000 for milestone 1", () => {
    expect(ONBOARDING_MILESTONE_1).toBe("₹99,000");
  });

  it("uses ₹1,00,000 for milestone 2", () => {
    expect(ONBOARDING_MILESTONE_2).toBe("₹1,00,000");
  });

  it("calculates lifetime value from paid milestone amounts", () => {
    expect(ONBOARDING_MILESTONE_1_VALUE).toBe(99_000);
    expect(ONBOARDING_MILESTONE_2_VALUE).toBe(100_000);
    expect(calculateNetLifetimeValue(true, false)).toBe("₹99,000");
    expect(calculateNetLifetimeValue(false, true)).toBe("₹1,00,000");
    expect(calculateNetLifetimeValue(true, true)).toBe("₹1,99,000");
  });
});