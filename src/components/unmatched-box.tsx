// "Unmatched, please assign": every email the app was not sure about, until a person decides.
// Items never disappear on their own; they leave this box only when someone files them.
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { UserRoundSearch } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  assignMailToStudent,
  createStudentForMail,
  markMailNotStudent,
} from "@/lib/meridian.functions";
import type { StudentSummary } from "@/lib/student-labels";

export type UnmatchedItem = {
  id: string;
  counselor_email: string;
  subject: string;
  created_at: string;
  match_reason: string | null;
  match_suggestion_ids: string[];
};

const RELATIONSHIPS = [
  { value: "self", label: "the student" },
  { value: "parent", label: "a parent" },
  { value: "guardian", label: "a guardian" },
  { value: "other", label: "someone else" },
] as const;
type Relationship = (typeof RELATIONSHIPS)[number]["value"];

const selectClass = "h-8 rounded-md border border-input bg-transparent px-2 text-xs";

export function UnmatchedBox({
  items,
  students,
  onChanged,
}: {
  items: UnmatchedItem[];
  students: StudentSummary[];
  onChanged: () => void;
}) {
  if (!items.length) return null;
  return (
    <section
      aria-labelledby="unmatched-heading"
      className="mb-6 border border-warning/40 bg-warning/5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/30 px-4 py-3">
        <div className="flex items-center gap-2">
          <UserRoundSearch className="size-4 text-warning" />
          <h3 id="unmatched-heading" className="text-sm font-semibold">
            Unmatched, please assign
          </h3>
          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
            {items.length}
          </Badge>
        </div>
        <p className="text-[11px] text-muted-foreground">
          The app was not sure which student these belong to. It never guesses.
        </p>
      </div>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <UnmatchedRow key={item.id} item={item} students={students} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  );
}

function UnmatchedRow({
  item,
  students,
  onChanged,
}: {
  item: UnmatchedItem;
  students: StudentSummary[];
  onChanged: () => void;
}) {
  const assign = useServerFn(assignMailToStudent);
  const createAndAssign = useServerFn(createStudentForMail);
  const markNotStudent = useServerFn(markMailNotStudent);
  const [studentId, setStudentId] = useState("");
  const [newName, setNewName] = useState("");
  const [linkSender, setLinkSender] = useState(true);
  const [relationship, setRelationship] = useState<Relationship>("self");
  const [busy, setBusy] = useState(false);
  const suggestions = item.match_suggestion_ids
    .map((id) => students.find((student) => student.id === id))
    .filter((student): student is StudentSummary => Boolean(student));

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const fileUnder = (id: string, code: string) =>
    run(
      () => assign({ data: { itemId: item.id, studentId: id, linkSender, relationship } }),
      linkSender
        ? `Filed under ${code}. Future emails from this sender will file themselves.`
        : `Filed under ${code}.`,
    );

  return (
    <li className="grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          <time>
            {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(
              new Date(item.created_at),
            )}
          </time>
          <span className="truncate">{item.counselor_email}</span>
        </div>
        <p className="mt-1 truncate text-sm font-medium">{item.subject}</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {item.match_reason ?? "Unsure: needs a person to decide"}
        </p>
        {suggestions.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground">Possible:</span>
            {suggestions.map((student) => (
              <Button
                key={student.id}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                disabled={busy}
                onClick={() => void fileUnder(student.id, student.student_code)}
              >
                {student.student_code} · {student.display_name}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Choose a student"
            className={selectClass}
            value={studentId}
            onChange={(event) => setStudentId(event.target.value)}
          >
            <option value="">Choose a student…</option>
            {students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.student_code} · {student.display_name}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            className="h-8"
            disabled={busy || !studentId}
            onClick={() => {
              const student = students.find((s) => s.id === studentId);
              if (student) void fileUnder(student.id, student.student_code);
            }}
          >
            File here
          </Button>
          <span className="text-muted-foreground">or</span>
          <Input
            aria-label="New student's name"
            className="h-8 w-40 text-xs"
            placeholder="New student's name"
            value={newName}
            maxLength={120}
            onChange={(event) => setNewName(event.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            disabled={busy || !newName.trim()}
            onClick={() =>
              void run(
                () =>
                  createAndAssign({
                    data: {
                      itemId: item.id,
                      displayName: newName.trim(),
                      linkSender,
                      relationship,
                    },
                  }),
                "New student created and the email filed.",
              )
            }
          >
            Create student
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={linkSender}
              onChange={(event) => setLinkSender(event.target.checked)}
            />
            Link this sender for future emails, as
          </label>
          <select
            aria-label="Who the sender is"
            className={selectClass}
            disabled={!linkSender}
            value={relationship}
            onChange={(event) => setRelationship(event.target.value as Relationship)}
          >
            {RELATIONSHIPS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto h-7 text-[11px]"
            disabled={busy}
            onClick={() =>
              void run(
                () => markNotStudent({ data: { itemId: item.id } }),
                "Marked as not a student email.",
              )
            }
          >
            Not a student email
          </Button>
        </div>
      </div>
    </li>
  );
}
