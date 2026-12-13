import { describe, expect, it } from "vitest";

import { canEnableAgencyIntake, NEW_AGENCY_INTAKE_STATE } from "@/lib/meridian-constants";

describe("founder-controlled agency intake", () => {
  it("creates each agency disconnected with no earlier-mail cutoff", () => {
    expect(NEW_AGENCY_INTAKE_STATE).toEqual({ intake_enabled: false, intake_started_at: null });
  });

  it("allows connection only after the first onboarding milestone is paid", () => {
    expect(canEnableAgencyIntake("PENDING")).toBe(false);
    expect(canEnableAgencyIntake("PAID")).toBe(true);
  });
});