import { DebugInfo } from "@/components/error-notice";
import { formatDebug } from "@/lib/errors";
import type { AgentProblem } from "@/trigger/problems";

/**
 * Shown when the agent couldn't save or load this conversation (it reported
 * the failure itself), or when a reply finished but the chat still has no
 * saved title (it didn't say why). Either way the conversation won't show up
 * in the history or reopen later.
 */
export function UnsavedNotice({
  chatId,
  problems,
}: {
  chatId: string | null;
  problems: AgentProblem[];
}) {
  const debug =
    problems.length > 0
      ? problems
          .map((p) =>
            formatDebug(p, {
              stage: p.stage,
              "chat id": p.chatId,
              "run id": p.runId,
              turn: p.turn === undefined ? undefined : String(p.turn),
            }),
          )
          .join("\n\n")
      : [
          "The agent did not report an error, but the chat has no saved title after a reply.",
          "Likely cause: this chat's agent run started before the agent was last deployed and is still on the old version. Click New chat and try again.",
          `chat id: ${chatId ?? "unknown"}`,
          `time: ${new Date().toISOString()}`,
          "Check the run trace in Trigger.dev for this chat id (tag chat:<id>).",
        ].join("\n");

  return (
    <div
      role="alert"
      className="mx-4 mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
    >
      <p className="font-medium">This conversation isn&apos;t being saved</p>
      <p className="mt-0.5 [overflow-wrap:anywhere] text-muted">
        {problems[0]?.message ??
          "It won't show up in your history or reopen later."}
      </p>
      <DebugInfo text={debug} />
    </div>
  );
}
