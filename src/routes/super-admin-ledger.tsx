import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Clock3, Landmark, LogOut, MessageSquareText, Plus, ShieldCheck, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { MeridianAuth } from "@/components/meridian-auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  AEGIS_BRAND,
  canEnableAgencyIntake,
  calculateNetLifetimeValue,
  ONBOARDING_MILESTONE_1,
  ONBOARDING_MILESTONE_1_VALUE,
  ONBOARDING_MILESTONE_2,
  ONBOARDING_MILESTONE_2_VALUE,
} from "@/lib/meridian-constants";
import { addAgencyMember, createLedgerTransaction, getLedgerData, setAgencyIntake, updateLedgerTransaction } from "@/lib/meridian.functions";
import type { Tables } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";

type LedgerTransaction = Tables<"ledger_transactions">;
type AuditMessage = Tables<"support_messages">;
type CustomFolder = Tables<"custom_folders">;

export const Route = createFileRoute("/super-admin-ledger")({
  head: () => ({
    meta: [
      { title: `Founder ledger | ${AEGIS_BRAND}` },
      { name: "description", content: `Restricted founder operations and milestone ledger for ${AEGIS_BRAND}.` },
      { property: "og:title", content: `Founder ledger | ${AEGIS_BRAND}` },
      { property: "og:description", content: `Restricted founder operations and milestone ledger for ${AEGIS_BRAND}.` },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FounderLedger,
});

function FounderLedger() {
  const getLedger = useServerFn(getLedgerData);
  const addTransaction = useServerFn(createLedgerTransaction);
  const changeTransaction = useServerFn(updateLedgerTransaction);
  const changeIntake = useServerFn(setAgencyIntake);
  const addMember = useServerFn(addAgencyMember);
  const [userId, setUserId] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [messages, setMessages] = useState<AuditMessage[]>([]);
  const [folders, setFolders] = useState<CustomFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clock, setClock] = useState(Date.now());

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getLedger();
      setTransactions(data.transactions);
      setMessages(data.messages);
      setFolders(data.folders);
      setAuthorized(true);
    } catch {
      setAuthorized(false);
    } finally {
      setLoading(false);
    }
  }, [getLedger]);

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" && active) {
        setUserId("");
        setUserEmail("");
        setAuthorized(null);
        setTransactions([]);
        setMessages([]);
        setFolders([]);
      }
      if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && active) {
        if (session?.user) {
          setUserId(session.user.id);
          setUserEmail(session.user.email ?? "");
        }
      }
    });
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      if (data.user) {
        setUserId(data.user.id);
        setUserEmail(data.user.email ?? "");
      }
      setAuthChecked(true);
    }).catch(() => {
      if (active) setAuthChecked(true);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (userId) void refresh();
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`meridian-ledger-${userId}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ledger_transactions" }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "support_messages" }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "custom_folders" }, () => void refresh())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, refresh]);

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const metrics = useMemo(() => {
    const paidMilestone1 = transactions.filter((row) => row.milestone_1_status === "PAID").length;
    const total = transactions.filter((row) => row.milestone_1_status === "PAID").length * ONBOARDING_MILESTONE_1_VALUE +
      transactions.filter((row) => row.milestone_2_status === "PAID").length * ONBOARDING_MILESTONE_2_VALUE;
    return { total, paidMilestone1, pendingMilestone2: transactions.filter((row) => row.milestone_2_status !== "PAID").length };
  }, [transactions]);

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) toast.error("Unable to sign out. Please try again.");
  }

  async function submitTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const agencyName = String(form.get("agency-name") ?? "").trim();
    const authorizedDomain = String(form.get("domain") ?? "").trim().toLowerCase();
    const milestone1Status = String(form.get("milestone-1") ?? "PENDING");
    const milestone2Status = String(form.get("milestone-2") ?? "PENDING");
    const domainPattern = /^(?=.{3,255}$)[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/i;
    if (agencyName.length < 2 || agencyName.length > 120 || !domainPattern.test(authorizedDomain)) {
      toast.error("Enter an agency name and a valid authorized domain.");
      return;
    }
    setSaving(true);
    try {
      const transaction = await addTransaction({
        data: {
          agencyName,
          authorizedDomain,
          milestone1Status: milestone1Status as "PENDING" | "PAID",
          milestone2Status: milestone2Status as "PENDING" | "PAID",
        },
      });
      setTransactions((current) => [transaction, ...current]);
      setDialogOpen(false);
      toast.success("Agency added to the ledger.");
    } catch {
      toast.error("The ledger entry could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function setMilestone(transaction: LedgerTransaction, milestone: 1 | 2, status: "PENDING" | "PAID") {
    setSaving(true);
    try {
      await changeTransaction({ data: { id: transaction.id, milestone1Status: milestone === 1 ? status : transaction.milestone_1_status as "PENDING" | "PAID", milestone2Status: milestone === 2 ? status : transaction.milestone_2_status as "PENDING" | "PAID" } });
      setTransactions((rows) => rows.map((row) => row.id === transaction.id ? {
        ...row,
        milestone_1_status: milestone === 1 ? status : row.milestone_1_status,
        milestone_1_paid_at: milestone === 1 ? status === "PAID" ? new Date().toISOString() : null : row.milestone_1_paid_at,
        milestone_2_status: milestone === 2 ? status : row.milestone_2_status,
        net_lifetime_value: calculateNetLifetimeValue(
          (milestone === 1 ? status === "PAID" : row.milestone_1_status === "PAID"),
          (milestone === 2 ? status === "PAID" : row.milestone_2_status === "PAID"),
        ),
      } : row));
      toast.success(`Milestone ${milestone} updated.`);
    } catch {
      toast.error("This milestone could not be updated.");
    } finally {
      setSaving(false);
    }
  }

  async function submitMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const agencyId = String(form.get("member-agency") ?? "");
    const email = String(form.get("member-email") ?? "").trim().toLowerCase();
    const role = String(form.get("member-role") ?? "counselor") as "agency_admin" | "counselor";
    if (!agencyId || !email.includes("@")) {
      toast.error("Choose an agency and enter the person's email.");
      return;
    }
    setSaving(true);
    try {
      await addMember({ data: { agencyId, email, role } });
      formElement.reset();
      toast.success("Team member added. They will see their agency's mail after signing in.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The team member could not be added.");
    } finally {
      setSaving(false);
    }
  }

  async function setIntake(transaction: LedgerTransaction, enabled: boolean) {
    setSaving(true);
    try {
      const result = await changeIntake({ data: { transactionId: transaction.id, enabled } });
      setTransactions((rows) => rows.map((row) => row.id === transaction.id ? {
        ...row,
        intake_enabled: result.intake_enabled,
        intake_started_at: result.intake_started_at,
      } : row));
      toast.success(enabled ? "Agency intake is connected." : "Agency intake is off.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The agency intake setting could not be changed.");
    } finally {
      setSaving(false);
    }
  }

  if (!authChecked) return <div className="min-h-screen animate-pulse bg-background p-8"><div className="mx-auto max-w-5xl space-y-4"><div className="h-14 bg-card" /><div className="h-36 bg-card" /></div></div>;
  if (!userId) return <MeridianAuth onAuthenticated={() => { void supabase.auth.getUser().then(({ data }) => { if (data.user) { setUserId(data.user.id); setUserEmail(data.user.email ?? ""); } }); }} />;

  if (authorized === false) return <div className="grid min-h-screen place-items-center bg-background px-5"><div className="max-w-md text-center"><div className="mx-auto mb-4 grid size-12 place-items-center rounded-xl bg-destructive/10 text-destructive"><ShieldCheck className="size-5" /></div><h1 className="font-display text-2xl font-semibold">This ledger is restricted</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">The signed-in account does not have founder access. Founder access is granted once by the database owner (see SETUP.md).</p><div className="mt-6 flex justify-center gap-2"><Link to="/"><Button variant="outline"><ArrowLeft className="size-4" />Return to workspace</Button></Link><Button variant="ghost" onClick={() => void signOut()}><LogOut className="size-4" />Sign out</Button></div></div></div>;

  return <main className="min-h-screen bg-background text-foreground"><div className="mx-auto max-w-[1450px] px-4 py-5 sm:px-8 sm:py-8">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5"><div><Link to="/" className="mb-4 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />Return to {AEGIS_BRAND}</Link><div className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-primary" /><span className="text-[10px] font-medium uppercase tracking-[0.13em] text-primary">Private founder area</span></div><h1 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">Super Admin Payment Ledger</h1><p className="mt-1 text-sm text-muted-foreground">Company milestones and incoming client communications.</p></div><div className="flex items-center gap-2"><Badge variant="outline" className="hidden gap-1.5 py-1.5 text-[10px] sm:inline-flex"><ShieldCheck className="size-3 text-primary" />Authorized session</Badge><Button variant="outline" size="sm" className="gap-2" onClick={() => void signOut()}><LogOut className="size-3.5" /><span className="hidden sm:inline">Sign out</span></Button></div></header>

    <section className="mt-6 grid gap-x-6 border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-border">{[{ title: "Total Upfront ARR Secured (INR)", value: `₹${metrics.total.toLocaleString("en-IN")}`, sub: "Paid onboarding milestones", icon: Landmark }, { title: "Active VIP Slots Locked (X/4)", value: `${metrics.paidMilestone1} / 4`, sub: "Milestone one marked paid", icon: UsersRound }, { title: "Milestone 2 Releases Pending", value: String(metrics.pendingMilestone2), sub: "Across tracked agencies", icon: Clock3 }].map(({ title, value, sub, icon: Icon }) => <div key={title} className="flex items-center gap-4 border-b border-border py-5 last:border-b-0 sm:px-5 sm:first:pl-0 sm:last:pr-0 sm:border-b-0"><div className="grid size-10 place-items-center rounded-lg bg-secondary text-primary"><Icon className="size-4" /></div><div className="min-w-0"><div className="text-[10px] leading-4 text-muted-foreground">{title}</div><div className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</div><div className="mt-0.5 text-[10px] text-muted-foreground">{sub}</div></div></div>)}</section>

    <section className="mt-7"><div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3"><div><h2 className="font-display text-base font-semibold">Agency milestone ledger</h2><p className="mt-1 text-xs text-muted-foreground">Financial and contact details are visible to the designated administrator only.</p></div><div className="flex items-center gap-2"><Button variant="outline" size="sm" className="gap-2" onClick={() => void refresh()}><Clock3 className="size-3.5" />Refresh</Button><Button size="sm" className="gap-2" onClick={() => setDialogOpen(true)}><Plus className="size-4" />Add agency</Button></div></div>
      <div className="scrollbar-subtle overflow-x-auto"><table className="w-full min-w-[1040px] border-collapse text-left"><thead><tr className="border-b border-border text-[10px] font-medium uppercase tracking-[0.09em] text-muted-foreground"><th className="px-3 py-3 font-medium">Timestamp</th><th className="px-3 py-3 font-medium">Agency Corporate Name</th><th className="px-3 py-3 font-medium">Authorized Domain</th><th className="px-3 py-3 font-medium">Email intake</th><th className="px-3 py-3 font-medium">Milestone 1 · {ONBOARDING_MILESTONE_1}</th><th className="px-3 py-3 font-medium">Milestone 2 · {ONBOARDING_MILESTONE_2}</th><th className="px-3 py-3 text-right font-medium">Net Lifetime Value</th></tr></thead><tbody>{transactions.map((transaction) => <LedgerRow key={transaction.id} transaction={transaction} clock={clock} saving={saving} onMilestone={setMilestone} onIntakeChange={setIntake} />)}{!transactions.length && <tr><td colSpan={7} className="px-3 py-14 text-center"><Landmark className="mx-auto size-6 text-muted-foreground" /><p className="mt-3 text-sm font-medium">No agency records yet</p><p className="mt-1 text-xs text-muted-foreground">Add the first company to begin tracking milestones.</p></td></tr>}</tbody></table></div>
      {loading && <div className="border-b border-border py-2 text-[10px] text-muted-foreground">Refreshing ledger…</div>}
    </section>

    <TeamMemberForm transactions={transactions} saving={saving} onSubmit={submitMember} />

    <section className="mt-8 grid gap-8 lg:grid-cols-[1fr_0.95fr]">
      <div><div className="flex items-center gap-2 border-b border-border pb-3"><MessageSquareText className="size-4 text-primary" /><div><h2 className="font-display text-sm font-semibold">Direct support messages</h2><p className="mt-1 text-[10px] text-muted-foreground">Recent notes shared with this administrator</p></div><Badge variant="outline" className="ml-auto text-[10px]">{messages.length}</Badge></div><div className="max-h-80 overflow-auto">{messages.length ? messages.map((message) => <article key={message.id} className="border-b border-border py-3"><div className="flex items-center justify-between gap-3"><span className="truncate font-mono text-[9px] text-muted-foreground">{message.user_id.slice(0, 8)}…</span><time className="shrink-0 text-[9px] text-muted-foreground">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(message.created_at))}</time></div><p className="mt-2 whitespace-pre-wrap text-xs leading-5">{message.body}</p></article>) : <p className="py-8 text-center text-xs text-muted-foreground">No support messages have arrived.</p>}</div></div>
      <div><div className="flex items-center gap-2 border-b border-border pb-3"><Plus className="size-4 text-primary" /><div><h2 className="font-display text-sm font-semibold">Folder rule activity</h2><p className="mt-1 text-[10px] text-muted-foreground">Custom sorting rules created by the team</p></div><Badge variant="outline" className="ml-auto text-[10px]">{folders.length}</Badge></div><div className="max-h-80 overflow-auto">{folders.length ? folders.map((folder) => <article key={folder.id} className="border-b border-border py-3"><div className="flex items-center justify-between gap-3"><span className="text-xs font-medium">{folder.name}</span><time className="shrink-0 text-[9px] text-muted-foreground">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(folder.created_at))}</time></div><p className="mt-1.5 text-xs leading-5 text-muted-foreground">{folder.rule}</p><div className="mt-1 font-mono text-[9px] text-muted-foreground">CREATED BY · {folder.created_by.slice(0, 8)}…</div></article>) : <p className="py-8 text-center text-xs text-muted-foreground">No custom folder rules have been added.</p>}</div></div>
    </section>
    <div className="mt-7 flex items-center gap-2 border-t border-border pt-4 text-[10px] text-muted-foreground"><ShieldCheck className="size-3.5 text-primary" />Administrator access is checked again for every ledger request.</div>
  </div>
  <LedgerDialog open={dialogOpen} onOpenChange={setDialogOpen} onSubmit={submitTransaction} saving={saving} />
  </main>;
}

function LedgerRow({ transaction, clock, saving, onMilestone, onIntakeChange }: { transaction: LedgerTransaction; clock: number; saving: boolean; onMilestone: (transaction: LedgerTransaction, milestone: 1 | 2, status: "PENDING" | "PAID") => void; onIntakeChange: (transaction: LedgerTransaction, enabled: boolean) => void }) {
  const paid1 = transaction.milestone_1_status === "PAID";
  const paid2 = transaction.milestone_2_status === "PAID";
  const canConnectIntake = canEnableAgencyIntake(transaction.milestone_1_status);
  const deadline = transaction.milestone_1_paid_at ? new Date(transaction.milestone_1_paid_at).getTime() + 14 * 24 * 60 * 60 * 1000 : null;
  const remaining = deadline ? Math.max(0, deadline - clock) : null;
  const countdown = remaining === null ? "—" : remaining === 0 ? "Due" : `${Math.floor(remaining / 86400000)}d ${Math.floor((remaining % 86400000) / 3600000)}h ${Math.floor((remaining % 3600000) / 60000)}m`;
  return <tr className="border-b border-border align-top transition-colors hover:bg-secondary/30"><td className="whitespace-nowrap px-3 py-4 text-[10px] text-muted-foreground">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(transaction.created_at))}</td><td className="px-3 py-4 text-xs font-medium">{transaction.agency_name}</td><td className="px-3 py-4 font-mono text-[10px] text-muted-foreground">{transaction.authorized_domain}</td><td className="px-3 py-4"><div className="flex items-center gap-2"><Switch checked={transaction.intake_enabled} aria-label={`${transaction.agency_name} email intake`} disabled={saving || (!canConnectIntake && !transaction.intake_enabled)} onCheckedChange={(enabled) => onIntakeChange(transaction, enabled)} /><div><div className="text-[10px] font-medium">{transaction.intake_enabled ? "Connected (ON)" : "Not connected (OFF)"}</div><div className="mt-0.5 text-[9px] text-muted-foreground">{transaction.intake_enabled && transaction.intake_started_at ? `New mail since ${new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(transaction.intake_started_at))}` : canConnectIntake ? "Paused" : "First payment required"}</div></div></div></td><td className="px-3 py-4"><div className="flex flex-col items-start gap-1.5"><button type="button" disabled={saving} onClick={() => onMilestone(transaction, 1, paid1 ? "PENDING" : "PAID")} className={`inline-flex items-center gap-1.5 text-[10px] font-semibold ${paid1 ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>{paid1 && <Check className="size-3.5" />}{transaction.milestone_1_status}</button>{paid1 && <span className="flex items-center gap-1 text-[9px] text-muted-foreground"><Clock3 className="size-3" />{countdown} to milestone 2</span>}</div></td><td className="px-3 py-4"><button type="button" disabled={saving || !paid1} title={!paid1 ? "Mark milestone 1 paid first" : "Change milestone 2 status"} onClick={() => onMilestone(transaction, 2, paid2 ? "PENDING" : "PAID")} className={`inline-flex items-center gap-1.5 text-[10px] font-semibold ${paid2 ? "text-primary" : paid1 ? "text-muted-foreground hover:text-foreground" : "text-muted-foreground/60"}`}>{paid2 && <Check className="size-3.5" />}{transaction.milestone_2_status}</button></td><td className="whitespace-nowrap px-3 py-4 text-right font-mono text-xs tabular-nums">{transaction.net_lifetime_value}</td></tr>;
}

function LedgerDialog({ open, onOpenChange, onSubmit, saving }: { open: boolean; onOpenChange: (open: boolean) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg"><DialogHeader className="text-left"><div className="mb-2 grid size-10 place-items-center rounded-lg bg-secondary text-primary"><Plus className="size-5" /></div><DialogTitle className="font-display">Add an agency record</DialogTitle><DialogDescription>Record an agency’s authorized domain and current milestone status.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={onSubmit}><div className="space-y-2"><Label htmlFor="agency-name">Agency corporate name</Label><Input id="agency-name" name="agency-name" required minLength={2} maxLength={120} /></div><div className="space-y-2"><Label htmlFor="domain">Authorized domain</Label><Input id="domain" name="domain" placeholder="agency.example" required maxLength={255} /></div><div className="grid gap-4 sm:grid-cols-2"><MilestoneSelect name="milestone-1" label={`Milestone 1 · ${ONBOARDING_MILESTONE_1}`} /><MilestoneSelect name="milestone-2" label={`Milestone 2 · ${ONBOARDING_MILESTONE_2}`} /></div><Separator /><div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Add to ledger"}</Button></div></form></DialogContent></Dialog>;
}

function MilestoneSelect({ name, label }: { name: string; label: string }) {
  const [value, setValue] = useState("PENDING");
  return <div className="space-y-2"><Label htmlFor={name}>{label}</Label><Select name={name} value={value} onValueChange={setValue}><SelectTrigger id={name}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="PENDING">Pending</SelectItem><SelectItem value="PAID">Paid</SelectItem></SelectContent></Select> <input type="hidden" name={name} value={value} /></div>;
}

function TeamMemberForm({ transactions, saving, onSubmit }: { transactions: LedgerTransaction[]; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const selectClass = "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";
  return (
    <section className="mt-7">
      <div className="border-b border-border pb-3">
        <h2 className="font-display text-base font-semibold">Add a team member to an agency</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          First invite the person in Supabase (Authentication → Users → Invite user). Then link them to their agency here. They will only ever see that agency's mail.
        </p>
      </div>
      <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end" onSubmit={onSubmit}>
        <div className="space-y-2">
          <Label htmlFor="member-agency">Agency</Label>
          <select id="member-agency" name="member-agency" className={selectClass} required defaultValue="">
            <option value="" disabled>Choose an agency</option>
            {transactions.map((transaction) => (
              <option key={transaction.id} value={transaction.agency_id}>{transaction.agency_name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="member-email">Their email</Label>
          <Input id="member-email" name="member-email" type="email" required maxLength={255} placeholder="counselor@agency.example" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="member-role">Role</Label>
          <select id="member-role" name="member-role" className={selectClass} defaultValue="counselor">
            <option value="counselor">Counselor</option>
            <option value="agency_admin">Agency admin</option>
          </select>
        </div>
        <Button type="submit" disabled={saving || !transactions.length}>{saving ? "Saving…" : "Add member"}</Button>
      </form>
    </section>
  );
}
