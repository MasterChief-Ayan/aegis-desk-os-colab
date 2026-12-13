import { useState, type FormEvent } from "react";
import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AEGIS_BRAND } from "@/lib/meridian-constants";
import { supabase } from "@/integrations/supabase/client";

const credentialsSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
});

export function MeridianAuth({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    const validated = credentialsSchema.safeParse({ email, password });
    if (!validated.success) {
      setNotice("Enter a valid email and a password with at least 8 characters.");
      return;
    }

    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword(validated.data);
      if (error) throw error;
      onAuthenticated();
    } catch {
      setNotice(
        "We couldn't sign you in. Check your details, or ask your agency administrator for an invitation.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function socialSignIn() {
    setBusy(true);
    try {
      // Google sign-in only works for people who were invited first (sign-ups are disabled).
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch {
      toast.error("Unable to continue with Google.");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto grid min-h-screen max-w-7xl items-center gap-12 px-5 py-12 md:grid-cols-[1fr_420px] md:px-12">
        <section className="hidden md:block">
          <div className="mb-14 flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <span className="font-display text-lg font-bold">A</span>
            </div>
            <span className="font-display text-lg font-semibold">{AEGIS_BRAND}</span>
          </div>
          <div className="max-w-xl">
            <p className="mb-5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-primary">
              <span className="size-1.5 rounded-full bg-primary" /> A calmer way to work
            </p>
            <h1 className="font-display text-5xl font-medium leading-tight">
              Good work deserves a thoughtful workspace.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-muted-foreground">
              Bring every application conversation, careful review, and meaningful update into one
              composed place.
            </p>
            <div className="mt-12 grid max-w-lg grid-cols-3 border-y border-border py-5">
              {[
                ["01", "Considered"],
                ["02", "Connected"],
                ["03", "Accountable"],
              ].map(([number, label]) => (
                <div key={number}>
                  <div className="font-mono text-xs text-primary">{number}</div>
                  <div className="mt-2 text-sm text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 md:hidden">
            <div className="grid size-10 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <span className="font-display text-lg font-bold">A</span>
            </div>
            <span className="font-display text-lg font-semibold">{AEGIS_BRAND}</span>
          </div>
          <div className="border-y border-border py-8 sm:border sm:px-8">
            <div className="mb-7">
              <div className="mb-3 grid size-10 place-items-center rounded-lg bg-secondary text-primary">
                <LockKeyhole className="size-5" />
              </div>
              <h2 className="font-display text-2xl font-semibold">Welcome back</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in to continue to your office.
              </p>
            </div>
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-2">
                <Label htmlFor="meridian-email">Work email</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="meridian-email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={255}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="meridian-password">Password</Label>
                <Input
                  id="meridian-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              {notice && (
                <p role="status" className="text-sm text-muted-foreground">
                  {notice}
                </p>
              )}
              <Button type="submit" className="h-11 w-full" disabled={busy}>
                {busy ? "Please wait…" : "Sign in"}
                {!busy && <ArrowRight className="size-4" />}
              </Button>
            </form>
            <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              OR CONTINUE WITH
              <span className="h-px flex-1 bg-border" />
            </div>
            <div className="grid grid-cols-1 gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={busy}
                onClick={() => void socialSignIn()}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
                Continue with Google
              </Button>
            </div>
            <p className="mt-6 text-center text-sm text-muted-foreground">
              Accounts are by invitation only. Ask your agency administrator for access.
            </p>
          </div>
          <p className="mt-5 text-center text-xs text-muted-foreground">
            A private workspace for education advisory teams.
          </p>
        </section>
      </div>
    </main>
  );
}
