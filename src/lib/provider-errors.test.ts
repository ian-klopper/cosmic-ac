import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  describeModelError,
  encodeAgentError,
  parseAgentError,
} from "./provider-errors.ts";

const SECRET = "gsk_SENTINEL_0123456789abcdef";

describe("describeModelError", () => {
  it("401 and 403 mean the key was rejected, with no provider text", () => {
    for (const statusCode of [401, 403]) {
      const e = describeModelError(
        "groq",
        { statusCode, message: `Invalid API key ${SECRET}` },
        SECRET,
      );
      assert.equal(e.code, "provider_key_rejected");
      assert.match(e.message, /Your Groq key was rejected/);
      assert.ok(!e.message.includes(SECRET));
      assert.ok(!e.message.includes("Invalid API key"));
    }
  });

  it("429 names the provider and says when it resets", () => {
    const e = describeModelError("google", {
      statusCode: 429,
      responseHeaders: { "Retry-After": "120" },
    });
    assert.equal(e.code, "provider_rate_limited");
    assert.match(e.message, /Google Gemini/);
    assert.match(e.message, /2 minutes/);
    assert.equal(e.retryAfterSec, 120);
  });

  it("reads Groq-style durations", () => {
    const e = describeModelError("groq", {
      statusCode: 429,
      responseHeaders: { "x-ratelimit-reset-tokens": "7m12s" },
    });
    assert.equal(e.retryAfterSec, 432);
  });

  it("429 without a reset time still reads plainly", () => {
    const e = describeModelError("cerebras", { statusCode: 429 });
    assert.ok(!/reset in/.test(e.message));
    assert.match(e.message, /switch to another model/);
  });

  it("402 and 404 get their own messages", () => {
    assert.equal(
      describeModelError("mistral", { statusCode: 402 }).code,
      "provider_no_access",
    );
    assert.equal(
      describeModelError("openrouter", { statusCode: 404 }).code,
      "provider_model_gone",
    );
  });

  it("scrubs the key from, and truncates, other errors", () => {
    const e = describeModelError(
      "groq",
      { statusCode: 500, message: `${SECRET} ${"x".repeat(2000)}` },
      SECRET,
    );
    assert.equal(e.code, "provider_error");
    assert.ok(!e.message.includes(SECRET));
    assert.ok(e.message.length < 450);
  });

  it("handles a non-object error", () => {
    assert.equal(describeModelError("groq", "boom").code, "provider_error");
  });
});

describe("agent error text", () => {
  it("round-trips the tag", () => {
    const text = encodeAgentError(
      describeModelError("groq", { statusCode: 401 }),
    );
    const parsed = parseAgentError(text);
    assert.equal(parsed.code, "provider_key_rejected");
    assert.equal(parsed.provider, "groq");
    assert.match(parsed.message, /^Your Groq key was rejected/);
  });
  it("leaves untagged text alone", () => {
    assert.deepEqual(parseAgentError("Something broke"), {
      message: "Something broke",
    });
  });
  it("ignores a tag with an unknown provider", () => {
    const text = "[provider_key_rejected:evil] hi";
    assert.deepEqual(parseAgentError(text), { message: text });
  });
});
