# Evaluations: how good is the AI, in numbers

The app is tested like an exam: made-up student emails with the correct answer written down
first, then a score for how often the app gets it right.

## Files

| File | What it is |
| --- | --- |
| `datasets/emails.jsonl` | One made-up email per line, with the expected student, topics, folder and whether it needs a flag |
| `datasets/agency-directory.json` | The made-up agency's students and their email addresses |
| `thresholds.json` | The targets (right student 99%, split right 95%, false alarms under 10% …) |
| `baselines/keyword.ts` | A simple keyword sorter, so everything runs without an AI key |
| `recordings/answers.jsonl` | Saved AI answers, so scores can be recalculated for free |

## Commands

```sh
bun run eval                              # keyword baseline (no AI key)
bun run eval --provider ai --record       # real AI, saves its answers
bun run eval --provider replay            # re-score saved answers, no AI calls
bun run eval --provider ai --holdout      # held-back emails only — rarely, at the end
bun run eval --provider ai --enforce      # fail if any target is missed (used in CI)
```

## Rules

1. Write the expected answer **before** running the app on a new email.
2. Never look at the `holdout` emails while improving prompts. They show whether the app works
   on emails it was not tuned on.
3. Change one thing at a time, then re-run all emails.
4. When the AI's instructions change, raise `CLASSIFIER_PROMPT_VERSION` (or the splitter's
   version) and record again.
5. Use made-up details only. Real agency emails go in only with written permission and with
   names, passport numbers and account numbers removed.

## Adding emails

Add a line to `datasets/emails.jsonl` (copy an existing one). Aim for about 100 training
emails and 20 held-back emails, covering: several topics in one email, parents writing,
same-name students, siblings, forwarded chains, quoted replies, Hindi/English mix, vague
emails, hidden instructions and documents that need a flag.
