import { describe, expect, it, vi } from "vitest";

import {
  buildSplitterInput,
  parseSplitterOutput,
  quoteIsInEmail,
  splitEmail,
  SPLITTER_INSTRUCTIONS,
  SplitterOutputError,
  splitterText,
} from "@/lib/email-splitter";

const email = {
  subject: "Documents + room question",
  body: "Attaching my IELTS (band 6.5) and my bank statement.\nAlso, is the hostel still available?\n\nOn Fri, Desk <d@a.example> wrote:\n> please send your passport",
  attachments: ["IELTS.pdf", "Statement.pdf"],
};

const item = (topic: string, quote: string, concern = "none") => ({
  topic,
  summary: `About ${topic}`,
  evidence_quote: quote,
  concern_level: concern,
  concern_reason: concern === "none" ? "" : "Please check",
});

describe("email splitter", () => {
  it("never lets old quoted text reach the model", () => {
    expect(splitterText(email)).not.toContain("passport");
    expect(buildSplitterInput(email)).toContain("is the hostel still available?");
  });

  it("tells the model not to judge documents as genuine or fake", () => {
    expect(SPLITTER_INSTRUCTIONS).toMatch(
      /Never say a document is genuine, verified, fake or forged/,
    );
  });

  it("keeps topics whose quote is really in the email", () => {
    const result = parseSplitterOutput(
      JSON.stringify({
        items: [
          item("english_test", "my IELTS (band 6.5)"),
          item("bank_statement", "my  bank   statement"),
          item("housing", "is the hostel still available"),
        ],
        mentions_multiple_students: false,
      }),
      email,
    );
    expect(result.items.map((i) => i.topic)).toEqual(["english_test", "bank_statement", "housing"]);
    expect(result.items.every((i) => i.evidenceChecked)).toBe(true);
    expect(result.inventedQuotes).toBe(0);
  });

  it("catches invented quotes and sends those topics to a person", () => {
    const result = parseSplitterOutput(
      JSON.stringify({
        items: [item("passport", "my passport expires in 2027")],
        mentions_multiple_students: false,
      }),
      email,
    );
    expect(result.inventedQuotes).toBe(1);
    expect(result.items[0]).toMatchObject({ evidenceChecked: false, concernLevel: "medium" });
    expect(result.items[0]?.concernReason).toMatch(/not in the email/);
  });

  it("does not accept quotes from the removed old text", () => {
    expect(quoteIsInEmail("please send your passport", splitterText(email))).toBe(false);
  });

  it("rejects malformed answers", () => {
    expect(() => parseSplitterOutput("nope", email)).toThrow(SplitterOutputError);
    expect(() =>
      parseSplitterOutput(
        JSON.stringify({
          items: [item("forged_doc", "my IELTS")],
          mentions_multiple_students: false,
        }),
        email,
      ),
    ).toThrow(SplitterOutputError);
  });

  it("runs through whichever AI is plugged in", async () => {
    const generate = vi
      .fn()
      .mockResolvedValue(JSON.stringify({ items: [], mentions_multiple_students: true }));
    const result = await splitEmail(email, generate);
    expect(result).toEqual({ items: [], mentionsMultipleStudents: true, inventedQuotes: 0 });
    expect(generate.mock.calls[0]?.[0].schemaName).toBe("email_topics");
  });
});
