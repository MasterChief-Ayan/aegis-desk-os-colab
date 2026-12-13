// Small, predictable helpers for reading emails. No AI here: these decide who an email is from
// and which text is new, so they must behave the same way every time.

const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

/** "Priya Sharma <Priya@Example.com>" → "priya@example.com"; null if there is no clear address. */
export function normalizeAddress(value: string | null | undefined): string | null {
  if (!value) return null;
  const angled = /<([^<>\s]+)>/.exec(value);
  const candidate = angled?.[1] ?? ADDRESS.exec(value)?.[0];
  return candidate ? candidate.trim().toLowerCase() : null;
}

const FORWARD_MARKERS = [
  /^-{2,}\s*Forwarded message\s*-{2,}\s*$/im,
  /^Begin forwarded message:\s*$/im,
  /^-{2,}\s*Original Message\s*-{2,}\s*$/im,
];

/**
 * The original sender of a forwarded email, when it is clearly written in the forwarded block
 * ("From: Name <address>" within the first few lines). Returns null when it is not clear.
 */
export function forwardedOriginalSender(body: string): string | null {
  for (const marker of FORWARD_MARKERS) {
    const match = marker.exec(body);
    if (!match) continue;
    const after = body
      .slice(match.index + match[0].length)
      .split("\n")
      .slice(0, 6);
    for (const line of after) {
      const from = /^\s*From:\s*(.+)$/i.exec(line);
      if (from) return normalizeAddress(from[1]);
    }
  }
  return null;
}

/**
 * The new part of a reply: drops "> quoted" lines and everything from an "On … wrote:" line.
 * Forwarded messages are kept, because in a forward the forwarded text IS the content.
 */
export function newTextOnly(body: string): string {
  const lines = body.split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (/^\s*>?\s*On .{3,120}wrote:\s*$/.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line);
  }
  return kept.join("\n").trim();
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when the full name appears as whole words (case-insensitive). */
export function mentionsName(text: string, fullName: string): boolean {
  const name = fullName.trim();
  if (name.split(/\s+/).length < 2) return false; // single names are too ambiguous to search for
  const pattern = new RegExp(
    `(^|[^\\p{L}])${escapeRegex(name).replace(/\s+/g, "\\s+")}(?=$|[^\\p{L}])`,
    "iu",
  );
  return pattern.test(text);
}
