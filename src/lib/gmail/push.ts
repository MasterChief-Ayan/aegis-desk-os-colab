// Gmail sends "your mailbox changed" notices through Google Cloud Pub/Sub. Before trusting one,
// we check it is signed by Google, for our app, and sent by our own Pub/Sub service account.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type PushConfig = {
  /** The audience set on the Pub/Sub push subscription (usually the push URL). */
  audience: string;
  /** The service account the push subscription authenticates as. */
  serviceAccountEmail: string;
};

export type GmailPushNotice = { emailAddress: string; historyId: string };

let googleKeys: JWTVerifyGetKey | undefined;
const defaultKeys = () =>
  (googleKeys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")));

export class PushRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PushRejected";
  }
}

export async function verifyPushRequest(
  authorizationHeader: string | null,
  config: PushConfig,
  keys: JWTVerifyGetKey = defaultKeys(),
): Promise<void> {
  const token = /^Bearer (\S+)$/.exec(authorizationHeader ?? "")?.[1];
  if (!token) throw new PushRejected("Missing bearer token.");
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: config.audience,
    });
    if (payload["email"] !== config.serviceAccountEmail || payload["email_verified"] !== true) {
      throw new PushRejected("The notice was not sent by our Pub/Sub service account.");
    }
  } catch (error) {
    if (error instanceof PushRejected) throw error;
    throw new PushRejected("The notice's signature could not be verified.");
  }
}

/** Pub/Sub push body: { message: { data: base64({ emailAddress, historyId }) } }. */
export function decodePushBody(body: unknown): GmailPushNotice {
  const data = (body as { message?: { data?: unknown } } | null)?.message?.data;
  if (typeof data !== "string") throw new PushRejected("The notice has no data.");
  let decoded: { emailAddress?: unknown; historyId?: unknown };
  try {
    decoded = JSON.parse(atob(data));
  } catch {
    throw new PushRejected("The notice data is not valid.");
  }
  if (
    typeof decoded.emailAddress !== "string" ||
    (typeof decoded.historyId !== "string" && typeof decoded.historyId !== "number")
  ) {
    throw new PushRejected("The notice data is incomplete.");
  }
  return { emailAddress: decoded.emailAddress.toLowerCase(), historyId: String(decoded.historyId) };
}
