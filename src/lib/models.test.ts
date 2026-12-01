import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_MODEL_ID,
  EFFORTS,
  MODELS,
  clampEffort,
  describeAnswer,
  describeFallback,
  getModel,
  keyProviderOf,
  readAnswerInfo,
  resolveModel,
  resolveSaved,
  supportedEfforts,
  type ModelDef,
} from "./models.ts";

const noEffort: ModelDef = { ...MODELS[0], id: "x", efforts: {} };
const partial: ModelDef = {
  ...MODELS[0],
  id: "y",
  efforts: { low: "low", high: "high" },
};

describe("registry integrity", () => {
  it("has no duplicate ids", () => {
    const ids = MODELS.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("has a default that exists", () => {
    assert.ok(getModel(DEFAULT_MODEL_ID));
  });

  it("maps every effort to a non-empty provider value", () => {
    for (const model of MODELS) {
      for (const [level, value] of Object.entries(model.efforts)) {
        assert.ok(EFFORTS.includes(level as never), `${model.id}: ${level}`);
        assert.ok(value && value.length > 0, `${model.id}: ${level} unmapped`);
      }
    }
  });

  it("marks exactly the models that need the user's own key as free", () => {
    for (const model of MODELS) {
      assert.equal(model.free, keyProviderOf(model) !== null, model.id);
    }
  });

  it("has labels and provider ids for every model", () => {
    for (const model of MODELS) {
      assert.ok(model.label && model.shortLabel && model.providerModelId);
    }
  });
});

describe("clampEffort", () => {
  it("keeps a supported level", () => {
    assert.equal(clampEffort(MODELS[0], "high"), "high");
  });
  it("uses medium when nothing was requested", () => {
    assert.equal(clampEffort(MODELS[0]), "medium");
  });
  it("picks the closest supported level, lower on a tie", () => {
    assert.equal(clampEffort(partial, "medium"), "low");
    assert.equal(clampEffort(partial, "xhigh"), "high");
    assert.equal(clampEffort(partial, "max"), "high");
  });
  it("is null for a model with no effort setting", () => {
    assert.equal(clampEffort(noEffort, "high"), null);
    assert.deepEqual(supportedEfforts(noEffort), []);
  });
});

describe("resolveModel", () => {
  it("uses the default model when no id is sent", () => {
    const r = resolveModel({});
    assert.equal(r.model.id, DEFAULT_MODEL_ID);
    assert.equal(r.effort, "medium");
    assert.equal(r.clampedFrom, undefined);
  });

  it("accepts a known id and effort", () => {
    const r = resolveModel({ modelId: "claude-haiku-5-5", effort: "low" });
    assert.equal(r.model.id, "claude-haiku-5-5");
    assert.equal(r.effort, "low");
  });

  it("rejects an unknown model id, naming it", () => {
    assert.throws(
      () => resolveModel({ modelId: "gpt-evil" }),
      (err: Error & { code?: string }) =>
        err.code === "unknown_model" && /gpt-evil/.test(err.message),
    );
  });

  it("rejects a model id that isn't a string", () => {
    assert.throws(
      () => resolveModel({ modelId: { a: 1 } }),
      /Unknown model id/,
    );
  });

  it("rejects an unknown effort, naming it", () => {
    assert.throws(
      () => resolveModel({ effort: "turbo" }),
      (err: Error & { code?: string }) =>
        err.code === "unknown_effort" && /turbo/.test(err.message),
    );
  });

  it("truncates a very long bad id in the message", () => {
    try {
      resolveModel({ modelId: "z".repeat(5000) });
      assert.fail("should have thrown");
    } catch (err) {
      assert.ok((err as Error).message.length < 300);
    }
  });
});

describe("resolveSaved", () => {
  it("opens the saved model and effort", () => {
    const r = resolveSaved({ model: "claude-sonnet-5-5", effort: "high" });
    assert.deepEqual(r, {
      modelId: "claude-sonnet-5-5",
      effort: "high",
    });
  });

  it("uses the default when nothing is saved, without a warning", () => {
    const r = resolveSaved({ model: null, effort: null });
    assert.equal(r.modelId, DEFAULT_MODEL_ID);
    assert.equal(r.effort, "medium");
    assert.equal(r.warning, undefined);
  });

  it("falls back to the default with a warning naming a removed model", () => {
    const r = resolveSaved({ model: "old-model:free", effort: "max" });
    assert.equal(r.modelId, DEFAULT_MODEL_ID);
    assert.match(r.warning ?? "", /old-model:free/);
  });

  it("ignores a junk saved effort", () => {
    const r = resolveSaved({ model: "claude-opus-5-5", effort: "nope" });
    assert.equal(r.effort, "medium");
  });
});

describe("answer info", () => {
  it("reads and describes stamped metadata", () => {
    const info = readAnswerInfo({ model: "claude-sonnet-5-5", effort: "low" });
    assert.ok(info);
    assert.equal(describeAnswer(info), "Sonnet 5.5 · Low");
  });
  it("returns null for metadata without a model", () => {
    assert.equal(readAnswerInfo(undefined), null);
    assert.equal(readAnswerInfo({ sentAt: "x" }), null);
  });
  it("falls back to the raw id for a model no longer in the registry", () => {
    const info = readAnswerInfo({ model: "gone", effort: null });
    assert.ok(info);
    assert.equal(describeAnswer(info), "gone");
  });
});

describe("describeFallback", () => {
  it("is null when the chosen model answered", () => {
    assert.equal(
      describeFallback({ model: "claude-opus-5-5", effort: "low" }),
      null,
    );
  });
  it("names both models when the provider retried on another", () => {
    assert.equal(
      describeFallback({
        model: "claude-opus-5-5",
        effort: "low",
        answeredBy: "claude-sonnet-5-5",
      }),
      "Answered by Sonnet 5.5 after Opus 5.5 declined",
    );
  });
});
