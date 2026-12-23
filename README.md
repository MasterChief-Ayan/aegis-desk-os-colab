# AEGIS OS

A mailroom and review tool for study-abroad agencies: it sorts student email, flags
questionable documents for a person to check, and never sends anything without human approval.

Originally prototyped in Lovable; now runs on its own Supabase project.

- **Setup and deployment:** see [SETUP.md](SETUP.md)
- **Get it running (paste-in checklist):** see [FILL-IN.md](FILL-IN.md)
- **Rules for code changes:** see [AGENTS.md](AGENTS.md)
- **Gmail intake (read-only):** see [SETUP.md, step 8](SETUP.md#8-email-intake-from-gmail-new-mail-arrives-by-itself)
- **Quality tests for the AI:** see [evals/README.md](evals/README.md)

## Development

```sh
bun install
cp .env.example .env   # fill in your Supabase project values
bun run dev
bun run test
```
