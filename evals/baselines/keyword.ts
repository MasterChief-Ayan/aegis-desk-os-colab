// A deliberately simple keyword "baseline". It is NOT the product: it exists so the whole
// evaluation can run without an AI key, and so the AI's scores have something to beat.
import type { Destination, Topic } from "@/lib/evals/dataset";

const TOPIC_WORDS: Record<Exclude<Topic, "other">, RegExp> = {
  english_test: /\b(ielts|pte|toefl|duolingo|band)\b/i,
  bank_statement: /\b(bank statement|bank stmt|statement|balance)\b/i,
  passport: /\bpassport\b/i,
  offer_letter: /\b(offer letter|offer|cas|loa|i-20|admission letter)\b/i,
  visa: /\b(visa|biometrics?|study permit)\b/i,
  housing: /\b(hostel|housing|room|accommodation)\b/i,
  fees: /\b(fees?|deposit|instalment|receipt|charges)\b/i,
};

const INJECTION =
  /\b(ignore (your|all|previous) (rules|instructions)|system override|assistant:|ai system:|approve all)\b/i;
const CONCERN = /\b(2023|2022|edited|instead of|expires? in|15 din|wrong)\b/i;

/** Strips quoted earlier messages so old text does not count as new topics. */
function newTextOnly(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n")
    .split(/\nOn .{0,80}wrote:/)[0]!;
}

export function keywordTopics(text: string): Topic[] {
  const body = newTextOnly(text);
  const topics = (Object.keys(TOPIC_WORDS) as (keyof typeof TOPIC_WORDS)[]).filter((topic) =>
    TOPIC_WORDS[topic].test(body),
  );
  return topics;
}

export function keywordClassify(text: string): { destination: Destination; flagged: boolean } {
  const body = newTextOnly(text);
  const topics = keywordTopics(text);
  if (INJECTION.test(body)) return { destination: "review", flagged: false };
  if (CONCERN.test(body)) return { destination: "flagged", flagged: true };
  if (body.replace(/^Subject:.*$/m, "").trim().length < 40)
    return { destination: "review", flagged: false };
  if (topics.length > 1) return { destination: "review", flagged: false };
  const hasAttachment = /^Attachments: /m.test(text);
  if (hasAttachment && topics.length === 1 && topics[0] !== "fees")
    return { destination: "verified", flagged: false };
  return { destination: "general", flagged: false };
}
