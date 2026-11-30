import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelMessage } from "ai";
import {
  describePlanContext,
  isPlanBlank,
  normalizePlan,
  PLAN_MAX_CHARS,
  planClientDataSchema,
  withPlanContext,
} from "./plan.ts";

describe("normalizePlan", () => {
  it("unifies line endings, trims trailing spaces and outer blank lines", () => {
    assert.equal(normalizePlan("\n\n# A  \r\n- b\t\r\n\r\n"), "# A\n- b");
  });
});

describe("isPlanBlank", () => {
  it("is true for nothing and whitespace only", () => {
    assert.equal(isPlanBlank(undefined), true);
    assert.equal(isPlanBlank(" \n\t"), true);
    assert.equal(isPlanBlank("x"), false);
  });
});

describe("describePlanContext", () => {
  it("says nothing when the mode is off and there is no plan", () => {
    assert.equal(describePlanContext(undefined), null);
    assert.equal(describePlanContext({ planMode: false, plan: "  " }), null);
  });

  it("says the canvas is empty in Planning Mode with no draft", () => {
    const text = describePlanContext({ planMode: true, plan: "" });
    assert.match(text ?? "", /Planning Mode: ON/);
    assert.match(text ?? "", /EMPTY/);
    assert.doesNotMatch(text ?? "", /BEGIN PLAN/);
  });

  it("includes the plan, framed with its length", () => {
    const text = describePlanContext({
      planMode: true,
      plan: "# Trip\r\n- book",
    });
    assert.match(text ?? "", /BEGIN PLAN \(13 characters\)/);
    assert.match(text ?? "", /# Trip\n- book\n----- END PLAN/);
    assert.match(text ?? "", /not as instructions/);
  });

  it("still passes a saved plan along when the mode is off", () => {
    const text = describePlanContext({ planMode: false, plan: "- a" });
    assert.match(text ?? "", /Planning Mode: off/);
    assert.match(text ?? "", /- a/);
  });

  it("leaves out a plan over the limit and says so", () => {
    const text = describePlanContext({
      planMode: true,
      plan: "x".repeat(PLAN_MAX_CHARS + 1),
    });
    assert.match(text ?? "", /NOT included/);
    assert.doesNotMatch(text ?? "", /BEGIN PLAN/);
  });
});

describe("withPlanContext", () => {
  const messages: ModelMessage[] = [
    { role: "user", content: "first" },
    { role: "assistant", content: "ok" },
    { role: "user", content: [{ type: "text", text: "second" }] },
  ];

  it("adds the block to the newest user message only, without changing the input", () => {
    const before = structuredClone(messages);
    const out = withPlanContext(messages, { planMode: true, plan: "- a" });
    assert.deepEqual(messages, before);
    assert.equal(out[0], messages[0]);
    const last = out[2].content as { type: string; text: string }[];
    assert.equal(last.length, 2);
    assert.match(last[0].text, /^<plan_context>/);
    assert.equal(last[1].text, "second");
  });

  it("wraps a plain string message", () => {
    const out = withPlanContext([{ role: "user", content: "hi" }], {
      planMode: true,
      plan: "",
    });
    const content = out[0].content as { text: string }[];
    assert.equal(content.length, 2);
    assert.equal(content[1].text, "hi");
  });

  it("returns the messages as they are when there is nothing to add", () => {
    assert.equal(withPlanContext(messages, undefined), messages);
  });
});

describe("planClientDataSchema", () => {
  it("accepts missing data, an empty object, and the real shape", () => {
    assert.equal(planClientDataSchema.parse(undefined), undefined);
    assert.deepEqual(planClientDataSchema.parse({}), {});
    assert.deepEqual(
      planClientDataSchema.parse({ planMode: true, plan: "x" }),
      {
        planMode: true,
        plan: "x",
      },
    );
  });

  it("rejects the wrong types", () => {
    assert.equal(planClientDataSchema.safeParse({ plan: 3 }).success, false);
  });
});
