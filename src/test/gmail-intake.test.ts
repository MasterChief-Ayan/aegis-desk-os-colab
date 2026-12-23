import { describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import { GmailApi, GmailApiError } from "@/lib/gmail/gmail-api.server";
import {
  decodeBase64Url,
  gmailLink,
  htmlToText,
  parseGmailMessage,
  type GmailMessage,
} from "@/lib/gmail/message";
import { decodePushBody, PushRejected, verifyPushRequest } from "@/lib/gmail/push";
import { IntakeNotConfigured, readIntakeConfig } from "@/lib/intake/config.server";
import {
  decryptSecret,
  encryptSecret,
  secretsMatch,
  signState,
  verifyState,
} from "@/lib/security/token-crypto";

const b64url = (text: string) => Buffer.from(text, "utf8").toString("base64url");

describe("reading Gmail messages", () => {
  const message: GmailMessage = {
    id: "m1",
    threadId: "t1",
    internalDate: String(Date.UTC(2026, 11, 14, 9, 30)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "Priya Sharma <Priya.Sharma@Example.com>" },
        { name: "Subject", value: "IELTS result and fees" },
        { name: "Reply-To", value: "parent@example.com" },
      ],
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            {
              mimeType: "text/plain",
              body: { data: b64url("Hi, my IELTS is attached. Ünïcode ok.") },
            },
            { mimeType: "text/html", body: { data: b64url("<p>ignored</p>") } },
          ],
        },
        {
          mimeType: "application/pdf",
          filename: "ielts.pdf",
          body: { attachmentId: "a1", size: 1234 },
        },
      ],
    },
  };

  it("takes headers, the plain-text body and attachment names only", () => {
    const email = parseGmailMessage(message);
    expect(email.from).toContain("Priya.Sharma@Example.com");
    expect(email.replyTo).toBe("parent@example.com");
    expect(email.subject).toBe("IELTS result and fees");
    expect(email.body).toBe("Hi, my IELTS is attached. Ünïcode ok.");
    expect(email.attachments).toEqual([
      { filename: "ielts.pdf", mimeType: "application/pdf", size: 1234 },
    ]);
    expect(email.receivedAt.toISOString()).toBe("2026-12-14T09:30:00.000Z");
  });

  it("falls back to readable text from HTML-only emails, without scripts", () => {
    const html = parseGmailMessage({
      id: "m2",
      threadId: "t2",
      payload: {
        mimeType: "text/html",
        body: {
          data: b64url("<style>x{}</style><p>Line one</p><script>bad()</script>Fees &amp; visa"),
        },
      },
    });
    expect(html.body).toBe("Line one\nFees & visa");
    expect(htmlToText("a<br>b")).toBe("a\nb");
  });

  it("decodes base64url without padding and builds an Open-original link", () => {
    expect(decodeBase64Url(b64url("hello?>"))).toBe("hello?>");
    expect(gmailLink("inbox@agency.example", "t1")).toBe(
      "https://mail.google.com/mail/?authuser=inbox%40agency.example#all/t1",
    );
  });
});

describe("protecting stored tokens", () => {
  const key = Buffer.alloc(32, 7).toString("base64");

  it("encrypts and decrypts a refresh token; each encryption looks different", async () => {
    const a = await encryptSecret("refresh-token-123", key);
    const b = await encryptSecret("refresh-token-123", key);
    expect(a).not.toBe(b);
    expect(a).not.toContain("refresh-token-123");
    expect(await decryptSecret(a, key)).toBe("refresh-token-123");
  });

  it("refuses a wrong key or a tampered value", async () => {
    const sealed = await encryptSecret("secret", key);
    await expect(decryptSecret(sealed, Buffer.alloc(32, 8).toString("base64"))).rejects.toThrow();
    await expect(decryptSecret(sealed.slice(0, -2) + "AA", key)).rejects.toThrow();
    await expect(encryptSecret("x", Buffer.alloc(16).toString("base64"))).rejects.toThrow(
      /32 bytes/,
    );
  });

  it("signed connection state cannot be changed or reused after it expires", async () => {
    const secret = "s".repeat(40);
    const token = await signState(
      { agencyId: "a", userId: "u", expiresAt: Date.now() + 60_000 },
      secret,
    );
    expect((await verifyState(token, secret)).agencyId).toBe("a");
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ agencyId: "b", userId: "u", expiresAt: Date.now() + 60_000 }),
    ).toString("base64url");
    await expect(verifyState(`${forged}.${signature}`, secret)).rejects.toThrow(/Invalid/);
    await expect(
      verifyState(`${payload}.${signature}`, secret, Date.now() + 120_000),
    ).rejects.toThrow(/expired/);
  });

  it("compares shared secrets safely", () => {
    expect(secretsMatch("abc", "abc")).toBe(true);
    expect(secretsMatch("abd", "abc")).toBe(false);
    expect(secretsMatch("ab", "abc")).toBe(false);
    expect(secretsMatch("", "")).toBe(false);
  });
});

describe("Gmail push notices", () => {
  const config = {
    audience: "https://app.example/api/gmail/push",
    serviceAccountEmail: "push@proj.iam.gserviceaccount.com",
  };

  async function signer() {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    const keys = createLocalJWKSet({ keys: [jwk] });
    const sign = (claims: Record<string, unknown>, audience = config.audience) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer("https://accounts.google.com")
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
    return { keys, sign };
  }

  it("accepts a notice signed for our app by our service account", async () => {
    const { keys, sign } = await signer();
    const token = await sign({ email: config.serviceAccountEmail, email_verified: true });
    await expect(verifyPushRequest(`Bearer ${token}`, config, keys)).resolves.toBeUndefined();
  });

  it("rejects missing tokens, other senders and other audiences", async () => {
    const { keys, sign } = await signer();
    await expect(verifyPushRequest(null, config, keys)).rejects.toBeInstanceOf(PushRejected);
    const otherSender = await sign({ email: "attacker@evil.example", email_verified: true });
    await expect(verifyPushRequest(`Bearer ${otherSender}`, config, keys)).rejects.toThrow(
      /service account/,
    );
    const otherAudience = await sign(
      { email: config.serviceAccountEmail, email_verified: true },
      "https://evil.example",
    );
    await expect(verifyPushRequest(`Bearer ${otherAudience}`, config, keys)).rejects.toThrow(
      /signature/,
    );
  });

  it("reads the mailbox and history point from the notice", () => {
    const data = Buffer.from(
      JSON.stringify({ emailAddress: "Inbox@Agency.example", historyId: 9876 }),
    ).toString("base64");
    expect(decodePushBody({ message: { data } })).toEqual({
      emailAddress: "inbox@agency.example",
      historyId: "9876",
    });
    expect(() => decodePushBody({})).toThrow(PushRejected);
    expect(() => decodePushBody({ message: { data: "not-json" } })).toThrow(PushRejected);
  });
});

describe("Gmail API client", () => {
  const oauth = {
    clientId: "c",
    clientSecret: "s",
    redirectUri: "https://app.example/api/gmail/oauth/callback",
  };

  it("asks only for read-only Gmail access with offline refresh", () => {
    const url = new URL(new GmailApi(oauth).consentUrl("state-1"));
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/gmail.readonly");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBe("state-1");
  });

  it("collects new message ids across pages", async () => {
    const pages = [
      {
        history: [{ messagesAdded: [{ message: { id: "a" } }, { message: { id: "b" } }] }],
        nextPageToken: "p2",
        historyId: "11",
      },
      {
        history: [{ messagesAdded: [{ message: { id: "b" } }, { message: { id: "c" } }] }],
        historyId: "12",
      },
    ];
    const fetchImpl = (async () => Response.json(pages.shift())) as unknown as typeof fetch;
    const result = await new GmailApi(oauth, fetchImpl).newMessageIds("token", "10");
    expect(result).toEqual({ messageIds: ["a", "b", "c"], latestHistoryId: "12", expired: false });
  });

  it("reports when Gmail no longer has the history (so we fall back)", async () => {
    const fetchImpl = (async () =>
      new Response("gone", { status: 404 })) as unknown as typeof fetch;
    expect((await new GmailApi(oauth, fetchImpl).newMessageIds("token", "10")).expired).toBe(true);
  });

  it("marks revoked access as needing reconnection, and rate limits as retryable", () => {
    expect(new GmailApiError(401, "x").needsReconnect).toBe(true);
    expect(new GmailApiError(429, "x").retryable).toBe(true);
    expect(new GmailApiError(400, "x").retryable).toBe(false);
  });
});

describe("intake settings", () => {
  const base = {
    GOOGLE_CLIENT_ID: "id",
    GOOGLE_CLIENT_SECRET: "secret",
    APP_URL: "https://app.example/",
    TOKEN_ENCRYPTION_KEY: "k",
    OAUTH_STATE_SECRET: "s",
    INTAKE_CRON_SECRET: "c",
  };

  it("lists exactly what is missing", () => {
    try {
      readIntakeConfig({ GOOGLE_CLIENT_ID: "x" });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(IntakeNotConfigured);
      expect((error as IntakeNotConfigured).missing).not.toContain("GOOGLE_CLIENT_ID");
      expect((error as IntakeNotConfigured).missing).toContain("TOKEN_ENCRYPTION_KEY");
      expect((error as IntakeNotConfigured).missing).not.toContain("GMAIL_PUBSUB_TOPIC");
    }
  });

  it("works without Pub/Sub (no card needed): intake checks inboxes itself", () => {
    const config = readIntakeConfig(base);
    expect(config.push).toBeNull();
    expect(config.google.redirectUri).toBe("https://app.example/api/gmail/oauth/callback");
  });

  it("turns push on only when both Pub/Sub settings are filled in", () => {
    const config = readIntakeConfig({
      ...base,
      GMAIL_PUBSUB_TOPIC: "projects/p/topics/gmail",
      GMAIL_PUSH_SERVICE_ACCOUNT: "push@p.iam.gserviceaccount.com",
    });
    expect(config.push?.audience).toBe("https://app.example/api/gmail/push");
    expect(() =>
      readIntakeConfig({ ...base, GMAIL_PUBSUB_TOPIC: "projects/p/topics/gmail" }),
    ).toThrow(/GMAIL_PUSH_SERVICE_ACCOUNT/);
  });
});
