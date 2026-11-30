import type { ChangeSegment } from "@/lib/plan-diff";

/**
 * The agent's suggested changes to the plan, one card each, with what would be
 * removed and added. Nothing here touches the plan: Accept and Reject are
 * handed back to the pane, so the user's text only changes when they say so.
 */
export function PlanSuggestions({
  summary,
  changes,
  onAccept,
  onReject,
  onAcceptAll,
  onRejectAll,
}: {
  summary: string;
  changes: ChangeSegment[];
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onAcceptAll: () => void;
  onRejectAll: () => void;
}) {
  return (
    <section
      aria-label="Suggested changes to your plan"
      data-testid="plan-suggestions"
      className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-t border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2 pb-1">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">
            Cosmic suggests {changes.length}{" "}
            {changes.length === 1 ? "change" : "changes"}
          </h3>
          {summary && (
            <p className="text-xs [overflow-wrap:anywhere] text-muted">
              {summary}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onRejectAll}
            className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-background"
          >
            Reject all
          </button>
          <button
            type="button"
            onClick={onAcceptAll}
            className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
          >
            Accept all
          </button>
        </div>
      </div>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pt-1 pb-3">
        {changes.map((change) => (
          <li
            key={change.id}
            className="rounded-lg border border-border bg-background text-sm"
          >
            {change.after && (
              <p className="truncate border-b border-border px-3 py-1 text-xs text-muted">
                After: {change.after}
              </p>
            )}
            <div className="space-y-px px-3 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">
              {change.removed
                .filter((line) => line.trim() !== "")
                .map((line, i) => (
                  <p
                    key={`r${i}`}
                    className="rounded bg-red-500/10 px-1 text-red-700 line-through dark:text-red-300"
                  >
                    <span className="sr-only">Removed: </span>
                    {line || " "}
                  </p>
                ))}
              {change.added
                .filter((line) => line.trim() !== "")
                .map((line, i) => (
                  <p
                    key={`a${i}`}
                    className="rounded bg-green-500/10 px-1 text-green-800 dark:text-green-300"
                  >
                    <span className="sr-only">Added: </span>
                    {line || " "}
                  </p>
                ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-3 py-1.5">
              <button
                type="button"
                onClick={() => onReject(change.id)}
                className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => onAccept(change.id)}
                className="rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background"
              >
                Accept
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
