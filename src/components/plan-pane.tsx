"use client";

import dynamic from "next/dynamic";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ErrorNotice } from "@/components/error-notice";
import type { PlanEditorHandle } from "@/components/plan-editor";
import { PlanSuggestions } from "@/components/plan-suggestions";
import type { SaveStatus } from "@/components/use-plan";
import { toAppError, type AppError } from "@/lib/errors";
import { isPlanBlank, PLAN_MAX_CHARS } from "@/lib/plan";
import { applyChanges, changesOf, diffPlan } from "@/lib/plan-diff";
import type { PlanProposal } from "@/lib/plan-proposal";

// The editor only runs in the browser, and is loaded when Planning Mode is
// first opened so it stays out of the chat's first load.
const PlanEditor = dynamic(() => import("@/components/plan-editor"), {
  ssr: false,
  loading: () => (
    <div
      className="flex-1 animate-pulse p-4 text-sm text-muted"
      aria-busy="true"
    >
      Loading the plan editor…
    </div>
  ),
});

const NONE: ReadonlySet<string> = new Set();

/**
 * The plan canvas: the user's own Markdown document, the autosave state, and
 * the agent's suggested changes for them to accept or reject.
 */
export function PlanPane({
  className = "",
  style,
  markdown,
  resolved,
  status,
  saveError,
  loadError,
  proposal,
  agentBusy,
  editorKey,
  autoFocus,
  onChange,
  onResolved,
  onRetrySave,
  onRetryLoad,
  onImprove,
  onHide,
}: {
  className?: string;
  style?: CSSProperties;
  markdown: string;
  resolved: string[];
  status: SaveStatus;
  saveError: AppError | null;
  /** Set when the saved plan couldn't be loaded: the editor stays locked. */
  loadError: AppError | null;
  proposal: PlanProposal | null;
  /** The agent is answering: "Improve my plan" waits. */
  agentBusy: boolean;
  /** Changes when the plan is replaced wholesale, to start the editor over. */
  editorKey: number;
  autoFocus: boolean;
  onChange: (markdown: string) => void;
  onResolved: (proposalId: string) => void;
  onRetrySave: () => void;
  onRetryLoad: () => void;
  onImprove: () => void;
  onHide: () => void;
}) {
  const editor = useRef<PlanEditorHandle>(null);
  const [rejected, setRejected] = useState<{ id: string; ids: Set<string> }>({
    id: "",
    ids: new Set(),
  });
  const [actionError, setActionError] = useState<AppError | null>(null);

  // The suggestion is compared with the plan as it is now, so it follows edits
  // the user makes after it arrived.
  const wanted =
    proposal !== null && !resolved.includes(proposal.id) && !loadError;

  // The suggestion is written out the way the canvas writes Markdown before it
  // is compared, so accepting a change leaves nothing behind to suggest again.
  const [tidied, setTidied] = useState<{ id: string; markdown: string } | null>(
    null,
  );
  const proposalId = wanted ? proposal.id : null;
  const proposalText = wanted ? proposal.revisedPlan : "";
  useEffect(() => {
    if (proposalId === null) return;
    let cancelled = false;
    import("@/components/plan-markdown")
      .then((m) => {
        if (!cancelled) {
          setTidied({ id: proposalId, markdown: m.tidyMarkdown(proposalText) });
        }
      })
      .catch((err) => {
        const error = toAppError("client.readSuggestion", err);
        console.error(
          `[${error.scope}] ${error.errorId} ${error.message}`,
          err,
        );
        if (!cancelled) setActionError(error);
      });
    return () => {
      cancelled = true;
    };
  }, [proposalId, proposalText]);
  const revised = wanted && tidied?.id === proposal.id ? tidied.markdown : null;

  // The suggestion open for review, once it has been read.
  const active = revised !== null ? proposal : null;
  const deferred = useDeferredValue(markdown);
  const rejectedIds = rejected.id === proposal?.id ? rejected.ids : NONE;
  const segments = useMemo(
    () => (revised !== null ? diffPlan(deferred, revised) : []),
    [revised, deferred],
  );
  const pending = useMemo(
    () => changesOf(segments).filter((c) => !rejectedIds.has(c.id)),
    [segments, rejectedIds],
  );

  // Nothing left to decide: remember the suggestion as reviewed.
  useEffect(() => {
    if (active && deferred === markdown && pending.length === 0) {
      onResolved(active.id);
    }
  }, [active, deferred, markdown, pending.length, onResolved]);

  function accept(ids: string[]) {
    if (revised === null) return;
    // Apply on top of the text as it is right now, not the deferred copy.
    const current = diffPlan(markdown, revised);
    editor.current?.setMarkdown(applyChanges(current, new Set(ids)));
  }

  function reject(ids: string[]) {
    if (!proposal) return;
    setRejected({
      id: proposal.id,
      ids: new Set([...rejectedIds, ...ids]),
    });
  }

  async function copy() {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(markdown);
    } catch (err) {
      const error = toAppError("client.copyPlan", err);
      console.error(`[${error.scope}] ${error.errorId} ${error.message}`, err);
      setActionError(error);
    }
  }

  function download() {
    setActionError(null);
    try {
      const url = URL.createObjectURL(
        new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "plan.md";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      const error = toAppError("client.downloadPlan", err);
      console.error(`[${error.scope}] ${error.errorId} ${error.message}`, err);
      setActionError(error);
    }
  }

  const blank = isPlanBlank(markdown);
  return (
    <section
      aria-label="Plan"
      data-testid="plan-pane"
      style={style}
      className={`min-h-0 min-w-0 flex-col bg-background ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Your plan</h2>
          <SaveIndicator status={status} notLoaded={!!loadError} />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onImprove}
            disabled={agentBusy || !!loadError}
            title={
              blank
                ? "Asks Cosmic what to put in the plan: it won't write it for you"
                : "Ask Cosmic to review your plan and suggest improvements"
            }
            className="rounded-full bg-foreground px-3 py-1 text-xs font-medium text-background disabled:opacity-40"
          >
            Improve my plan
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            disabled={blank}
            className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface disabled:opacity-40"
          >
            Copy
          </button>
          <button
            type="button"
            onClick={download}
            disabled={blank}
            className="rounded-md px-2 py-1 text-xs text-muted hover:bg-surface disabled:opacity-40"
          >
            Download
          </button>
          <button
            type="button"
            onClick={onHide}
            aria-label="Hide the plan canvas"
            title="Hide the plan canvas (Planning Mode stays on)"
            className="hidden rounded-md px-2 py-1 text-xs text-muted hover:bg-surface lg:block"
          >
            Hide
          </button>
        </div>
      </div>

      {loadError && (
        <ErrorNotice
          className="m-3"
          title="Couldn't load your plan"
          error={loadError}
          onRetry={onRetryLoad}
        />
      )}
      {saveError && (
        <ErrorNotice
          className="m-3"
          title="Your plan isn't saved"
          error={saveError}
          tone="warning"
          onRetry={onRetrySave}
        />
      )}
      {actionError && (
        <ErrorNotice
          className="m-3"
          title="That didn't work"
          error={actionError}
          tone="warning"
          onDismiss={() => setActionError(null)}
        />
      )}
      {markdown.length > PLAN_MAX_CHARS * 0.9 &&
        markdown.length <= PLAN_MAX_CHARS && (
          <p className="px-3 pt-2 text-xs text-amber-600 dark:text-amber-400">
            {markdown.length.toLocaleString("en-US")} of{" "}
            {PLAN_MAX_CHARS.toLocaleString("en-US")} characters used.
          </p>
        )}

      <div className="flex min-h-0 flex-1 flex-col">
        <PlanEditor
          key={editorKey}
          initialMarkdown={markdown}
          onChange={onChange}
          handleRef={editor}
          autoFocus={autoFocus}
          readOnly={!!loadError}
        />
      </div>

      {active && pending.length > 0 && (
        <PlanSuggestions
          summary={active.summary}
          changes={pending}
          onAccept={(id) => accept([id])}
          onReject={(id) => reject([id])}
          onAcceptAll={() => accept(pending.map((c) => c.id))}
          onRejectAll={() => {
            reject(pending.map((c) => c.id));
            onResolved(active.id);
          }}
        />
      )}
    </section>
  );
}

function SaveIndicator({
  status,
  notLoaded,
}: {
  status: SaveStatus;
  notLoaded: boolean;
}) {
  if (notLoaded) status = "error";
  const text = {
    saved: "Saved",
    unsaved: "Unsaved changes",
    saving: "Saving…",
    error: notLoaded ? "Not loaded" : "Not saved",
  }[status];
  return (
    <span
      role="status"
      data-testid="plan-save-status"
      className={`text-xs ${status === "error" ? "font-medium text-amber-600 dark:text-amber-400" : "text-muted"}`}
    >
      {text}
    </span>
  );
}
