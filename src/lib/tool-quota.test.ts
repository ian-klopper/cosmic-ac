import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelMessage } from "ai";
import {
  currentPeriod,
  describeBudget,
  isLow,
  nextResetDate,
  toUsage,
  webSearchLimit,
  withToolBudget,
} from "./tool-quota.ts";

const now = new Date("2026-11-30T23:59:00Z");

describe("periods", () => {
  it("uses the UTC calendar month and resets on the 1st", () => {
    assert.equal(currentPeriod(now), "2026-11");
    assert.equal(nextResetDate(now), "2026-12-01");
    assert.equal(nextResetDate(new Date("2026-12-31T12:00:00Z")), "2027-01-01");
    assert.equal(currentPeriod(new Date("2026-12-01T00:00:00Z")), "2026-12");
  });
});

describe("webSearchLimit", () => {
  it("defaults to Tavily's free 1000, and reads a valid override", () => {
    assert.equal(webSearchLimit(undefined), 1000);
    assert.equal(webSearchLimit(""), 1000);
    assert.equal(webSearchLimit("250"), 250);
    assert.equal(webSearchLimit("0"), 0);
  });
  it("throws, naming the variable, for a bad value", () => {
    for (const bad of ["abc", "-5", "1.5", "1e3x"]) {
      assert.throws(() => webSearchLimit(bad), /WEB_SEARCH_MONTHLY_LIMIT/);
    }
  });
});

describe("usage", () => {
  it("computes what is left, never below zero", () => {
    assert.equal(toUsage("webSearch", 600, 1000, now).remaining, 400);
    assert.equal(toUsage("webSearch", 1200, 1000, now).remaining, 0);
  });
  it("is low at or under 10% left", () => {
    assert.equal(isLow(toUsage("webSearch", 899, 1000, now)), false);
    assert.equal(isLow(toUsage("webSearch", 900, 1000, now)), true);
    assert.equal(isLow(toUsage("webSearch", 1000, 1000, now)), true);
  });
});

describe("describeBudget", () => {
  it("states the facts for each case", () => {
    assert.match(
      describeBudget(toUsage("webSearch", 600, 1000, now)),
      /400 of 1000[\s\S]*resets 2026-12-01/,
    );
    assert.match(
      describeBudget(toUsage("webSearch", 600, 1000, now)),
      /plenty/,
    );
    assert.match(describeBudget(toUsage("webSearch", 950, 1000, now)), /LOW/);
    assert.match(
      describeBudget(toUsage("webSearch", 1000, 1000, now)),
      /None left/,
    );
    assert.match(describeBudget(null), /UNKNOWN/);
  });
});

describe("withToolBudget", () => {
  const model: ModelMessage[] = [
    { role: "user", content: "first" },
    { role: "assistant", content: [{ type: "text", text: "hi" }] },
    { role: "user", content: [{ type: "text", text: "second" }] },
  ];
  it("adds the note to the newest user message only, without mutating", () => {
    const before = JSON.stringify(model);
    const out = withToolBudget(model, toUsage("webSearch", 10, 1000, now));
    assert.equal(JSON.stringify(model), before);
    assert.equal(out[0], model[0]);
    assert.equal(out[1], model[1]);
    const parts = out[2].content as { text: string }[];
    assert.match(parts[0].text, /<tool_budget>/);
    assert.equal(parts[1].text, "second");
  });
  it("does nothing without a user message", () => {
    const only: ModelMessage[] = [{ role: "assistant", content: "x" }];
    assert.equal(withToolBudget(only, null), only);
  });
});
