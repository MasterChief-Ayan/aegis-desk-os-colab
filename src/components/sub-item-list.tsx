// The topics of one email, each with its concern level and its own approval.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TOPIC_LABELS } from "@/lib/email-splitter";
import { APPROVAL_CONFIRMATION } from "@/lib/meridian-constants";
import { approveSubItem } from "@/lib/meridian.functions";
import type { SubItemView } from "@/lib/sub-items-context";

const CONCERN_STYLE: Record<SubItemView["concern_level"], { label: string; className: string }> = {
  none: { label: "No concern raised", className: "border-border text-muted-foreground" },
  low: { label: "Low concern", className: "border-info/40 text-info" },
  medium: { label: "Medium concern", className: "border-warning/50 text-warning" },
  high: { label: "High concern", className: "border-destructive/50 text-destructive" },
};

export function SubItemList({
  subItems,
  onChanged,
}: {
  subItems: SubItemView[];
  onChanged: () => void;
}) {
  if (!subItems.length) return null;
  return (
    <div className="border border-border p-3.5">
      <div className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
        Topics in this email · review each one
      </div>
      <ul className="mt-2 space-y-2">
        {subItems.map((subItem) => (
          <SubItemRow key={subItem.id} subItem={subItem} onChanged={onChanged} />
        ))}
      </ul>
    </div>
  );
}

function SubItemRow({ subItem, onChanged }: { subItem: SubItemView; onChanged: () => void }) {
  const approve = useServerFn(approveSubItem);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const concern = CONCERN_STYLE[subItem.concern_level];
  const approved = subItem.status === "approved";

  async function handleApprove() {
    setSaving(true);
    try {
      await approve({ data: { subItemId: subItem.id, confirmation: APPROVAL_CONFIRMATION } });
      toast.success("Topic approved and recorded.");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "This topic could not be approved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="border border-border bg-background p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">{TOPIC_LABELS[subItem.topic]}</span>
        <Badge variant="outline" className={`text-[10px] ${concern.className}`}>
          {concern.label}
        </Badge>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{subItem.summary}</p>
      {subItem.concern_reason && <p className="mt-1 text-[11px]">{subItem.concern_reason}</p>}
      {!subItem.evidence_checked && (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-warning">
          <AlertTriangle className="size-3" />
          The AI's quote was not found in the email. Read the original before deciding.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {approved ? (
          <span className="flex items-center gap-1 text-[11px] text-primary">
            <CheckCircle2 className="size-3.5" />
            Approved
          </span>
        ) : (
          <>
            <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              I reviewed this topic and accept responsibility
            </label>
            <Button
              size="sm"
              className="ml-auto h-7 text-[11px]"
              disabled={!confirmed || saving}
              onClick={() => void handleApprove()}
            >
              {saving ? "Recording…" : "Approve topic"}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** Small topic chips for mail cards. */
export function SubItemChips({ subItems }: { subItems: SubItemView[] }) {
  if (!subItems.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {subItems.map((subItem) => (
        <span
          key={subItem.id}
          className={`border px-1.5 py-0.5 text-[9px] ${CONCERN_STYLE[subItem.concern_level].className} ${subItem.status === "approved" ? "opacity-60" : ""}`}
        >
          {TOPIC_LABELS[subItem.topic].split(" (")[0]}
        </span>
      ))}
    </div>
  );
}
