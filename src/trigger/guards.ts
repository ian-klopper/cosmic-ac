/**
 * Limits that stop a runaway tool loop. `stopWhen` is only checked after a
 * step that produced tool results, so these bound the search/fetch/answer
 * cycle; a plain chat reply is a single step and never reaches them.
 */
import { isStepCount, type StopCondition, type ToolSet } from "ai";

/** Most model calls (tool round trips) in one answer. */
export const MAX_STEPS = 8;

/** Most tokens, summed over every step of one answer, before the loop is cut off. */
export const TURN_TOKEN_BUDGET = Number(
  process.env.AGENT_TURN_TOKEN_BUDGET ?? 250_000,
);

type Usage = {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
};

/** Total tokens one step used (input + output), whichever fields the provider filled in. */
export function stepTokens(usage: Usage | undefined): number {
  if (!usage) return 0;
  return (
    usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
  );
}

/** Stop once the steps so far have used more than `budget` tokens in total. */
export function tokenBudget<T extends ToolSet>(
  budget: number,
): StopCondition<T> {
  return ({ steps }) =>
    steps.reduce((sum, step) => sum + stepTokens(step.usage), 0) > budget;
}

/** The agent's stop conditions: the step cap, or the token budget, whichever comes first. */
export function agentStopConditions() {
  return [isStepCount(MAX_STEPS), tokenBudget(TURN_TOKEN_BUDGET)];
}
