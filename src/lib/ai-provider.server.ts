// Direct connection to an AI provider, replacing Lovable's AI gateway.
//
// Works with any provider that offers an OpenAI-compatible chat completions endpoint with
// JSON-schema structured output: OpenAI, or Google Gemini through its OpenAI-compatible
// endpoint (AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai). Configure it with server-only environment variables:
//   AI_API_KEY   — secret key from the provider (never put this in VITE_* variables)
//   AI_MODEL     — the model name to use, from the provider's model list
//   AI_BASE_URL  — optional, defaults to https://api.openai.com/v1
//
// Pick a provider whose terms say it does not train on your API data, because student emails
// pass through it.
import type { StructuredGenerator } from "@/lib/mail-classifier";

export type AiProviderErrorCode =
  | "not_configured"
  | "authentication_error"
  | "payment_required"
  | "rate_limited"
  | "upstream_error"
  | "bad_response";

export class AiProviderError extends Error {
  constructor(
    public readonly code: AiProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

type ProviderConfig = { apiKey: string; model: string; baseUrl: string; timeoutMs: number };

export function readProviderConfig(
  env: Record<string, string | undefined> = process.env,
): ProviderConfig {
  const apiKey = env["AI_API_KEY"]?.trim();
  const model = env["AI_MODEL"]?.trim();
  if (!apiKey || !model) {
    throw new AiProviderError(
      "not_configured",
      "AI_API_KEY and AI_MODEL must be set on the server.",
    );
  }
  return {
    apiKey,
    model,
    baseUrl: (env["AI_BASE_URL"]?.trim() || "https://api.openai.com/v1").replace(/\/+$/, ""),
    timeoutMs: Number(env["AI_TIMEOUT_MS"] ?? 30_000),
  };
}

function errorForStatus(status: number, body: string): AiProviderError {
  // Gemini answers a bad key with HTTP 400 and API_KEY_INVALID.
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(body))
    return new AiProviderError("authentication_error", "The AI provider rejected the API key.");
  if (status === 402 || body.includes("insufficient_quota")) {
    return new AiProviderError(
      "payment_required",
      "The AI provider account needs billing attention.",
    );
  }
  if (status === 429)
    return new AiProviderError("rate_limited", "The AI provider is rate limiting requests.");
  return new AiProviderError("upstream_error", `The AI provider returned HTTP ${status}.`);
}

export function createStructuredGenerator(
  config: ProviderConfig = readProviderConfig(),
  fetchImpl: typeof fetch = fetch,
): StructuredGenerator {
  return async ({ instructions, input, schemaName, jsonSchema }) => {
    let response: Response;
    try {
      response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: input },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: schemaName, strict: true, schema: jsonSchema },
          },
        }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch {
      throw new AiProviderError("upstream_error", "The AI provider could not be reached.");
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw errorForStatus(response.status, body);
    }

    const payload = (await response.json().catch(() => null)) as {
      choices?: { message?: { content?: unknown; refusal?: unknown } }[];
    } | null;
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new AiProviderError("bad_response", "The AI provider returned an empty answer.");
    }
    return content;
  };
}
