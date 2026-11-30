import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAN_MAX_CHARS } from "../../lib/plan.ts";
import { checkPlanEdit } from "./plan-edit.ts";
import { ToolError } from "./safety.ts";

const on = (plan: string) => ({ planMode: true, plan });
const input = (revisedPlan: string) => ({ summary: "s", revisedPlan });

function codeOf(fn: () => unknown) {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof ToolError);
    return err.code;
  }
  return "no error";
}

describe("checkPlanEdit", () => {
  it("counts the changes in a valid suggestion", () => {
    const result = checkPlanEdit(
      on("# Trip\n- flights"),
      input("# Trip\n- flights\n- hotel"),
    );
    assert.equal(result.status, "proposed");
    assert.equal(result.changes, 1);
  });

  it("refuses when Planning Mode is off or the client sent nothing", () => {
    assert.equal(
      codeOf(() => checkPlanEdit({ planMode: false, plan: "x" }, input("y"))),
      "not_in_planning_mode",
    );
    assert.equal(
      codeOf(() => checkPlanEdit(undefined, input("y"))),
      "not_in_planning_mode",
    );
  });

  it("refuses to write a plan for an empty canvas", () => {
    assert.equal(
      codeOf(() => checkPlanEdit(on("  \n"), input("# New"))),
      "plan_empty",
    );
  });

  it("refuses an empty, identical or oversized revision", () => {
    assert.equal(
      codeOf(() => checkPlanEdit(on("a"), input(" "))),
      "empty_revision",
    );
    assert.equal(
      codeOf(() => checkPlanEdit(on("a\n"), input("a  "))),
      "no_changes",
    );
    assert.equal(
      codeOf(() =>
        checkPlanEdit(on("a"), input("x".repeat(PLAN_MAX_CHARS + 1))),
      ),
      "revision_too_long",
    );
  });

  it("refuses when the user's own plan is too long to have been read", () => {
    assert.equal(
      codeOf(() =>
        checkPlanEdit(on("x".repeat(PLAN_MAX_CHARS + 1)), input("y")),
      ),
      "plan_too_long",
    );
  });
});
