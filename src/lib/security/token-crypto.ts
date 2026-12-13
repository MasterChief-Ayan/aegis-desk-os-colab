// Encryption for stored Gmail refresh tokens, and signed "state" for the Google sign-in flow.
// Uses the Web Crypto API, available in Cloudflare Workers, browsers and Node 20+.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromBase64Url = (value: string) => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

/** The key is 32 random bytes, base64-encoded, in TOKEN_ENCRYPTION_KEY. */
async function aesKey(base64Key: string): Promise<CryptoKey> {
  const raw = fromBase64Url(base64Key.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(plaintext: string, base64Key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(base64Key),
      encoder.encode(plaintext),
    ),
  );
  return `v1.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

export async function decryptSecret(sealed: string, base64Key: string): Promise<string> {
  const [version, iv, ciphertext] = sealed.split(".");
  if (version !== "v1" || !iv || !ciphertext) throw new Error("Unknown secret format.");
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv) },
    await aesKey(base64Key),
    fromBase64Url(ciphertext),
  );
  return decoder.decode(plaintext);
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("The state secret must be at least 32 characters.");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export type ConnectState = { agencyId: string; userId: string; expiresAt: number };

/** Signs who started the Gmail connection, so the callback cannot be forged or replayed later. */
export async function signState(state: ConnectState, secret: string): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify(state)));
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload)),
  );
  return `${payload}.${toBase64Url(signature)}`;
}

export async function verifyState(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<ConnectState> {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) throw new Error("Invalid state.");
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    fromBase64Url(signature),
    encoder.encode(payload),
  );
  if (!valid) throw new Error("Invalid state.");
  const state = JSON.parse(decoder.decode(fromBase64Url(payload))) as ConnectState;
  if (typeof state.expiresAt !== "number" || state.expiresAt < now)
    throw new Error("The connection link has expired.");
  return state;
}

/** Constant-time comparison for shared secrets (e.g. the cron secret). */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1)
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0 && expected.length > 0;
}
