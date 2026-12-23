# Setting up AEGIS OS on your own Supabase

> **Short version: follow [FILL-IN.md](FILL-IN.md).** This file has the background.

This replaces Lovable Cloud. Do the steps in order. Nothing here needs real student data.

## 0. Before you push this branch

The repository is still connected to Lovable, and anything pushed to `main` syncs back into
Lovable. **Push this work to a branch** (for example `production-hardening`) and only merge it
into `main` after disconnecting Lovable's GitHub sync (Lovable → Project settings → Git →
Disconnect). Never force-push `main`.

## 1. Create the Supabase project (founder)

1. supabase.com → sign in with GitHub → new organization (Free plan).
2. New project: name `aegis-os`, generate a database password and keep it private,
   region **South Asia (Mumbai)**.
3. Organization settings → Team → invite the developer as Administrator.

## 2. Apply the database (developer)

Install the Supabase CLI, then from the repository folder:

```sh
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase db push          # applies supabase/migrations only — the demo seed is NOT sent
```

No CLI? Open **SQL Editor** in the dashboard and run each file in `supabase/migrations/` in
filename order.

## 3. Authentication settings (dashboard)

- **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up".
  People get in only by invitation.
- **Authentication → URL Configuration**: set the Site URL to the app's address and add it
  (plus `http://localhost:3000` for development) to Redirect URLs.
- **Google sign-in (optional)**: Authentication → Sign In / Providers → Google → add a Google
  OAuth client ID and secret from Google Cloud Console. Only invited people can use it.

## 4. Make the founder an admin (once)

1. Authentication → Users → **Add user → Create new user** → the founder's email, tick Auto Confirm
   User; she types her own password. (Email invites need a set-password page the app doesn't have yet.)
2. SQL Editor:

```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = 'FOUNDER EMAIL HERE';
```

## 5. Add agencies and their staff

1. Sign in as the founder → `/super-admin-ledger` → **Add agency**.
2. Create each counselor in Supabase (Authentication → Users → Add user → Create new user).
3. Back in the ledger → **Add a team member to an agency** → choose the agency, enter their
   email and role. They will see only that agency's mail.

## 6. Environment variables

Copy `.env.example` to `.env` for local work, and set the same values in the hosting
provider's settings. `AI_API_KEY`, `AI_MODEL` and (later) `SUPABASE_SERVICE_ROLE_KEY` are
**server-only secrets**: never commit them and never prefix them with `VITE_`.

Choose an AI provider whose API terms say it does not train on your data, and name it in the
agency contract.

## 7. Run, test, deploy

```sh
bun install
bun run dev            # http://localhost:3000
bun run test           # unit tests
bun run build          # production build (Cloudflare Workers by default)
```

Database security tests (needs a local PostgreSQL 15+):

```sh
PGHOST=localhost PGUSER=postgres ./scripts/test-db.sh
```

They create a throwaway database, apply every migration, and check every rule (security, students, topics, intake), such as: a
stranger who signs up sees nothing, Agency A never sees Agency B, mail cannot be deleted, and
the founder cannot read student mail.

To regenerate the TypeScript database types after future schema changes:

```sh
supabase gen types typescript --linked > src/integrations/supabase/types.ts
```

## 8. Email intake from Gmail (new mail arrives by itself)

How it works (default, no card needed): `/api/intake/run` is called every minute. It asks each
connected Gmail inbox for new mail, queues each new email, then reads each one, matches the student, splits topics, and stores only the sender, subject, short
summaries and concern levels. Email text is never stored. Failed emails are retried 3 times,
then shown in the "Could not process" list with a "Try again" button.

Access is **read-only** (`gmail.readonly`). AEGIS never sends, deletes or changes email.

Optional: with a Google Cloud billing account you can add Pub/Sub push (Gmail notifies
`/api/gmail/push` instantly). It is switched on only when `GMAIL_PUBSUB_TOPIC` and
`GMAIL_PUSH_SERVICE_ACCOUNT` are both set. Steps 8.1.4–8.1.6 below are only for that.

### 8.1 Google Cloud (founder, once)

1. Create a Google Cloud project. Enable the **Gmail API** and the **Cloud Pub/Sub API**.
2. Google Auth Platform → Branding/Audience: user type **External**, add the app name, support
   email, privacy policy and home page links. Data Access: add the `gmail.readonly` scope.
3. Clients → **Create OAuth client** → Web application. Authorized redirect URI:
   `https://YOUR-APP/api/gmail/oauth/callback`. Copy the client ID and secret.
4. Pub/Sub → **Create topic** `gmail-intake`. On the topic, add the principal
   `gmail-api-push@system.gserviceaccount.com` with the role **Pub/Sub Publisher**.
5. IAM → create a service account, e.g. `gmail-push@PROJECT.iam.gserviceaccount.com` (no roles
   needed).
6. Pub/Sub → **Create subscription** on the topic: delivery type **Push**, endpoint
   `https://YOUR-APP/api/gmail/push`, **Enable authentication** with the service account from
   step 5. Leave the audience empty (it defaults to the endpoint URL).

**Important limits (Google rules, not ours):**

- While the app is in **Testing**, only listed test users can connect (up to 100), and access
  stops after **7 days**. The card then shows "Needs reconnecting". Fine for a pilot only.
- For real agencies the app must be **In production** and pass Google's verification. Because
  `gmail.readonly` is a *restricted* scope, this includes a yearly third-party security
  assessment (CASA). Start this early: it takes weeks and has a cost.

### 8.2 Server secrets

Add these to the server environment (never `VITE_`). Generate the random ones with
`openssl rand -base64 32`.

| Name | Value |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key (server only) |
| `APP_URL` | `https://YOUR-APP` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From 8.1 step 3 |
| `GMAIL_PUBSUB_TOPIC` | `projects/PROJECT-ID/topics/gmail-intake` |
| `GMAIL_PUSH_SERVICE_ACCOUNT` | The service account email from 8.1 step 5 |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes, base64 (encrypts stored Gmail access) |
| `OAUTH_STATE_SECRET` | Random, at least 32 characters |
| `INTAKE_CRON_SECRET` | Random, at least 32 characters |
| `AI_API_KEY`, `AI_MODEL` | Needed, or intake runs will wait with "The AI key is not set up yet" |

Losing `TOKEN_ENCRYPTION_KEY` only means every agency must reconnect Gmail once.

### 8.3 Run intake every minute

Supabase → Database → Extensions: enable `pg_cron` and `pg_net`. Then, in the SQL editor
(replace the URL and secret):

```sql
select vault.create_secret('PASTE-INTAKE_CRON_SECRET', 'intake_cron_secret');
select cron.schedule('aegis-intake', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-APP/api/intake/run',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'intake_cron_secret')
    ),
    timeout_milliseconds := 30000
  );
$$);
```

The same run also renews Gmail notifications, which Google stops after 7 days otherwise.

### 8.4 Switch an agency on

1. Founder: in the ledger, mark milestone 1 paid and switch **intake on** for the agency. Only
   mail received after this moment is ever processed.
2. The agency's admin (role `agency_admin`): open the inbox → **Connect Gmail (read-only)** →
   choose the agency's mailbox → allow. The card shows the address and "Connected".
3. Send a test email to that mailbox. Within about a minute it appears in the inbox.

To stop: the agency admin clicks **Disconnect** (stored access is wiped), or the founder
switches intake off. Agencies can also remove access at myaccount.google.com/permissions.
