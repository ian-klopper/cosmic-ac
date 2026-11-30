/**
 * Finding the agent's latest plan suggestion in a chat (issue #10).
 *
 * A suggestion is a finished `proposePlanEdit` tool call. Only the newest one
 * is open for review; older ones were replaced by it.
 */
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { isToolFailure } from "./tool-failure.ts";
import { PROPOSE_PLAN_EDIT_TOOL } from "./plan.ts";

export type PlanProposal = {
  /** The tool call's id: stable across reloads, so it can be marked reviewed. */
  id: string;
  summary: string;
  /** The agent's whole revised plan, as Markdown. */
  revisedPlan: string;
  /** How many changes the agent's tool counted when it accepted the suggestion. */
  changes: number;
};

/** The suggestion in one tool part, or null if it isn't a finished, accepted one. */
export function proposalFromPart(part: unknown): PlanProposal | null {
  if (!isToolUIPart(part as never)) return null;
  const tool = part as {
    toolCallId: string;
    state: string;
    input?: unknown;
    output?: unknown;
  };
  if (getToolName(part as never) !== PROPOSE_PLAN_EDIT_TOOL) return null;
  if (tool.state !== "output-available") return null;
  if (isToolFailure(tool.output)) return null;
  const input = tool.input as
    { summary?: unknown; revisedPlan?: unknown } | undefined;
  if (typeof input?.revisedPlan !== "string") return null;
  const output = tool.output as { changes?: unknown } | undefined;
  return {
    id: tool.toolCallId,
    summary: typeof input.summary === "string" ? input.summary : "",
    revisedPlan: input.revisedPlan,
    changes: typeof output?.changes === "number" ? output.changes : 0,
  };
}

/** The newest accepted suggestion in the conversation, or null. */
export function latestProposal(messages: UIMessage[]): PlanProposal | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = messages[i].parts;
    for (let j = parts.length - 1; j >= 0; j--) {
      const proposal = proposalFromPart(parts[j]);
      if (proposal) return proposal;
    }
  }
  return null;
}
