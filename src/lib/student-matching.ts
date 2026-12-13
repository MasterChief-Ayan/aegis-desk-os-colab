// Decides which student an email belongs to — or that a person must decide.
//
// The rules, in order (from the AEGIS student-ID spec):
//   1. Sender address is linked to exactly one student            → matched
//   2. Reply-To address is linked to exactly one student          → matched
//   3. (later) application number found in the email               → matched
//   4. (later) passport number found in the email                  → matched
//   5. Forwarded email whose original sender is clearly linked     → matched
//   6. A name alone is NEVER enough: it can only be a suggestion   → unsure
// Conflicts are never guessed: an address linked to two students, or an email that names a
// second student (for example siblings), goes to a person as "unsure".
// This file reads the email as data only. Nothing written in an email can change these rules.
import {
  forwardedOriginalSender,
  mentionsName,
  newTextOnly,
  normalizeAddress,
} from "@/lib/email-parsing";

export type DirectoryStudent = {
  id: string;
  code: string;
  displayName: string;
  status: "active" | "merged";
  mergedInto: string | null;
};

export type DirectoryIdentifier = {
  studentId: string;
  type: "email";
  value: string;
  relationship: "self" | "parent" | "guardian" | "sibling" | "other";
};

export type MatchEmail = {
  from: string;
  replyTo: string | null;
  subject: string;
  body: string;
};

export type MatchResult =
  | {
      status: "matched";
      studentId: string;
      rule: "sender" | "reply_to" | "forwarded_sender";
      reason: string;
    }
  | { status: "unsure"; reason: string; suggestionIds: string[] };

export function matchStudent(
  email: MatchEmail,
  students: readonly DirectoryStudent[],
  identifiers: readonly DirectoryIdentifier[],
): MatchResult {
  const byId = new Map(students.map((student) => [student.id, student]));

  /** Follows merges so an old (merged) record always points to the student that was kept. */
  const resolve = (studentId: string): DirectoryStudent | undefined => {
    let current = byId.get(studentId);
    for (let hops = 0; current?.status === "merged" && current.mergedInto && hops < 10; hops += 1) {
      current = byId.get(current.mergedInto);
    }
    return current?.status === "active" ? current : undefined;
  };

  const studentsForAddress = (address: string | null): DirectoryStudent[] => {
    if (!address) return [];
    const found = new Map<string, DirectoryStudent>();
    for (const identifier of identifiers) {
      if (identifier.type !== "email" || identifier.value.toLowerCase() !== address) continue;
      const student = resolve(identifier.studentId);
      if (student) found.set(student.id, student);
    }
    return [...found.values()];
  };

  const text = `${email.subject}\n${newTextOnly(email.body)}`;
  const named = students.filter(
    (student) => student.status === "active" && mentionsName(text, student.displayName),
  );
  const suggestions = (exclude?: string) =>
    named
      .filter((student) => student.id !== exclude)
      .slice(0, 3)
      .map((student) => student.id);

  const checks: {
    rule: "sender" | "reply_to" | "forwarded_sender";
    label: string;
    address: string | null;
  }[] = [
    { rule: "sender", label: "sender email", address: normalizeAddress(email.from) },
    { rule: "reply_to", label: "reply-to email", address: normalizeAddress(email.replyTo) },
    {
      rule: "forwarded_sender",
      label: "original sender of the forwarded email",
      address: forwardedOriginalSender(email.body),
    },
  ];

  for (const check of checks) {
    const matches = studentsForAddress(check.address);
    if (matches.length > 1) {
      return {
        status: "unsure",
        reason: `Unsure: the ${check.label} is linked to ${matches.length} students (${matches.map((s) => s.code).join(", ")})`,
        suggestionIds: matches.slice(0, 3).map((s) => s.id),
      };
    }
    const student = matches[0];
    if (!student) continue;

    // An email that also names a different student (for example a sibling) is never split or
    // guessed: a person decides.
    const others = named.filter(
      (other) => other.id !== student.id && other.displayName !== student.displayName,
    );
    if (others.length) {
      return {
        status: "unsure",
        reason: `Unsure: matched ${student.code} by ${check.label}, but the email also mentions ${others.map((s) => s.code).join(", ")}`,
        suggestionIds: [student.id, ...others.map((s) => s.id)].slice(0, 3),
      };
    }
    return {
      status: "matched",
      studentId: student.id,
      rule: check.rule,
      reason: `Matched by ${check.label}`,
    };
  }

  if (named.length) {
    const codes = named.map((s) => s.code).join(", ");
    return {
      status: "unsure",
      reason:
        named.length > 1
          ? `Unsure: the name matches ${named.length} students (${codes}); a name alone is never enough`
          : `Unsure: only the name matches (${codes}); a name alone is never enough`,
      suggestionIds: suggestions(),
    };
  }

  return {
    status: "unsure",
    reason: "Unsure: the sender is not linked to any student",
    suggestionIds: [],
  };
}

/** Student codes look like STU-0042; after STU-9999 they continue with five digits. */
export function formatStudentCode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) throw new Error("Student numbers start at 1.");
  return `STU-${String(sequence).padStart(4, "0")}`;
}
