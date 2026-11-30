import type { AppError } from "../lib/errors";

/**
 * Failures the agent hit while saving or loading a chat, waiting to be shown
 * to the user.
 *
 * `TranscriptStorage` can't talk to the browser, so it records here, and the
 * `onBeforeTurnComplete` hook in chat.ts (which has the stream writer) sends
 * them to the chat as a transient `AGENT_PROBLEM_PART` part. Kept in memory:
 * one worker process serves one run, so this is per-run state.
 */

export type AgentProblem = AppError & {
  /** What the agent was doing: "load", or a save with its changeset reason. */
  stage: string;
  chatId: string;
  runId?: string;
  turn?: number;
};

const pending = new Map<string, AgentProblem[]>();

export function recordProblem(problem: AgentProblem) {
  const list = pending.get(problem.chatId) ?? [];
  list.push(problem);
  pending.set(problem.chatId, list);
}

/** Take (and clear) the problems waiting for a chat. */
export function takeProblems(chatId: string): AgentProblem[] {
  const list = pending.get(chatId) ?? [];
  pending.delete(chatId);
  return list;
}
