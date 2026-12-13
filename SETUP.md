# Setting up AEGIS OS on your own Supabase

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

1. Authentication → Users → **Invite user** → the founder's email. She accepts and sets a password.
2. SQL Editor:

```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = 'FOUNDER EMAIL HERE';
```

## 5. Add agencies and their staff

1. Sign in as the founder → `/super-admin-ledger` → **Add agency**.
2. Invite each counselor in Supabase (Authentication → Users → Invite user).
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

They create a throwaway database, apply every migration, and check 33 rules, such as: a
stranger who signs up sees nothing, Agency A never sees Agency B, mail cannot be deleted, and
the founder cannot read student mail.

To regenerate the TypeScript database types after future schema changes:

```sh
supabase gen types typescript --linked > src/integrations/supabase/types.ts
```
