import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowDownLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileCheck2,
  FileClock,
  FolderPlus,
  Inbox,
  LogOut,
  Plus,
  Search,
  Send,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkle,
  WandSparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MeridianAuth } from "@/components/meridian-auth";
import { UnmatchedBox } from "@/components/unmatched-box";
import { IntakeCard } from "@/components/intake-card";
import { gmailLink } from "@/lib/gmail/message";
import { SubItemChips, SubItemList } from "@/components/sub-item-list";
import { groupSubItems, SubItemsByMail, useSubItems, type SubItemView } from "@/lib/sub-items-context";
import { StudentLabels, studentLabelMap, useStudentLabel, type StudentSummary } from "@/lib/student-labels";
import { AEGIS_BRAND, APPROVAL_CONFIRMATION } from "@/lib/meridian-constants";
import { mailDestinations, mailDestinationSubtitles } from "@/lib/mailroom-classification";
import { rawInboxSamples } from "@/lib/meridian-raw-inbox";
import { approveMailroomItem, classifyIncomingMail, createCustomFolder, getWorkspaceData, sendSupportMessage } from "@/lib/meridian.functions";
import type { Tables } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";

type MailItem = Pick<Tables<"mailroom_items">, "id" | "counselor_email" | "subject" | "folder_key" | "fault_detail" | "status" | "created_at" | "approved_by" | "approved_at" | "student_id" | "match_status" | "match_reason" | "match_suggestion_ids" | "gmail_thread_id" | "received_at">;
type Folder = Tables<"custom_folders">;
type SupportMessage = Tables<"support_messages">;

type WorkspaceView = "mailroom" | "analytics";
const navigation: { id: WorkspaceView; label: string; icon: typeof Inbox }[] = [
  { id: "mailroom", label: "Mailroom", icon: Inbox },
  { id: "analytics", label: "Executive risk analytics", icon: BarChart3 },
];

function initials(email: string) {
  const prefix = email.split("@")[0] ?? "M";
  return prefix.slice(0, 2).toUpperCase();
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function getFolderLabels() {
  return [
    { key: "verified", label: mailDestinations.verified, icon: FileCheck2, tone: "text-primary", subtitle: mailDestinationSubtitles.verified },
    { key: "flagged", label: mailDestinations.flagged, icon: ShieldAlert, tone: "text-destructive", subtitle: mailDestinationSubtitles.flagged },
    { key: "general", label: mailDestinations.general, icon: Inbox, tone: "text-secondary-foreground", subtitle: mailDestinationSubtitles.general },
    { key: "review", label: mailDestinations.review, icon: FileClock, tone: "text-warning", subtitle: mailDestinationSubtitles.review },
  ];
}

export function MeridianWorkspace() {
  const loadWorkspace = useServerFn(getWorkspaceData);
  const createFolder = useServerFn(createCustomFolder);
  const submitMessage = useServerFn(sendSupportMessage);
  const approveItem = useServerFn(approveMailroomItem);
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [view, setView] = useState<WorkspaceView>("mailroom");
  const [sortedView, setSortedView] = useState(true);
  const [items, setItems] = useState<MailItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [selectedItem, setSelectedItem] = useState<MailItem | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [messageDraft, setMessageDraft] = useState("");
  const [confirmDecision, setConfirmDecision] = useState(false);
  const [linkedToAgency, setLinkedToAgency] = useState(true);
  const [mailboxEmail, setMailboxEmail] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [subItems, setSubItems] = useState<SubItemView[]>([]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await loadWorkspace();
      setItems(data.items);
      setFolders(data.folders);
      setMessages(data.messages);
      setLinkedToAgency(data.linkedToAgency);
      setMailboxEmail(data.mailboxEmail);
      setStudents(data.students);
      setSubItems(data.subItems);
    } catch {
      toast.error("The workspace could not be refreshed.");
    } finally {
      setLoading(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT") {
        setUserId("");
        setUserEmail("");
        setItems([]);
        setFolders([]);
        setMessages([]);
      }
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        if (active && session?.user) {
          setUserId(session.user.id);
          setUserEmail(session.user.email ?? "Team member");
        }
      }
    });
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      if (data.user) {
        setUserId(data.user.id);
        setUserEmail(data.user.email ?? "Team member");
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
      .channel(`meridian-office-${userId}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "mailroom_items" }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "custom_folders" }, () => void refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "support_messages" }, () => void refresh())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, refresh]);

  const folderLabels = useMemo(() => getFolderLabels(), []);
  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) => [item.counselor_email, item.subject, item.fault_detail].some((value) => (value ?? "").toLowerCase().includes(normalized)));
  }, [items, query]);

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) toast.error("Unable to sign out. Please try again.");
  }

  async function handleCreateFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("folder-name") ?? "").trim();
    const rule = String(form.get("folder-rule") ?? "").trim();
    if (name.length < 2 || name.length > 48 || rule.length < 8 || rule.length > 300) {
      toast.error("Add a folder name and a clear rule before saving.");
      return;
    }
    setSaving(true);
    try {
      const folder = await createFolder({ data: { name, rule } });
      setFolders((current) => [...current, folder]);
      setFolderOpen(false);
      toast.success("Your new folder is ready.");
    } catch {
      toast.error("The folder could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = messageDraft.trim();
    if (body.length < 1 || body.length > 2000) return;
    setSaving(true);
    try {
      const message = await submitMessage({ data: { body } });
      setMessages((current) => [...current, message]);
      setMessageDraft("");
      toast.success("Your note has reached the support team.");
    } catch {
      toast.error("Your note could not be sent.");
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove() {
    if (!selectedItem || !confirmDecision) return;
    setSaving(true);
    try {
      await approveItem({ data: { itemId: selectedItem.id, confirmation: APPROVAL_CONFIRMATION } });
      setItems((current) => current.map((item) => item.id === selectedItem.id ? { ...item, status: "approved" } : item));
      setSelectedItem(null);
      setConfirmDecision(false);
      toast.success("Decision recorded in the audit trail.");
    } catch {
      toast.error("The decision could not be recorded.");
    } finally {
      setSaving(false);
    }
  }

  if (!authChecked) return <WorkspaceLoading />;
  if (!userId) return <MeridianAuth onAuthenticated={() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setUserId(data.user.id);
        setUserEmail(data.user.email ?? "Team member");
      }
    });
  }} />;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="flex min-h-screen">
        <aside className="hidden w-[244px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
          <div className="flex h-[72px] items-center gap-3 border-b border-sidebar-border px-5">
            <div className="grid size-9 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary"><span className="font-display font-bold">A</span></div>
            <div><div className="font-display text-sm font-semibold">{AEGIS_BRAND}</div><div className="mt-0.5 text-[11px] text-muted-foreground">Advisory workspace</div></div>
          </div>
          <div className="px-3 pt-6">
            <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Workspace</div>
            <nav className="space-y-1" aria-label="Main navigation">
              {navigation.map(({ id, label, icon: Icon }) => (
                <Button key={id} variant="ghost" className={`h-10 w-full justify-start gap-3 px-3 ${view === id ? "bg-sidebar-accent text-foreground" : "text-muted-foreground"}`} onClick={() => setView(id)}>
                  <Icon className={`size-4 ${view === id ? "text-primary" : ""}`} />{label}
                  {id === "mailroom" && <span className="ml-auto text-xs tabular-nums text-muted-foreground">{items.length}</span>}
                </Button>
              ))}
            </nav>
          </div>
          <div className="mt-7 px-6">
            <div className="mb-3 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><span>Your folders</span><span>{folders.length}</span></div>
            <div className="space-y-3">
              {folderLabels.map((folder) => <div key={folder.key} className="flex items-center gap-2.5 text-xs text-muted-foreground"><span className={`size-1.5 rounded-full ${folder.key === "verified" ? "bg-primary" : folder.key === "flagged" ? "bg-destructive" : folder.key === "review" ? "bg-warning" : "bg-muted-foreground"}`} />{folder.label}<span className="ml-auto tabular-nums">{items.filter((item) => item.folder_key === folder.key).length}</span></div>)}
              {folders.map((folder) => <div key={folder.id} className="flex items-center gap-2.5 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-info" />{folder.name}<span className="ml-auto tabular-nums">{items.filter((item) => item.folder_key === folder.id).length}</span></div>)}
            </div>
          </div>
          <div className="mt-auto border-t border-sidebar-border p-3">
            <div className="flex items-center gap-3 rounded-lg px-2 py-2">
              <div className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-secondary text-[11px] font-semibold text-secondary-foreground">{initials(userEmail)}</div>
              <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{userEmail.split("@")[0]}</div><div className="truncate text-[10px] text-muted-foreground">Team workspace</div></div>
              <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut className="size-4" /></Button>
            </div>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-9 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary md:hidden"><span className="font-display font-bold">A</span></div>
              <div className="min-w-0"><div className="flex items-center gap-2 text-xs text-muted-foreground"><span>Workspace</span><ChevronRight className="size-3" /><span className="truncate text-foreground">{navigation.find((item) => item.id === view)?.label}</span></div><h1 className="mt-1 font-display text-lg font-semibold">{view === "mailroom" ? "Smart mailroom" : "Executive risk analytics"}</h1></div>
            </div>
            {view === "mailroom" && <div className="flex w-full items-center justify-between gap-2 border-t border-border pt-2 sm:w-auto sm:justify-start sm:border-0 sm:pt-0">
              <Label htmlFor="mailroom-view-toggle" className={`max-w-[118px] text-[10px] leading-4 sm:max-w-none sm:text-xs ${sortedView ? "text-muted-foreground" : "font-semibold text-foreground"}`}>Before AEGIS OS (Raw Inbox)</Label>
              <Switch id="mailroom-view-toggle" aria-label="Before AEGIS OS (Raw Inbox) | After AEGIS OS (Sorted)" checked={sortedView} onCheckedChange={setSortedView} />
              <Label htmlFor="mailroom-view-toggle" className={`max-w-[116px] text-[10px] leading-4 sm:max-w-none sm:text-xs ${sortedView ? "font-semibold text-foreground" : "text-muted-foreground"}`}>After AEGIS OS (Sorted)</Label>
            </div>}
            <div className="flex items-center gap-2">
              <div className="relative hidden sm:block"><Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search mailroom" placeholder="Search records" value={query} onChange={(event) => setQuery(event.target.value)} className="h-9 w-48 pl-9 text-xs" /></div>
              {view === "mailroom" && <Button variant="outline" size="sm" className="h-9 gap-2 border-primary/30 text-foreground hover:border-primary/70" onClick={() => setFolderOpen(true)}><Plus className="size-4 text-primary" /><span className="hidden sm:inline">Add Custom AI Folder</span><span className="sm:hidden">New folder</span></Button>}
              <Button variant="ghost" size="icon" className="size-9 text-muted-foreground md:hidden" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut className="size-4" /></Button>
            </div>
          </header>

          <div className="flex items-center gap-2 overflow-x-auto border-b border-border px-4 py-2 md:hidden">
            {navigation.map(({ id, label, icon: Icon }) => <Button key={id} variant={view === id ? "secondary" : "ghost"} size="sm" className="shrink-0 gap-2 text-xs" onClick={() => setView(id)}><Icon className="size-3.5" />{label}</Button>)}
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col xl:flex-row">
            <div className="flex min-w-0 flex-1 flex-col">
              {!linkedToAgency && !loading && <div role="status" className="mb-4 border border-warning/40 bg-warning/5 p-4 text-sm"><p className="font-medium">Your account is not linked to an agency yet.</p><p className="mt-1 text-xs leading-5 text-muted-foreground">You will see your agency's mail once the founder adds you to it. Nothing from other agencies is ever shown here.</p></div>}
              {view === "mailroom" && <SubItemsByMail.Provider value={groupSubItems(subItems)}><StudentLabels.Provider value={studentLabelMap(students)}><MailroomView items={filteredItems} folders={folders} loading={loading} sortedView={sortedView} onSelect={setSelectedItem} students={students} onChanged={() => void refresh()} /></StudentLabels.Provider></SubItemsByMail.Provider>}
              {view === "analytics" && <AnalyticsView items={items} folders={folders} />}
              <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-7">
                <div className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-primary" />{AEGIS_BRAND} is ready</div>
                <div className="flex items-center gap-4"><span>Documents are not retained</span><span className="hidden sm:inline">© 2026 {AEGIS_BRAND}</span></div>
              </footer>
            </div>
            <ConciergeSidePanel className="hidden xl:flex" messages={messages} userId={userId} draft={messageDraft} onDraftChange={setMessageDraft} onSubmit={handleSendMessage} saving={saving} />
            <ConciergeSidePanel className="xl:hidden" messages={messages} userId={userId} draft={messageDraft} onDraftChange={setMessageDraft} onSubmit={handleSendMessage} saving={saving} compact />
          </div>
        </main>
      </div>

      <FolderDialog open={folderOpen} onOpenChange={setFolderOpen} saving={saving} onSubmit={handleCreateFolder} />
      <ReviewDialog item={selectedItem} mailboxEmail={mailboxEmail} subItems={selectedItem ? groupSubItems(subItems).get(selectedItem.id) ?? [] : []} onSubItemsChanged={() => void refresh()} open={Boolean(selectedItem)} onOpenChange={(open) => { if (!open) { setSelectedItem(null); setConfirmDecision(false); } }} confirm={confirmDecision} onConfirmChange={setConfirmDecision} onApprove={handleApprove} saving={saving} />
    </div>
  );
}

function WorkspaceLoading() {
  return <div className="min-h-screen bg-background p-6"><div className="mx-auto max-w-[1450px] animate-pulse space-y-5"><div className="h-14 rounded-md bg-card" /><div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-[360px] rounded-md bg-card" />)}</div></div></div>;
}

function MailroomView({ items, folders, loading, sortedView, onSelect, students, onChanged }: { items: MailItem[]; folders: Folder[]; loading: boolean; sortedView: boolean; onSelect: (item: MailItem) => void; students: StudentSummary[]; onChanged: () => void }) {
  const classifyMail = useServerFn(classifyIncomingMail);
  const [pastedMail, setPastedMail] = useState("");
  const [classifying, setClassifying] = useState(false);
  const [classification, setClassification] = useState<Awaited<ReturnType<typeof classifyMail>> | null>(null);
  const todayCount = items.filter((item) => new Date(item.created_at).toDateString() === new Date().toDateString()).length;
  const reviewCount = items.filter((item) => item.folder_key === "flagged" || item.folder_key === "review").length;
  const stats = [{ label: "Inbound today", value: String(todayCount).padStart(2, "0"), icon: ArrowDownLeft }, { label: "Auto-sorted", value: items.length ? `${Math.round((items.filter((item) => item.folder_key === "verified" || item.folder_key === "general").length / items.length) * 100)}%` : "—", icon: Activity }, { label: "Review queue", value: String(reviewCount).padStart(2, "0"), icon: ShieldAlert }];
  async function handleClassifyMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mailText = pastedMail.trim();
    if (mailText.length < 5 || mailText.length > 10_000 || classifying) return;
    setClassifying(true);
    setClassification(null);
    try {
      const result = await classifyMail({ data: { mailText } });
      setClassification(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The message could not be classified. Your pasted text has not been saved.");
    } finally {
      setClassifying(false);
    }
  }
  return (
    <div className="scrollbar-subtle flex-1 overflow-auto px-4 py-5 sm:px-7 sm:py-6">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="size-1.5 rounded-full bg-primary" />Your team's correspondence, organized</div><h2 className="mt-2 font-display text-2xl font-semibold">Good morning</h2><p className="mt-1 text-sm text-muted-foreground">A clear view of every conversation in progress.</p></div><Button variant="outline" size="sm" className="gap-2" onClick={() => window.location.reload()}><Activity className="size-3.5" />Refresh</Button></div>
        <section className="mb-6 grid gap-4 border-y border-border py-5 md:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)] md:items-center">
          <div><div className="flex items-center gap-2 text-xs font-semibold"><WandSparkles className="size-4 text-primary" />Mail routing recommendation</div><p className="mt-1 text-xs leading-5 text-muted-foreground">Paste an incoming message for a private classification and suggested destination.</p></div>
          <form onSubmit={(event) => void handleClassifyMail(event)} className="space-y-2">
            <Label htmlFor="incoming-mail-text" className="sr-only">Paste incoming mail</Label>
            <Textarea id="incoming-mail-text" value={pastedMail} onChange={(event) => setPastedMail(event.target.value)} placeholder="Paste the email text here…" className="min-h-24 resize-y bg-background text-xs" maxLength={10_000} required />
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] text-muted-foreground">Used for this recommendation only; not saved.</span><Button type="submit" size="sm" className="gap-2" disabled={classifying || pastedMail.trim().length < 5}><WandSparkles className="size-3.5" />{classifying ? "Reviewing…" : "Recommend destination"}</Button></div>
          </form>
          {classification && <div role="status" className="border border-primary/30 bg-primary/5 p-3 md:col-span-2"><div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-semibold">Suggested destination: {classification.destinationLabel}</div><Badge variant="outline" className="text-[10px]">{classification.confidence}% confidence</Badge></div><p className="mt-2 text-xs font-medium">{classification.summary}</p><p className="mt-1 text-[11px] leading-5 text-muted-foreground">{classification.rationale}</p><div className="mt-2 text-[10px] text-muted-foreground">{classification.urgency === "urgent" ? "Urgent" : classification.urgency === "time-sensitive" ? "Time-sensitive" : "Routine"} · Recommendation only — review before acting.</div></div>}
        </section>
        <div className="mb-5 grid grid-cols-1 divide-y divide-border border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {stats.map(({ label, value, icon: Icon }) => <div key={label} className="flex items-center gap-4 py-4 sm:px-5 sm:first:pl-0"><div className="grid size-9 place-items-center rounded-lg bg-secondary text-primary"><Icon className="size-4" /></div><div><div className="font-display text-xl font-semibold tabular-nums">{loading ? "…" : value}</div><div className="mt-0.5 text-xs text-muted-foreground">{label}</div></div></div>)}
        </div>
        <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="font-display text-base font-semibold">{sortedView ? "Your inbox" : "Raw inbox"}</h3><p className="mt-1 text-xs text-muted-foreground">{sortedView ? `${items.length} anonymized records` : "18 unread messages · unprocessed"} · updated {new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date())}</p></div><div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex"><SlidersHorizontal className="size-3.5" />{sortedView ? "Sorted by arrival" : "Newest first · not sorted"}</div></div>
        {sortedView && <IntakeCard />}
        {sortedView && <UnmatchedBox items={items.filter((item) => item.match_status === "unsure")} students={students} onChanged={onChanged} />}
        <div key={sortedView ? "sorted" : "raw"} className="mailroom-view-enter">
          {sortedView ? <div className="grid grid-cols-4 gap-4 overflow-x-auto pb-3">
            {getFolderLabels().map((folder) => <MailLane key={folder.key} folder={folder} items={items.filter((item) => item.folder_key === folder.key)} loading={loading} onSelect={onSelect} />)}
            {folders.map((folder) => <CustomLane key={folder.id} folder={folder} items={items.filter((item) => item.folder_key === folder.id)} onSelect={onSelect} />)}
          </div> : <RawInboxList />}
        </div>
        {sortedView && items.length === 0 && !loading && <div className="mt-3 border-t border-border py-12 text-center"><Inbox className="mx-auto size-7 text-muted-foreground" /><p className="mt-3 text-sm font-medium">Your mailroom is clear</p><p className="mt-1 text-xs text-muted-foreground">New correspondence will appear here when it arrives.</p></div>}
        <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground"><Shield className="size-3 text-primary" />No customer documents are stored in this workspace.</div>
      </div>
    </div>
  );
}

function RawInboxList() {
  const received = ["2 min ago", "8 min ago", "14 min ago", "21 min ago", "35 min ago", "48 min ago", "1 hr ago", "1 hr ago", "2 hr ago", "2 hr ago", "3 hr ago", "3 hr ago", "4 hr ago", "5 hr ago", "5 hr ago", "6 hr ago", "7 hr ago", "8 hr ago"];
  return <section aria-label="18 unread sample student emails" className="overflow-hidden border border-border bg-card/30">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5"><div className="flex items-center gap-2 text-xs font-semibold"><Inbox className="size-3.5 text-warning" />Unsorted messages <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">18 unread</Badge></div><span className="text-[10px] text-muted-foreground">Illustrative sample inbox</span></div>
    <ul className="divide-y divide-border">
      {rawInboxSamples.map((mail, index) => <li key={mail.subject + mail.sender} className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-3 sm:grid-cols-[minmax(130px,0.24fr)_minmax(0,0.76fr)_auto] sm:items-center sm:gap-4 sm:px-4 ${index % 4 === 0 ? "bg-secondary/35" : ""}`}>
        <div className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1"><span className="size-2 shrink-0 rounded-full bg-primary" /><span className="truncate text-[11px] font-semibold">{mail.sender}</span></div>
        <div className="col-span-2 min-w-0 pl-4 sm:col-span-1 sm:pl-0"><div className="truncate text-xs font-semibold">{mail.subject}</div><p className="mt-1 line-clamp-1 text-[10px] text-muted-foreground">{mail.snippet}</p></div>
        <span className="row-start-1 text-right font-mono text-[9px] text-muted-foreground sm:row-auto">{received[index]}</span>
      </li>)}
    </ul>
  </section>;
}

function MailLane({ folder, items, loading, onSelect }: { folder: ReturnType<typeof getFolderLabels>[number]; items: MailItem[]; loading: boolean; onSelect: (item: MailItem) => void }) {
  const Icon = folder.icon;
  return <section className="flex max-h-[560px] min-w-[290px] flex-col border border-border bg-card/50">
    <div className="border-b border-border px-3.5 py-3"><div className="flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><Icon className={`size-4 shrink-0 ${folder.tone}`} /><h4 className="truncate text-xs font-semibold">{folder.label}</h4></div><Badge variant="outline" className="h-5 min-w-6 justify-center px-1.5 text-[10px] tabular-nums">{items.length}</Badge></div><p className="mt-1.5 pl-6 text-[10px] text-muted-foreground">{folder.subtitle}</p></div>
    <div className="scrollbar-subtle flex-1 space-y-2 overflow-auto p-2.5">
      {loading && <><div className="h-28 animate-pulse rounded-md bg-secondary" /><div className="h-28 animate-pulse rounded-md bg-secondary" /></>}
      {!loading && items.map((item) => <MailCard key={item.id} item={item} onSelect={onSelect} />)}
      {!loading && !items.length && <div className="grid min-h-24 place-items-center text-center text-[11px] text-muted-foreground">Nothing waiting here</div>}
    </div>
  </section>;
}

function MailCard({ item, onSelect }: { item: MailItem; onSelect: (item: MailItem) => void }) {
  const subItems = useSubItems(item.id);
  const reviewable = item.folder_key === "flagged" || item.folder_key === "review" || subItems.some((subItem) => subItem.status !== "approved");
  const studentLabel = useStudentLabel(item.student_id);
  return <button type="button" onClick={() => reviewable && onSelect(item)} disabled={!reviewable} className={`group w-full border border-border bg-background p-3 text-left transition-colors ${reviewable ? "cursor-pointer hover:border-primary/50 hover:bg-secondary/50" : "cursor-default"}`}>
    <div className="mb-2 flex items-center justify-between gap-2"><span className="truncate text-[10px] text-muted-foreground">{studentLabel ?? item.counselor_email}</span><span className="flex shrink-0 items-center gap-1 text-[9px] text-muted-foreground"><span className={`size-1.5 rounded-full ${item.folder_key === "flagged" ? "bg-destructive" : item.folder_key === "review" ? "bg-warning" : item.status === "approved" ? "bg-primary" : "bg-secondary-foreground"}`} />{item.status === "approved" ? "approved" : item.folder_key === "flagged" ? "attention" : item.folder_key === "review" ? "review" : "sorted"}</span></div>
    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="truncate">{shortDate(item.created_at)}</span></div>
    <p className="mt-2 line-clamp-2 min-h-8 text-[11px] leading-4 text-muted-foreground">{item.subject}</p>
    <SubItemChips subItems={subItems} />
    {reviewable && <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-[10px] text-primary"><span>{item.status === "approved" ? "View audit detail" : "Review item"}</span><ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" /></div>}
  </button>;
}

function CustomLane({ folder, items, onSelect }: { folder: Folder; items: MailItem[]; onSelect: (item: MailItem) => void }) {
  return <section className="flex max-h-[560px] min-w-[290px] flex-col border border-dashed border-border bg-card/30"><div className="border-b border-border px-3.5 py-3"><div className="flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><Sparkle className="size-4 shrink-0 text-info" /><h4 className="truncate text-xs font-semibold">{folder.name}</h4></div><Badge variant="outline" className="h-5 px-1.5 text-[10px]">{items.length}</Badge></div><p className="mt-1.5 truncate pl-6 text-[10px] text-muted-foreground">Custom sorting rule</p></div><div className="scrollbar-subtle flex-1 space-y-2 overflow-auto p-2.5">{items.map((item) => <MailCard key={item.id} item={item} onSelect={onSelect} />)}{!items.length && <div className="px-1 py-3"><p className="line-clamp-3 text-[11px] leading-5 text-muted-foreground">{folder.rule}</p><div className="mt-3 flex items-center gap-1.5 text-[10px] text-muted-foreground"><Clock3 className="size-3" />Shared with your team</div></div>}</div></section>;
}

function ConciergeSidePanel({ messages, userId, draft, onDraftChange, onSubmit, saving, className, compact = false }: { messages: SupportMessage[]; userId: string; draft: string; onDraftChange: (value: string) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean; className: string; compact?: boolean }) {
  const recent = messages.slice(-8);
  return <aside aria-label="Concierge Support & Custom Requests" className={`${className} min-h-[370px] shrink-0 flex-col border-t border-border bg-sidebar xl:w-[320px] xl:border-l xl:border-t-0`}>
    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-4"><div><h2 className="font-display text-sm font-semibold">Concierge Support &amp; Custom Requests</h2><p className="mt-1 text-[10px] text-muted-foreground">A direct line to the founder</p></div><Badge variant="outline" className="shrink-0 gap-1.5 text-[9px]"><span className="size-1.5 rounded-full bg-primary" />Direct</Badge></div>
    <div className={`scrollbar-subtle flex-1 space-y-3 overflow-auto px-3 py-3 ${compact ? "max-h-64" : ""}`}>
      <div className="flex gap-2"><div className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">A</div><div className="min-w-0"><div className="mb-1 text-[9px] text-muted-foreground">{AEGIS_BRAND} Concierge</div><div className="border border-border bg-card px-3 py-2.5 text-[10px] leading-4 text-muted-foreground">Share a question, custom request, or folder idea. Your note is sent directly to the founder’s shared ledger.</div></div></div>
      {recent.map((message) => <div key={message.id} className={`flex gap-2 ${message.user_id === userId ? "flex-row-reverse" : ""}`}><div className={`grid size-7 shrink-0 place-items-center rounded-full text-[9px] font-semibold ${message.user_id === userId ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>{message.user_id === userId ? "You" : "A"}</div><div className={`min-w-0 max-w-[88%] ${message.user_id === userId ? "text-right" : ""}`}><div className="mb-1 text-[9px] text-muted-foreground">{message.user_id === userId ? "You" : "Founder team"} · {shortDate(message.created_at)}</div><div className={`whitespace-pre-wrap border px-3 py-2.5 text-left text-[10px] leading-4 ${message.user_id === userId ? "border-primary/30 bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground"}`}>{message.body}</div></div></div>)}
    </div>
    <form onSubmit={onSubmit} className="border-t border-border p-3"><Label htmlFor={compact ? "concierge-mobile-message" : "concierge-message"} className="sr-only">Concierge support request</Label><Textarea id={compact ? "concierge-mobile-message" : "concierge-message"} value={draft} onChange={(event) => onDraftChange(event.target.value)} placeholder="Write a request to the founder…" className="min-h-20 resize-y border-border bg-background text-xs" maxLength={2000} required /><Button type="submit" variant="outline" disabled={saving || !draft.trim()} className="mt-2 h-9 w-full justify-center gap-2 border-primary/40 text-xs hover:border-primary"><Send className="size-3.5 text-primary" />{saving ? "Sending…" : "Broadcast Request to Founder"}</Button><div className="mt-2 text-center text-[9px] text-muted-foreground">Shared privately with the founder</div></form>
  </aside>;
}

function FolderDialog({ open, onOpenChange, saving, onSubmit }: { open: boolean; onOpenChange: (open: boolean) => void; saving: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] overflow-auto sm:max-w-lg"><DialogHeader className="text-left"><div className="mb-2 grid size-10 place-items-center rounded-lg bg-secondary text-primary"><FolderPlus className="size-5" /></div><DialogTitle className="font-display">Add a custom folder</DialogTitle><DialogDescription>Give your team a shared place for a particular kind of correspondence.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={onSubmit}><div className="space-y-2"><Label htmlFor="folder-name">Folder name</Label><Input id="folder-name" name="folder-name" placeholder="e.g. Scholarship follow-up" minLength={2} maxLength={48} required /></div><div className="space-y-2"><Label htmlFor="folder-rule">Sorting rule</Label><Textarea id="folder-rule" name="folder-rule" placeholder="Describe what belongs in this folder…" className="min-h-28" minLength={8} maxLength={300} required /><p className="text-[11px] text-muted-foreground">A clear rule helps your team sort consistently.</p></div><div className="flex justify-end gap-2 pt-2"><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={saving}><Plus className="size-4" />{saving ? "Saving…" : "Create folder"}</Button></div></form></DialogContent></Dialog>;
}

function ReviewDialog({ item, mailboxEmail, subItems, onSubItemsChanged, open, onOpenChange, confirm, onConfirmChange, onApprove, saving }: { item: MailItem | null; mailboxEmail: string | null; subItems: SubItemView[]; onSubItemsChanged: () => void; open: boolean; onOpenChange: (open: boolean) => void; confirm: boolean; onConfirmChange: (value: boolean) => void; onApprove: () => void; saving: boolean }) {
  if (!item) return null;
  const approved = item.status === "approved";
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[94vh] overflow-auto p-0 sm:max-w-5xl">
    <div className="grid md:grid-cols-[1fr_0.88fr]">
      <div className="border-b border-border p-5 md:border-b-0 md:border-r md:p-7">
        <DialogHeader className="text-left"><div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-muted-foreground"><span className="size-1.5 rounded-full bg-warning" />Review case</div><DialogTitle className="mt-2 line-clamp-2 font-display text-xl">{item.subject}</DialogTitle><DialogDescription>Only permitted mail details are retained · no original file stored</DialogDescription></DialogHeader>
        <div className="mt-6 min-h-[290px] border border-border bg-secondary/50 p-4 sm:p-6"><div className="mx-auto max-w-[360px] border border-border bg-card p-5 shadow-sm sm:p-7"><div className="flex items-center justify-between border-b border-border pb-3"><div><div className="font-display text-[11px] font-semibold">APPLICATION RECORD</div><div className="mt-1 font-mono text-[8px] text-muted-foreground">REFERENCE · METADATA ONLY</div></div><div className="grid size-8 place-items-center rounded-md bg-secondary text-muted-foreground"><FileCheck2 className="size-4" /></div></div><div className="mt-5 space-y-4">{["APPLICANT DETAILS", "INSTITUTION", "FINANCIAL INFORMATION", "SUBMISSION RECORD"].map((line, index) => <div key={line}><div className="mb-2 text-[8px] font-semibold tracking-[0.1em] text-muted-foreground">{line}</div><div className="flex gap-2">{[0, 1].map((col) => <span key={col} className={`h-2 rounded-sm bg-muted ${col === 0 ? "w-2/5" : "w-3/5"}`} />)}</div>{index === 2 && <div className="mt-2 border-l-2 border-destructive/70 bg-destructive/10 px-2 py-1.5 font-mono text-[9px] text-destructive">FIELD REDACTED · REVIEW REQUIRED</div>}</div>)}</div><div className="mt-6 flex items-center justify-between border-t border-border pt-3 text-[8px] text-muted-foreground"><span>ANONYMIZED PREVIEW</span><span>ORIGINAL NOT STORED</span></div></div></div>
      </div>
      <div className="flex flex-col p-5 md:p-7"><div className="flex items-center justify-between"><div><div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Compliance review</div><h3 className="mt-1 font-display text-base font-semibold">Review findings</h3></div><Button variant="ghost" size="icon" className="size-8 md:hidden" aria-label="Close" onClick={() => onOpenChange(false)}><X className="size-4" /></Button></div>
        <div className="mt-5 space-y-3"><SubItemList subItems={subItems} onChanged={onSubItemsChanged} />{item.fault_detail ? <div className="border border-destructive/35 bg-destructive/5 p-3.5"><div className="flex items-center gap-2 text-xs font-semibold text-destructive"><ShieldAlert className="size-4" />Flag for staff review</div><p className="mt-2 text-xs leading-5 text-muted-foreground">{item.fault_detail}</p></div> : <div className="border border-primary/25 bg-primary/5 p-3.5"><div className="flex items-center gap-2 text-xs font-semibold text-primary"><CheckCircle2 className="size-4" />No active flags</div><p className="mt-2 text-xs leading-5 text-muted-foreground">This record has no unresolved review notes.</p></div>}
          <div className="border border-border p-3.5"><div className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Correspondence</div><div className="mt-2 text-xs font-medium">{item.counselor_email}</div><div className="mt-1 text-[11px] text-muted-foreground">{shortDate(item.received_at ?? item.created_at)}</div><p className="mt-3 text-xs leading-5 text-muted-foreground">{item.subject}</p>{mailboxEmail && item.gmail_thread_id && <a href={gmailLink(mailboxEmail, item.gmail_thread_id)} target="_blank" rel="noreferrer noopener" className="mt-3 inline-block text-[11px] font-medium text-primary underline-offset-2 hover:underline">Open original in Gmail</a>}</div>
          <div className="flex items-start gap-2 border border-border bg-secondary/50 p-3 text-[10px] leading-4 text-muted-foreground"><Shield className="mt-0.5 size-3.5 shrink-0 text-primary" />Document contents are not stored. This panel shows masked review context and recorded findings only.</div>
        </div>
      </div>
    </div>
    <div className="border-t border-border bg-background p-5 sm:px-7"><label className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-muted-foreground"><Checkbox checked={confirm} onCheckedChange={(value) => onConfirmChange(value === true)} disabled={approved} className="mt-0.5" /><span>{APPROVAL_CONFIRMATION}</span></label><Button className="mt-4 h-12 w-full text-sm font-semibold" disabled={!confirm || saving || approved} onClick={onApprove}>{approved ? <><Check className="size-4" />Decision recorded</> : saving ? "Recording decision…" : <><CheckCircle2 className="size-4" />Approve Document &amp; Log Responsibility</>}</Button></div>
  </DialogContent></Dialog>;
}

function AnalyticsView({ items, folders }: { items: MailItem[]; folders: Folder[] }) {
  const today = items.filter((item) => new Date(item.created_at).toDateString() === new Date().toDateString());
  const sorted = items.filter((item) => item.folder_key === "verified" || item.folder_key === "general");
  const ratio = items.length ? Math.round(sorted.length / items.length * 100) : 0;
  const urgent = items.filter((item) => item.folder_key === "flagged").length;
  const groups = [...getFolderLabels().map((folder) => ({ label: folder.label, key: folder.key })), ...folders.map((folder) => ({ label: folder.name, key: folder.id }))];
  const values = groups.map((folder) => ({ ...folder, count: items.filter((item) => item.folder_key === folder.key).length }));
  const max = Math.max(1, ...values.map((item) => item.count));
  return <div className="flex-1 overflow-auto px-4 py-6 sm:px-7"><div className="mx-auto max-w-6xl"><div className="mb-6"><div className="text-xs text-muted-foreground">Operations overview</div><h2 className="mt-1 font-display text-2xl font-semibold">A clear view of the day</h2><p className="mt-1 text-sm text-muted-foreground">Today’s correspondence and routing activity.</p></div>
    <div className="grid gap-x-8 border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-border">{[{ label: "Total Inbound Logs Today", value: today.length, icon: ArrowDownLeft, color: "text-foreground" }, { label: "AI Auto-Sorted %", value: `${ratio}%`, icon: Activity, color: "text-primary" }, { label: "Critical Alerts Triggered", value: urgent, icon: ShieldAlert, color: urgent ? "text-destructive" : "text-foreground" }].map(({ label, value, icon: Icon, color }) => <div key={label} className="flex items-center gap-4 border-b border-border py-5 last:border-b-0 sm:border-b-0 sm:px-6"><div className="grid size-10 place-items-center rounded-lg bg-secondary"><Icon className={`size-4 ${color}`} /></div><div><div className="text-[11px] text-muted-foreground">{label}</div><div className={`mt-1 font-display text-2xl font-semibold tabular-nums ${color}`}>{value}</div></div></div>)}</div>
    <section className="mt-8 max-w-3xl"><div className="flex items-end justify-between border-b border-border pb-3"><div><h3 className="font-display text-base font-semibold">Daily allocation</h3><p className="mt-1 text-xs text-muted-foreground">Records distributed across workspace folders</p></div><Badge variant="outline" className="text-[10px]">{items.length} total</Badge></div>
      <div className="space-y-5 py-5">{values.map((entry, index) => <div key={entry.key} className="grid grid-cols-[minmax(110px,180px)_1fr_32px] items-center gap-3"><div className="truncate text-xs text-muted-foreground">{entry.label}</div><progress aria-label={`${entry.label} allocation`} className={`meridian-progress ${index === 1 ? "alert" : index === 2 ? "quiet" : ""}`} max={max} value={entry.count} /><div className="text-right font-mono text-[11px] tabular-nums">{entry.count}</div></div>)}</div>
    </section>
    <section className="mt-6 max-w-3xl border-t border-border pt-5"><h3 className="font-display text-sm font-semibold">Routing summary</h3><div className="mt-3 grid gap-3 sm:grid-cols-3">{[{ label: "Cleared", value: items.filter((item) => item.status === "approved").length, color: "text-primary" }, { label: "Flagged", value: urgent, color: "text-destructive" }, { label: "Manual review", value: items.filter((item) => item.folder_key === "review").length, color: "text-warning" }].map((item) => <div key={item.label} className="flex items-center justify-between border-b border-border py-3"><span className="text-xs text-muted-foreground">{item.label}</span><span className={`font-mono text-sm tabular-nums ${item.color}`}>{item.value}</span></div>)}</div></section>
  </div></div>;
}
