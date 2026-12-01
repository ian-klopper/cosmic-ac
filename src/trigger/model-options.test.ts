import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODELS, resolveModel } from "../lib/models.ts";
import { languageModelFor, providerOptionsFor } from "./model-options.ts";

const choice = (modelId: string, effort?: string) =>
  resolveModel({ modelId, effort });

describe("providerOptionsFor", () => {
  it("maps Claude effort and keeps adaptive thinking and fallbacks", () => {
    const o = providerOptionsFor(choice("claude-sonnet-5-5", "low"))!;
    assert.deepEqual(o.anthropic, {
      thinking: { type: "adaptive", display: "summarized" },
      effort: "low",
      fallbacks: "default",
    });
  });

  it("maps Groq and Cerebras effort to reasoningEffort", () => {
    assert.deepEqual(providerOptionsFor(choice("groq-gpt-oss-120b", "high")), {
      groq: { reasoningEffort: "high" },
    });
    assert.deepEqual(
      providerOptionsFor(choice("cerebras-gpt-oss-120b", "low")),
      {
        cerebras: { reasoningEffort: "low" },
      },
    );
  });

  it("maps Gemini effort to a thinking budget", () => {
    assert.deepEqual(providerOptionsFor(choice("gemini-2-5-flash", "medium")), {
      google: {
        thinkingConfig: { thinkingBudget: 8192, includeThoughts: true },
      },
    });
  });

  it("sends no options for a model with no effort setting", () => {
    assert.equal(providerOptionsFor(choice("groq-llama-3-3-70b")), undefined);
    assert.equal(providerOptionsFor(choice("openrouter-free")), undefined);
    assert.equal(providerOptionsFor(choice("mistral-small")), undefined);
  });

  it("clamps an unsupported effort before it reaches the provider", () => {
    const c = choice("groq-gpt-oss-120b", "max");
    assert.equal(c.effort, "high");
    assert.deepEqual(providerOptionsFor(c), {
      groq: { reasoningEffort: "high" },
    });
  });
});

describe("languageModelFor", () => {
  it("builds a model for every registry row", () => {
    for (const m of MODELS) {
      const model = languageModelFor(choice(m.id), "test-key-not-real");
      assert.ok(model, m.id);
    }
  });

  it("refuses a free-provider model without a key", () => {
    assert.throws(
      () => languageModelFor(choice("groq-llama-3-3-70b"), null),
      /No API key/,
    );
  });

  it("needs no key for Claude", () => {
    assert.ok(languageModelFor(choice("claude-opus-5-5"), null));
  });
});
