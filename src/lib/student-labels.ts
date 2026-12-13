// Student labels ("STU-0042 · Priya Sharma") shared by every component that shows mail items.
import { createContext, useContext } from "react";

export type StudentSummary = { id: string; student_code: string; display_name: string };

/** Student labels ("STU-0042 · Priya Sharma") for any component that shows mail items. */
export const StudentLabels = createContext<Map<string, string>>(new Map());

export function useStudentLabel(studentId: string | null | undefined): string | null {
  const labels = useContext(StudentLabels);
  return studentId ? (labels.get(studentId) ?? null) : null;
}

export function studentLabelMap(students: StudentSummary[]): Map<string, string> {
  return new Map(
    students.map((student) => [student.id, `${student.student_code} · ${student.display_name}`]),
  );
}
