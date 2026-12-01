import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { systemPromptFor } from "./system-prompt.ts";

describe("systemPromptFor", () => {
  it("keeps the tool sections for a model with tools", () => {
    const p = systemPromptFor(true);
    for (const needle of [
      "webSearch",
      "## Search budget",
      "## Untrusted content",
      "## Time",
    ]) {
      assert.ok(p.includes(needle), needle);
    }
    assert.ok(!p.includes("## No web access"));
  });

  it("tells a model without tools it has no web access, and drops the tool text", () => {
    const p = systemPromptFor(false);
    assert.ok(p.includes("## No web access"));
    assert.match(p, /Never claim you searched/);
    assert.ok(!p.includes("webSearch"));
    assert.ok(!p.includes("<tool_budget>"));
    assert.ok(p.includes("## Time"));
  });
});
