import { describe, expect, it, vi } from "vitest";

import {
  AiProviderError,
  createStructuredGenerator,
  readProviderConfig,
} from "@/lib/ai-provider.server";

const config = {
  apiKey: "test-key",
  model: "test-model",
  baseUrl: "https://ai.example/v1",
  timeoutMs: 1000,
};
const request = {
  instructions: "rules",
  input: "email",
  schemaName: "routing",
  jsonSchema: { type: "object" },
};

function fakeFetch(status: number, body: unknown) {
  return vi.fn().mockResolvedValue(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

async function errorCode(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error instanceof AiProviderError ? error.code : "other";
  }
  return "no error";
}

describe("AI provider connection", () => {
  it("refuses to run without a key and model, instead of failing silently", () => {
    expect(() => readProviderConfig({})).toThrow(AiProviderError);
    expect(readProviderConfig({ AI_API_KEY: "k", AI_MODEL: "m" }).baseUrl).toBe(
      "https://api.openai.com/v1",
    );
  });

  it("asks for strict structured output at temperature 0 and returns the answer text", async () => {
    const fetchMock = fakeFetch(200, { choices: [{ message: { content: '{"ok":true}' } }] });
    const answer = await createStructuredGenerator(config, fetchMock)(request);
    expect(answer).toBe('{"ok":true}');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://ai.example/v1/chat/completions");
    expect(init.headers.authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body);
    expect(body.temperature).toBe(0);
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages[0]).toEqual({ role: "system", content: "rules" });
  });

  it("turns provider failures into clear error codes", async () => {
    expect(await errorCode(createStructuredGenerator(config, fakeFetch(401, {}))(request))).toBe(
      "authentication_error",
    );
    expect(await errorCode(createStructuredGenerator(config, fakeFetch(402, {}))(request))).toBe(
      "payment_required",
    );
    expect(
      await errorCode(
        createStructuredGenerator(
          config,
          fakeFetch(429, { error: { code: "insufficient_quota" } }),
        )(request),
      ),
    ).toBe("payment_required");
    expect(await errorCode(createStructuredGenerator(config, fakeFetch(429, {}))(request))).toBe(
      "rate_limited",
    );
    expect(await errorCode(createStructuredGenerator(config, fakeFetch(500, {}))(request))).toBe(
      "upstream_error",
    );
    expect(
      await errorCode(createStructuredGenerator(config, fakeFetch(200, { choices: [] }))(request)),
    ).toBe("bad_response");
  });

  it("treats Gemini's invalid-key answer (HTTP 400) as a key problem", async () => {
    const fetchImpl = (async () =>
      new Response(
        '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}',
        {
          status: 400,
        },
      )) as unknown as typeof fetch;
    const generate = createStructuredGenerator(
      {
        apiKey: "bad",
        model: "m",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        timeoutMs: 1000,
      },
      fetchImpl,
    );
    await expect(
      generate({ instructions: "i", input: "x", schemaName: "s", jsonSchema: {} }),
    ).rejects.toMatchObject({ code: "authentication_error" });
  });
});
