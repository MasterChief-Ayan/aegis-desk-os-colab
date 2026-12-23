# FILL-IN: from code to a working app

All the code is written. What's left is pasting values into `.env` and into the hosting settings,
plus a few clicks. Check your progress at any time:

```sh
bun run setup:check            # what is missing or wrong, and where to get it
bun run setup:check --online   # also tests the Supabase keys, the database and the AI key
```

Nothing below needs a card. Gmail works by checking each inbox once a minute (no Google Pub/Sub,
no Google billing).

---

## A. Do now (nothing needed from Rimsha)

1. **Accept the Supabase invite** from your email.
2. **Create your settings file**
   ```sh
   cp .env.example .env
   bun run setup:secrets          # paste its 3 lines into .env
   ```
   Generate these secrets **once** and keep them.
3. **Supabase values → `.env`** (Supabase → Project Settings):
   - Data API → **Project URL** → `VITE_SUPABASE_URL` and `SUPABASE_URL`
   - API Keys → **Publishable key** → `VITE_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_PUBLISHABLE_KEY`
   - API Keys → **Secret key** → `SUPABASE_SERVICE_ROLE_KEY` (server only, never share)
4. **Free AI key → `.env`**
   - aistudio.google.com → **Get API key** → **Create API key** → `AI_API_KEY`
   - Copy a current **"flash"** model name from AI Studio → `AI_MODEL`
   - Keep `AI_BASE_URL` as it is in the template.
   - **Test emails only.** On the free tier Google may use what you send. Switch to a paid key
     (OpenAI or paid Gemini) before any real student email.
5. **Create the database** (Supabase CLI):
   ```sh
   supabase login
   supabase link --project-ref YOUR-PROJECT-REF   # the part before .supabase.co
   supabase db push                               # tables and rules; NOT the demo data
   ```
6. **Supabase → Authentication**
   - Sign In / Providers → turn **off** "Allow new users to sign up".
   - URL Configuration → Site URL `http://localhost:3000` (you change it in step B4).
7. **Make Rimsha the founder**
   - Authentication → Users → **Add user → Create new user** → her email, tick **Auto Confirm
     User**. On a call, **she types her own password** in that box. The app has no "set password
     from email" page yet, so email invites won't work.
   - SQL Editor:
     ```sql
     INSERT INTO public.user_roles (user_id, role)
     SELECT id, 'admin' FROM auth.users WHERE email = 'HER EMAIL';
     ```
   - Create yourself the same way. You'll join a test agency as its admin in step D.
8. **Check and test**
   ```sh
   bun run setup:check --online
   bun run eval -- --provider ai --record      # first real AI scores (made-up emails)
   bun run dev                                 # http://localhost:3000
   ```

## B. Put it online (free Cloudflare account, no card)

1. Sign up at dash.cloudflare.com, then run `npx wrangler login`.
2. Run `bun run deploy`. The last line prints the app address, for example
   `https://masterchief-ayan-aegis-desk-os-colab.<you>.workers.dev`.
3. Put that address in `.env` as `APP_URL`.
4. Supabase → Authentication → URL Configuration: Site URL = the app address. Add the address
   and `http://localhost:3000` under Redirect URLs.
5. Cloudflare → Workers → the app → **Settings → Variables and Secrets** → add every value from
   `.env` that does **not** start with `VITE_`, each as type **Secret**. A plain-text variable
   would be wiped by the next deploy.
6. Run `bun run deploy` again.
7. **Run intake every minute:** Supabase → Database → Extensions → enable `pg_cron` and `pg_net`.
   Then paste `supabase/manual/schedule-intake.sql` into the SQL Editor, replacing the 2 values
   marked PASTE.

## C. From Rimsha (send her the app address first)

She does this in her Google Cloud project (Google Auth Platform):

1. **Clients → Create client → Web application**, named `AEGIS web`. Under Authorized redirect
   URIs, add both:
   - `https://YOUR-APP/api/gmail/oauth/callback`
   - `http://localhost:3000/api/gmail/oauth/callback`
2. She sends you the **Client ID** → `GOOGLE_CLIENT_ID`.
3. **Client secret:** on a call, **she pastes it herself** into your `.env`
   (`GOOGLE_CLIENT_SECRET`) and into Cloudflare as a Secret. It never goes in chat.
4. **Audience → Test users:** she adds the Gmail address of each pilot inbox, up to 100.
5. Run `bun run deploy` again.

## D. First real test

1. Sign in as Rimsha → `/super-admin-ledger` → **Add agency** (for example "Test Agency").
2. **Add a team member to an agency:** your email, role `agency_admin`.
3. Mark milestone 1 paid → switch **intake on** for that agency.
4. Sign in as yourself → inbox → **Connect Gmail (read-only)**. Use a test-user Gmail.
5. Send a made-up email to that Gmail. Within about 2 minutes it shows up, sorted.

During the pilot, Google ends access after 7 days, so the card then asks to **Reconnect Gmail**.

---

## Where each value comes from

| Setting | From | Where |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `SUPABASE_URL` | You | Supabase → Settings → Data API |
| `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY` | You | Supabase → Settings → API Keys |
| `SUPABASE_SERVICE_ROLE_KEY` | You | Supabase → Settings → API Keys → Secret key |
| `AI_API_KEY`, `AI_MODEL` | You | aistudio.google.com (free) / platform.openai.com (paid) |
| `AI_BASE_URL` | Template | Gemini value already filled in; empty for OpenAI |
| `APP_URL` | You | printed by `bun run deploy` |
| `TOKEN_ENCRYPTION_KEY`, `OAUTH_STATE_SECRET`, `INTAKE_CRON_SECRET` | You | `bun run setup:secrets` |
| `GOOGLE_CLIENT_ID` | Rimsha | Google Auth Platform → Clients |
| `GOOGLE_CLIENT_SECRET` | Rimsha, pasted by her | same client |
| `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUSH_SERVICE_ACCOUNT` | Leave empty | optional instant notices, need Google billing |
