import { describe, expect, it } from "vitest";

import { rawInboxSamples } from "@/lib/meridian-raw-inbox";

describe("raw inbox comparison sample", () => {
  it("contains exactly 18 unread student email examples", () => {
    expect(rawInboxSamples).toHaveLength(18);
  });
});