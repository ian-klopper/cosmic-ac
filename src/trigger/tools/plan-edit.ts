/**
 * `proposePlanEdit` core (Planning Mode, issue #10): check a suggested
 * revision of the user's plan. Free of the Trigger.dev SDK so tests can run it.
 *
 * The tool changes nothing. It hands the revision to the chat, where the user
 * accepts or rejects each change; this only refuses requests that make no
 * sense (mode off, nothing drafted, an identical or oversized revision) so the
 * model hears why and can say so.
 */
import { changesOf, diffPlan } from "../../lib/plan-diff.ts";
import {
  isPlanBlank,
  normalizePlan,
  PLAN_MAX_CHARS,
  type PlanClientData,
} from "../../lib/plan.ts";
import { ToolError } from "./safety.ts";

export type PlanEditInput = { summary: string; revisedPlan: string };

export type PlanEditProposed = {
  status: "proposed";
  /** How many separate changes the user will be asked about. */
  changes: number;
  note: string;
};

export function checkPlanEdit(
  state: PlanClientData,
  input: PlanEditInput,
): PlanEditProposed {
  if (state?.planMode !== true) {
    throw new ToolError(
      "not_in_planning_mode",
      "Planning Mode is off, so there is no plan canvas to suggest changes on. Tell the user they can turn Planning Mode on (the Plan button, or Shift+Tab) if they want suggestions on their plan.",
    );
  }
  const plan = state.plan ?? "";
  if (isPlanBlank(plan)) {
    throw new ToolError(
      "plan_empty",
      "The plan canvas is empty. Don't write the plan for the user: ask them to draft something first (goals, constraints, rough steps).",
    );
  }
  if (plan.length > PLAN_MAX_CHARS) {
    throw new ToolError(
      "plan_too_long",
      `The user's plan is over ${PLAN_MAX_CHARS} characters, so you can't see all of it. Ask them to shorten it.`,
    );
  }
  if (isPlanBlank(input.revisedPlan)) {
    throw new ToolError(
      "empty_revision",
      "revisedPlan is empty. Send the whole revised plan, with the user's text kept.",
    );
  }
  if (input.revisedPlan.length > PLAN_MAX_CHARS) {
    throw new ToolError(
      "revision_too_long",
      `revisedPlan is ${input.revisedPlan.length} characters; the limit is ${PLAN_MAX_CHARS}. Suggest fewer changes.`,
    );
  }
  if (normalizePlan(input.revisedPlan) === normalizePlan(plan)) {
    throw new ToolError(
      "no_changes",
      "revisedPlan is the same as the user's plan. If you have nothing to add, say so in chat instead.",
    );
  }
  const changes = changesOf(diffPlan(plan, input.revisedPlan)).length;
  return {
    status: "proposed",
    changes,
    note: "Shown to the user as suggestions they accept or reject one change at a time. Their plan is unchanged until they accept. Don't paste the plan into chat; say briefly what you suggested and why.",
  };
}
