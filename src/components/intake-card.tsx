// "Email intake" card: shows whether Gmail is connected, how intake is doing, and any emails
// that could not be processed. Only an agency admin can connect or disconnect the mailbox.
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  disconnectMailbox,
  getIntakeStatus,
  retryIntakeJob,
  startGmailConnect,
} from "@/lib/intake.functions";

type Status = Awaited<ReturnType<typeof getIntakeStatus>>;

const STATUS_TEXT: Record<string, string> = {
  connected: "Connected",
  needs_reconnect: "Needs reconnecting",
  disconnected: "Disconnected",
};

export function IntakeCard() {
  const load = useServerFn(getIntakeStatus);
  const connect = useServerFn(startGmailConnect);
  const retry = useServerFn(retryIntakeJob);
  const disconnect = useServerFn(disconnectMailbox);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await load());
    } catch {
      setStatus(null);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
    // Message from the Gmail connection page (/?intake=...), shown once.
    const params = new URLSearchParams(window.location.search);
    const message = params.get("intake");
    if (message) {
      toast(message);
      params.delete("intake");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${params.size ? `?${params}` : ""}`,
      );
    }
  }, [refresh]);

  async function run(action: () => Promise<unknown>, failure: string) {
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : failure);
    } finally {
      setBusy(false);
    }
  }

  async function handleConnect() {
    setBusy(true);
    try {
      const { url } = await connect();
      window.location.assign(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gmail could not be connected.");
      setBusy(false);
    }
  }

  if (!status) return null;
  const { mailbox, health, failures, canManage } = status;
  const state = mailbox?.status ?? "disconnected";

  return (
    <section aria-label="Email intake" className="mb-5 border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Mail className="size-4 text-primary" />
          <div>
            <div className="text-xs font-semibold">Email intake</div>
            <div className="text-[11px] text-muted-foreground">
              {mailbox && state !== "disconnected"
                ? `${mailbox.email_address} · ${STATUS_TEXT[state] ?? state}`
                : "No mailbox connected"}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
          <span>Waiting {health.waiting + health.working}</span>
          <span>Processed today {health.processed_last_day}</span>
          <span className={health.could_not_process ? "font-medium text-destructive" : ""}>
            Could not process {health.could_not_process}
          </span>
          {canManage &&
            (state === "connected" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(() => disconnect(), "The mailbox could not be disconnected.")
                }
              >
                Disconnect
              </Button>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => void handleConnect()}>
                {state === "needs_reconnect" ? "Reconnect Gmail" : "Connect Gmail (read-only)"}
              </Button>
            ))}
        </div>
      </div>
      {state === "needs_reconnect" && (
        <p role="status" className="mt-3 flex items-center gap-2 text-[11px] text-warning">
          <AlertTriangle className="size-3.5" />
          Gmail access stopped working. New emails are not coming in until an agency admin
          reconnects.
        </p>
      )}
      {state === "connected" && mailbox?.last_error && (
        <p role="status" className="mt-3 text-[11px] text-muted-foreground">
          {mailbox.last_error}
        </p>
      )}
      {failures.length > 0 && (
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-2 text-[11px] font-medium">Could not process</div>
          <ul className="space-y-1.5">
            {failures.map((failure) => (
              <li
                key={failure.job_id}
                className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
              >
                <span className="text-muted-foreground">
                  {failure.kind === "message" ? "One email" : "Mailbox check"} · tried{" "}
                  {failure.attempts}× · {failure.last_error ?? "Unknown problem"}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1.5"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => retry({ data: { jobId: failure.job_id } }),
                      "It could not be sent for another try.",
                    )
                  }
                >
                  <RefreshCw className="size-3" />
                  Try again
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
