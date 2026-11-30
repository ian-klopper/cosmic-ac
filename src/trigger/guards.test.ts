import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  stepTokens,
  tokenBudget,
  agentStopConditions,
  MAX_STEPS,
} from "./guards.ts";

const step = (usage: object) => ({ usage }) as never;

describe("tokenBudget", () => {
  it("continues under budget and stops over it, summing every step", async () => {
    const stop = tokenBudget(1000);
    assert.equal(
      await stop({
        steps: [step({ totalTokens: 400 }), step({ totalTokens: 500 })],
      }),
      false,
    );
    assert.equal(
      await stop({
        steps: [step({ totalTokens: 400 }), step({ totalTokens: 700 })],
      }),
      true,
    );
  });

  it("falls back to input + output when totalTokens is missing", () => {
    assert.equal(stepTokens({ inputTokens: 300, outputTokens: 50 }), 350);
    assert.equal(stepTokens({}), 0);
    assert.equal(stepTokens(undefined), 0);
  });
});

describe("agentStopConditions", () => {
  it("stops at the step cap even when the token budget isn't reached", async () => {
    const conditions = agentStopConditions();
    const small = Array.from({ length: MAX_STEPS }, () =>
      step({ totalTokens: 10 }),
    );
    const results = await Promise.all(
      conditions.map((c) => c({ steps: small })),
    );
    assert.ok(results.some(Boolean));
    const few = small.slice(0, MAX_STEPS - 1);
    assert.ok(
      !(await Promise.all(conditions.map((c) => c({ steps: few })))).some(
        Boolean,
      ),
    );
  });
});
