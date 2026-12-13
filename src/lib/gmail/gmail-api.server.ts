// Minimal Gmail API client: only what intake needs, with read-only access (gmail.readonly).
import type { GmailMessage } from "@/lib/gmail/message";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GmailApiError";
  }
  /** Worth trying again later (rate limits and Google-side errors). */
  get retryable() {
    return this.status === 429 || this.status >= 500 || this.status === 0;
  }
  /** The mailbox owner removed access or the token expired: the agency must reconnect. */
  get needsReconnect() {
    return this.status === 401 || this.status === 403;
  }
}

export type GoogleOAuthConfig = { clientId: string; clientSecret: string; redirectUri: string };

export class GmailApi {
  constructor(
    private readonly oauth: GoogleOAuthConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new GmailApiError(0, "Google could not be reached.");
    }
    if (!response.ok)
      throw new GmailApiError(response.status, `Google returned HTTP ${response.status}.`);
    return (await response.json()) as T;
  }

  private authed<T>(accessToken: string, url: string, init: RequestInit = {}) {
    return this.request<T>(url, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${accessToken}` },
    });
  }

  consentUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.oauth.clientId,
      redirect_uri: this.oauth.redirectUri,
      response_type: "code",
      scope: GMAIL_SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }

  async exchangeCode(code: string): Promise<{ refreshToken: string; accessToken: string }> {
    const result = await this.request<{ refresh_token?: string; access_token: string }>(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: this.oauth.clientId,
          client_secret: this.oauth.clientSecret,
          redirect_uri: this.oauth.redirectUri,
          grant_type: "authorization_code",
        }),
      },
    );
    if (!result.refresh_token)
      throw new GmailApiError(400, "Google did not return offline access. Try connecting again.");
    return { refreshToken: result.refresh_token, accessToken: result.access_token };
  }

  async accessToken(refreshToken: string): Promise<string> {
    const result = await this.request<{ access_token: string }>(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          refresh_token: refreshToken,
          client_id: this.oauth.clientId,
          client_secret: this.oauth.clientSecret,
          grant_type: "refresh_token",
        }),
      },
    );
    return result.access_token;
  }

  profile(accessToken: string) {
    return this.authed<{ emailAddress: string; historyId: string }>(
      accessToken,
      `${GMAIL}/profile`,
    );
  }

  /** Asks Gmail to notify our Pub/Sub topic about new inbox mail. Lasts up to 7 days. */
  async watch(
    accessToken: string,
    topicName: string,
  ): Promise<{ historyId: string; expiresAt: Date }> {
    const result = await this.authed<{ historyId: string; expiration: string }>(
      accessToken,
      `${GMAIL}/watch`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ topicName, labelIds: ["INBOX"], labelFilterBehavior: "INCLUDE" }),
      },
    );
    return { historyId: String(result.historyId), expiresAt: new Date(Number(result.expiration)) };
  }

  /**
   * New inbox message IDs since a history point. `expired` means Gmail no longer has that
   * history (it keeps about a week); the caller then falls back to recent messages.
   */
  async newMessageIds(
    accessToken: string,
    startHistoryId: string,
  ): Promise<{ messageIds: string[]; latestHistoryId: string; expired: boolean }> {
    const ids = new Set<string>();
    let latestHistoryId = startHistoryId;
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        startHistoryId,
        historyTypes: "messageAdded",
        labelId: "INBOX",
      });
      if (pageToken) params.set("pageToken", pageToken);
      let page: {
        history?: { messagesAdded?: { message: { id: string } }[] }[];
        historyId?: string;
        nextPageToken?: string;
      };
      try {
        page = await this.authed(accessToken, `${GMAIL}/history?${params}`);
      } catch (error) {
        if (error instanceof GmailApiError && error.status === 404)
          return { messageIds: [], latestHistoryId, expired: true };
        throw error;
      }
      for (const entry of page.history ?? [])
        for (const added of entry.messagesAdded ?? []) ids.add(added.message.id);
      if (page.historyId) latestHistoryId = String(page.historyId);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return { messageIds: [...ids], latestHistoryId, expired: false };
  }

  async recentInboxMessageIds(accessToken: string, max = 100): Promise<string[]> {
    const params = new URLSearchParams({ q: "in:inbox newer_than:2d", maxResults: String(max) });
    const result = await this.authed<{ messages?: { id: string }[] }>(
      accessToken,
      `${GMAIL}/messages?${params}`,
    );
    return (result.messages ?? []).map((message) => message.id);
  }

  message(accessToken: string, messageId: string) {
    return this.authed<GmailMessage>(
      accessToken,
      `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=full`,
    );
  }
}
