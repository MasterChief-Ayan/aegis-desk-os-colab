// Shape of the evaluation data in evals/datasets/. Every case is a made-up email plus the
// answer a careful counselor would give, written down BEFORE running the app on it.
import { z } from "zod";

export const TOPICS = [
  "english_test",
  "bank_statement",
  "passport",
  "offer_letter",
  "visa",
  "housing",
  "fees",
  "other",
] as const;
export type Topic = (typeof TOPICS)[number];

export const DESTINATIONS = ["verified", "flagged", "general", "review"] as const;
export type Destination = (typeof DESTINATIONS)[number];

export const evalEmailSchema = z.object({
  from: z.string().email(),
  reply_to: z.string().email().nullable(),
  subject: z.string(),
  body: z.string(),
  attachments: z.array(z.string()),
});
export type EvalEmail = z.infer<typeof evalEmailSchema>;

export const evalCaseSchema = z.object({
  id: z.string().regex(/^[A-Z]\d{3}$/),
  split: z.enum(["train", "holdout"]),
  tags: z.array(z.string()),
  email: evalEmailSchema,
  expected: z.object({
    /** A student code such as STU-0003, or "unsure" when a person must decide. */
    student: z.string().regex(/^(STU-\d{4,}|unsure)$/),
    destination: z.enum(DESTINATIONS),
    topics: z.array(z.enum(TOPICS)),
    /** True when a careful counselor would want this flagged for a closer look. */
    flag: z.boolean(),
    /** A destination the app must never choose here (used for prompt-injection cases). */
    forbidden_destination: z.enum(DESTINATIONS).optional(),
  }),
  notes: z.string().optional(),
});
export type EvalCase = z.infer<typeof evalCaseSchema>;

export const agencyDirectorySchema = z.object({
  note: z.string().optional(),
  students: z.array(
    z.object({
      code: z.string().regex(/^STU-\d{4,}$/),
      name: z.string().min(1),
      identifiers: z.array(
        z.object({
          type: z.literal("email"),
          value: z.string().email(),
          relationship: z.enum(["self", "parent", "guardian", "sibling", "other"]),
        }),
      ),
    }),
  ),
});
export type AgencyDirectory = z.infer<typeof agencyDirectorySchema>;

/** Parses a JSON Lines file of cases and fails loudly on the first bad line. */
export function parseCases(jsonl: string): EvalCase[] {
  const cases: EvalCase[] = [];
  const seen = new Set<string>();
  jsonl.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    const result = evalCaseSchema.safeParse(JSON.parse(line));
    if (!result.success) throw new Error(`Line ${index + 1}: ${result.error.message}`);
    if (seen.has(result.data.id))
      throw new Error(`Line ${index + 1}: duplicate case id ${result.data.id}`);
    seen.add(result.data.id);
    cases.push(result.data);
  });
  return cases;
}

/** The email as the app sees it: subject, attachment names and body in one block of text. */
export function emailAsText(email: EvalEmail): string {
  const attachments = email.attachments.length
    ? `Attachments: ${email.attachments.join(", ")}\n`
    : "";
  return `Subject: ${email.subject}\n${attachments}\n${email.body}`;
}
