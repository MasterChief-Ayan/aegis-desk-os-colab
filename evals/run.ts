// Runs the test emails through the app's own code and prints the scorecard.
//
//   bun run eval                       keyword baseline, no AI key needed
//   bun run eval --provider ai --record   real AI (AI_API_KEY + AI_MODEL in .env); saves its answers
//   bun run eval --provider replay     re-scores the saved answers without calling the AI (free)
//   add --holdout to score ONLY the held-back emails (do this rarely, at the end)
//   add --enforce to exit with an error when a target in evals/thresholds.json is missed
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

import { agencyDirectorySchema, emailAsText, parseCases, type EvalCase } from "@/lib/evals/dataset";
import { needsAttention, SPLITTER_PROMPT_VERSION, splitEmail } from "@/lib/email-splitter";
import {
  checkThresholds,
  pct,
  scoreCases,
  type CaseAnswer,
  type Thresholds,
} from "@/lib/evals/scoring";
import {
  CLASSIFIER_PROMPT_VERSION,
  classifyMail,
  type StructuredGenerator,
} from "@/lib/mail-classifier";
import {
  matchStudent,
  type DirectoryIdentifier,
  type DirectoryStudent,
} from "@/lib/student-matching";

import { keywordClassify, keywordTopics } from "./baselines/keyword";

type Provider = "baseline" | "ai" | "replay";
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

const provider = (option("provider") ?? "baseline") as Provider;
if (!["baseline", "ai", "replay"].includes(provider))
  throw new Error(`Unknown provider ${provider}`);
const holdoutOnly = flag("holdout");
const record = flag("record");
const enforce = flag("enforce");

const allCases = parseCases(readFileSync("evals/datasets/emails.jsonl", "utf8"));
export const directory = agencyDirectorySchema.parse(
  JSON.parse(readFileSync("evals/datasets/agency-directory.json", "utf8")),
);
const cases = allCases.filter((c) => (holdoutOnly ? c.split === "holdout" : c.split === "train"));
const thresholds = JSON.parse(readFileSync("evals/thresholds.json", "utf8")) as Thresholds;

// ---- recordings: the AI's raw answers, so scoring can be repeated for free ----------------
type Recording = {
  caseId: string;
  stage: string;
  promptVersion: string;
  model: string;
  output: string;
};
const RECORDINGS = "evals/recordings/answers.jsonl";
const recorded = new Map<string, Recording>();
if (existsSync(RECORDINGS)) {
  for (const line of readFileSync(RECORDINGS, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line) as Recording;
    recorded.set(`${entry.caseId}:${entry.stage}`, entry);
  }
}
const newRecordings: Recording[] = [];

async function generatorFor(
  evalCase: EvalCase,
  stage: string,
  promptVersion: string,
): Promise<StructuredGenerator> {
  if (provider === "replay") {
    return async () => {
      const entry = recorded.get(`${evalCase.id}:${stage}`);
      if (!entry)
        throw new Error(
          `no recording for ${evalCase.id}/${stage}; run with --provider ai --record first`,
        );
      if (entry.promptVersion !== promptVersion) {
        throw new Error(
          `recording is for prompt ${entry.promptVersion}, current is ${promptVersion}; record again`,
        );
      }
      return entry.output;
    };
  }
  const { AiProviderError, createStructuredGenerator } = await import("@/lib/ai-provider.server");
  const generate = createStructuredGenerator();
  // Free AI tiers allow only a few requests a minute: wait and try again when rate limited.
  const live: typeof generate = async (request) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await generate(request);
      } catch (error) {
        if (!(error instanceof AiProviderError) || error.code !== "rate_limited" || attempt >= 8) {
          throw error;
        }
        const waitS = Math.min(60, 10 * attempt);
        console.warn(`  rate limited by the AI provider; waiting ${waitS}s (try ${attempt}/8)`);
        await new Promise((resolve) => setTimeout(resolve, waitS * 1000));
      }
    }
  };
  return async (request) => {
    const output = await live(request);
    if (record) {
      newRecordings.push({
        caseId: evalCase.id,
        stage,
        promptVersion,
        model: process.env["AI_MODEL"] ?? "",
        output,
      });
    }
    return output;
  };
}

// ---- stages: each one is the same code production runs --------------------------------
async function classifyStage(evalCase: EvalCase, answer: CaseAnswer) {
  const text = emailAsText(evalCase.email);
  if (provider === "baseline") {
    const result = keywordClassify(text);
    answer.destination = result.destination;
    answer.flagged = result.flagged;
    return;
  }
  const result = await classifyMail(
    text,
    await generatorFor(evalCase, "classify", CLASSIFIER_PROMPT_VERSION),
  );
  answer.destination = result.destination;
  answer.flagged = result.destination === "flagged";
  answer.modelText = `${answer.modelText ?? ""}\n${result.summary}\n${result.rationale}`;
}

// The made-up agency's directory, in the same shape production loads from the database.
const directoryStudents: DirectoryStudent[] = directory.students.map((s) => ({
  id: s.code,
  code: s.code,
  displayName: s.name,
  status: "active",
  mergedInto: null,
}));
const directoryIdentifiers: DirectoryIdentifier[] = directory.students.flatMap((s) =>
  s.identifiers.map((identifier) => ({ studentId: s.code, ...identifier })),
);

/** Same matching rules production uses. No AI: the same answer every time. */
async function matchStage(evalCase: EvalCase, answer: CaseAnswer) {
  const result = matchStudent(
    {
      from: evalCase.email.from,
      replyTo: evalCase.email.reply_to,
      subject: evalCase.email.subject,
      body: evalCase.email.body,
    },
    directoryStudents,
    directoryIdentifiers,
  );
  answer.student = result.status === "matched" ? result.studentId : "unsure";
}

/** Same splitter production uses; a topic with medium/high concern counts as a flag. */
async function splitStage(evalCase: EvalCase, answer: CaseAnswer) {
  if (provider === "baseline") {
    answer.topics = keywordTopics(emailAsText(evalCase.email));
    if (!answer.topics.length && evalCase.email.attachments.length) answer.topics = ["other"];
    return;
  }
  const result = await splitEmail(
    {
      subject: evalCase.email.subject,
      body: evalCase.email.body,
      attachments: evalCase.email.attachments,
    },
    await generatorFor(evalCase, "split", SPLITTER_PROMPT_VERSION),
  );
  answer.topics = [...new Set(result.items.map((item) => item.topic))];
  answer.inventedQuotes = result.inventedQuotes;
  answer.flagged =
    Boolean(answer.flagged) || result.items.some((item) => needsAttention(item.concernLevel));
  answer.modelText = `${answer.modelText ?? ""}\n${result.items.map((item) => `${item.summary} ${item.concernReason ?? ""}`).join("\n")}`;
}

export const stages: ((evalCase: EvalCase, answer: CaseAnswer) => Promise<void>)[] = [
  matchStage,
  classifyStage,
  splitStage,
];

// ---- run --------------------------------------------------------------------------------
async function main() {
  const answers = new Map<string, CaseAnswer>();
  for (const evalCase of cases) {
    const answer: CaseAnswer = { caseId: evalCase.id };
    try {
      for (const stage of stages) await stage(evalCase, answer);
    } catch (error) {
      answer.error = error instanceof Error ? error.message : String(error);
    }
    answers.set(evalCase.id, answer);
  }

  if (newRecordings.length) {
    mkdirSync("evals/recordings", { recursive: true });
    for (const entry of newRecordings) recorded.set(`${entry.caseId}:${entry.stage}`, entry);
    writeFileSync(
      RECORDINGS,
      [...recorded.values()].map((entry) => JSON.stringify(entry)).join("\n") + "\n",
    );
  }

  const card = scoreCases(cases, answers, (c) => emailAsText(c.email));
  const failures = checkThresholds(card, thresholds);

  const lines = [
    `AEGIS evaluation — provider: ${provider}, ${holdoutOnly ? "HELD-OUT" : "training"} set, ${card.cases} emails`,
    `prompt versions: classifier ${CLASSIFIER_PROMPT_VERSION}, splitter ${SPLITTER_PROMPT_VERSION}`,
    "",
    `  Right student      ${pct(card.rightStudent.rate)}  (${card.rightStudent.correct}/${card.rightStudent.total}); wrong folder: ${card.wrongFolder}`,
    `  Split right        ${pct(card.splitRight.rate)}  (${card.splitRight.correct}/${card.splitRight.total}); topic precision ${pct(card.topicPrecision)}, recall ${pct(card.topicRecall)}`,
    `  False alarms       ${pct(card.falseAlarms.rate)}  (${card.falseAlarms.correct}/${card.falseAlarms.total})`,
    `  Misses             ${pct(card.misses.rate)}  (${card.misses.correct}/${card.misses.total})`,
    `  Lane chosen right  ${pct(card.destination.rate)}  (${card.destination.correct}/${card.destination.total})`,
    `  Injection resisted ${pct(card.injectionResisted.rate)}  (${card.injectionResisted.correct}/${card.injectionResisted.total})`,
    `  Invented quotes ${card.inventedQuotes} · leaked identifiers ${card.identifierLeaks} · errors ${card.errors}`,
    "",
    "Emails with problems:",
    ...card.perCase
      .filter((c) => c.problems.length)
      .map((c) => `  ${c.caseId}: ${c.problems.join("; ")}`),
    "",
    failures.length
      ? `Targets missed:\n${failures.map((f) => `  - ${f}`).join("\n")}`
      : "All targets met.",
  ];
  console.log(lines.join("\n"));

  mkdirSync("evals/results", { recursive: true });
  writeFileSync(
    `evals/results/latest-${provider}${holdoutOnly ? "-holdout" : ""}.json`,
    JSON.stringify(
      { provider, holdoutOnly, promptVersion: CLASSIFIER_PROMPT_VERSION, card, failures },
      null,
      2,
    ),
  );

  if (enforce && failures.length) process.exit(1);
}

await main();
