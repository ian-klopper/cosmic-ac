import type { ReactNode } from "react";
import { formatDebug, type AppError } from "@/lib/errors";

/**
 * A failure, shown plainly with a "Debug info" disclosure (error id, where it
 * failed, the real message and code, time, plus any ids passed as `extra`).
 * The same id is in the logs, so a screenshot is enough to find the cause.
 */
export function ErrorNotice({
  title,
  error,
  extra,
  tone = "error",
  onRetry,
  onDismiss,
  action,
  className = "",
}: {
  title: string;
  error: AppError;
  extra?: Record<string, string | undefined>;
  /** `warning` for something that partly worked. */
  tone?: "error" | "warning";
  onRetry?: () => void;
  onDismiss?: () => void;
  /** An extra button or link, e.g. "Update your key". */
  action?: ReactNode;
  className?: string;
}) {
  const colors =
    tone === "error"
      ? "border-red-500/40 bg-red-500/10"
      : "border-amber-500/40 bg-amber-500/10";
  return (
    <div
      role="alert"
      className={`rounded-xl border px-4 py-3 text-sm ${colors} ${className}`}
    >
      <p className="font-medium">{title}</p>
      <p className="mt-0.5 [overflow-wrap:anywhere] text-muted">
        {error.message}
      </p>
      <DebugInfo text={formatDebug(error, extra)} />
      {(onRetry || onDismiss || action) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {action}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md border border-border px-3 py-1 text-xs hover:bg-surface"
            >
              Try again
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-md px-3 py-1 text-xs text-muted hover:bg-surface"
            >
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function DebugInfo({ text }: { text: string }) {
  return (
    <details className="mt-1 text-xs text-muted">
      <summary className="cursor-pointer select-none">Debug info</summary>
      <pre className="mt-1 max-w-full overflow-x-auto rounded-md bg-background p-2 font-mono [overflow-wrap:anywhere] whitespace-pre-wrap">
        {text}
      </pre>
    </details>
  );
}
