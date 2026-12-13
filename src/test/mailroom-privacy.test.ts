import { describe, expect, it } from "vitest";

import { MAILROOM_SAFE_COLUMNS } from "@/lib/mailroom-privacy";

describe("mailroom data returned to staff", () => {
  it("returns only permitted mail details and the review audit fields", () => {
    expect(MAILROOM_SAFE_COLUMNS.split(",")).toEqual([
      "id",
      "counselor_email",
      "subject",
      "folder_key",
      "fault_detail",
      "status",
      "created_at",
      "approved_by",
      "approved_at",
      "student_id",
      "match_status",
      "match_reason",
      "match_suggestion_ids",
      "gmail_thread_id",
      "received_at",
    ]);
  });
});