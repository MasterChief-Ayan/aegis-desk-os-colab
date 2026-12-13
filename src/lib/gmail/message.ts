// Reads a Gmail API message (format=full) into the few fields AEGIS uses.
// Runs in memory only: the body is used for matching and splitting, then dropped. Attachments
// are listed by name only and never downloaded.

export type GmailHeader = { name: string; value: string };
export type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
};
export type GmailMessage = {
  id: string;
  threadId: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPart;
};

export type ParsedEmail = {
  messageId: string;
  threadId: string;
  receivedAt: Date;
  from: string;
  replyTo: string | null;
  subject: string;
  body: string;
  attachments: { filename: string; mimeType: string; size: number }[];
};

const MAX_BODY_CHARS = 20_000;

/** Gmail uses base64url without padding. Works in browsers, Workers and Node. */
export function decodeBase64Url(data: string): string {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

const header = (headers: GmailHeader[] | undefined, name: string) =>
  headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;

/** Turns HTML into readable text: drops tags, scripts and styles, keeps line breaks. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function walk(part: GmailPart | undefined, visit: (part: GmailPart) => void) {
  if (!part) return;
  visit(part);
  for (const child of part.parts ?? []) walk(child, visit);
}

export function parseGmailMessage(message: GmailMessage): ParsedEmail {
  const headers = message.payload?.headers;
  let plain: string | null = null;
  let html: string | null = null;
  const attachments: ParsedEmail["attachments"] = [];

  walk(message.payload, (part) => {
    const mimeType = part.mimeType ?? "";
    if (part.filename) {
      attachments.push({ filename: part.filename, mimeType, size: part.body?.size ?? 0 });
      return;
    }
    const data = part.body?.data;
    if (!data) return;
    if (mimeType === "text/plain" && plain === null) plain = decodeBase64Url(data);
    else if (mimeType === "text/html" && html === null) html = decodeBase64Url(data);
  });

  const body = (plain ?? (html !== null ? htmlToText(html) : ""))
    .replace(/\r\n/g, "\n")
    .slice(0, MAX_BODY_CHARS);
  const internal = Number(message.internalDate);
  return {
    messageId: message.id,
    threadId: message.threadId,
    receivedAt:
      Number.isFinite(internal) && internal > 0
        ? new Date(internal)
        : new Date(header(headers, "Date") ?? Date.now()),
    from: header(headers, "From") ?? "",
    replyTo: header(headers, "Reply-To"),
    subject: (header(headers, "Subject") ?? "(no subject)").slice(0, 300),
    body,
    attachments,
  };
}

/** Link that opens the original email in Gmail (the counselor must be signed in to that mailbox). */
export function gmailLink(mailboxEmail: string, threadId: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(mailboxEmail)}#all/${encodeURIComponent(threadId)}`;
}
