import { z } from "zod";

export const incomingMailSchema = z.object({ mailText: z.string().trim().min(5).max(10_000) });

export const mailClassificationSchema = z.object({
  destination: z.enum(["verified", "flagged", "general", "review"]),
  confidence: z.number().int().min(0).max(100),
  urgency: z.enum(["routine", "time-sensitive", "urgent"]),
  rationale: z.string().trim().min(1).max(500),
  summary: z.string().trim().min(1).max(240),
});

export type MailClassification = z.infer<typeof mailClassificationSchema>;

// The stored keys stay the same so existing records keep working, but the words people see
// never claim the app has verified a document or proven a forgery. A person always decides.
export const mailDestinations = {
  verified: "No Concerns Raised",
  flagged: "Flagged for Review",
  general: "General Queries",
  review: "Needs Manual Review",
} as const;

export const mailDestinationSubtitles = {
  verified: "Nothing flagged — still check before filing",
  flagged: "Something looks questionable — a person must check",
  general: "Messages & follow-ups",
  review: "Awaiting a decision",
} as const;
