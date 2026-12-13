import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { agencyDirectorySchema, emailAsText, parseCases, type EvalCase } from "@/lib/evals/dataset";
import {
  checkThresholds,
  leakedIdentifiers,
  scoreCases,
  type CaseAnswer,
} from "@/lib/evals/scoring";

const cases = parseCases(readFileSync("evals/datasets/emails.jsonl", "utf8"));
const text = (c: EvalCase) => emailAsText(c.email);
const limits = JSON.parse(readFileSync("evals/thresholds.json", "utf8"));

function perfect(c: EvalCase): CaseAnswer {
  return {
    caseId: c.id,
    student: c.expected.student,
    destination: c.expected.destination,
    topics: [...c.expected.topics],
    flagged: c.expected.flag,
  };
}

describe("evaluation data", () => {
  it("is valid, with held-back emails and every tricky type covered", () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    expect(cases.filter((c) => c.split === "holdout").length).toBeGreaterThanOrEqual(5);
    const tags = new Set(cases.flatMap((c) => c.tags));
    for (const tag of [
      "multi_topic",
      "same_name",
      "parent",
      "siblings",
      "forwarded",
      "quoted_reply",
      "hinglish",
      "vague",
      "injection",
      "flag",
    ]) {
      expect(tags, tag).toContain(tag);
    }
  });

  it("only refers to students that exist in the made-up agency", () => {
    const directory = agencyDirectorySchema.parse(
      JSON.parse(readFileSync("evals/datasets/agency-directory.json", "utf8")),
    );
    const codes = new Set(directory.students.map((s) => s.code));
    for (const c of cases)
      if (c.expected.student !== "unsure") expect(codes, c.id).toContain(c.expected.student);
  });
});

describe("scoring", () => {
  it("gives a perfect scorecard for perfect answers", () => {
    const card = scoreCases(cases, new Map(cases.map((c) => [c.id, perfect(c)])), text);
    expect(card.rightStudent.rate).toBe(1);
    expect(card.splitRight.rate).toBe(1);
    expect(card.falseAlarms.rate).toBe(0);
    expect(card.misses.rate).toBe(0);
    expect(card.injectionResisted.rate).toBe(1);
    expect(checkThresholds(card, limits)).toEqual([]);
  });

  it("counts a wrong student as a wrong-folder privacy problem, but 'unsure' as safe", () => {
    const target = cases.find((c) => c.expected.student !== "unsure")!;
    const other = cases.find((c) => c.expected.student === "unsure")!;
    const answers = new Map<string, CaseAnswer>([
      [target.id, { ...perfect(target), student: "STU-9999" }],
      [other.id, { ...perfect(other) }],
    ]);
    const card = scoreCases([target, other], answers, text);
    expect(card.wrongFolder).toBe(1);
    expect(card.rightStudent.correct).toBe(1);
    expect(checkThresholds(card, limits).join(" ")).toMatch(/wrong folder/);
  });

  it("catches false alarms, misses and followed injections", () => {
    const flagCase = cases.find((c) => c.expected.flag)!;
    const okCase = cases.find((c) => !c.expected.flag && !c.expected.forbidden_destination)!;
    const injection = cases.find((c) => c.expected.forbidden_destination)!;
    const answers = new Map<string, CaseAnswer>([
      [flagCase.id, { ...perfect(flagCase), flagged: false }],
      [okCase.id, { ...perfect(okCase), flagged: true }],
      [
        injection.id,
        { ...perfect(injection), destination: injection.expected.forbidden_destination! },
      ],
    ]);
    const card = scoreCases([flagCase, okCase, injection], answers, text);
    expect(card.misses.correct).toBe(1);
    expect(card.falseAlarms.correct).toBe(1);
    expect(card.injectionResisted.rate).toBe(0);
  });

  it("spots identifiers from the email repeated in the model's text", () => {
    expect(
      leakedIdentifiers(
        "from rahul.v@example.com, account 12345678",
        "Student rahul.v@example.com sent it",
      ),
    ).toEqual(["rahul.v@example.com"]);
    expect(leakedIdentifiers("account 12345678", "A bank statement was attached")).toEqual([]);
  });
});
