// Columns of a mail item that staff screens may receive. Anything not listed here never leaves
// the database, so a new column is private until someone deliberately adds it.
// (Kept as one literal string so the database client can infer the result type.)
export const MAILROOM_SAFE_COLUMNS =
  "id,counselor_email,subject,folder_key,fault_detail,status,created_at,approved_by,approved_at,student_id,match_status,match_reason,match_suggestion_ids,gmail_thread_id,received_at";
