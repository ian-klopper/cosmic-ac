/**
 * What an agent tool returns instead of throwing (see src/trigger/tools/tools.ts).
 * It is `AppError`-shaped so the UI can show it like any other failure, with
 * the same debug info. Shared by the agent and the browser, so it holds no
 * logic and imports nothing.
 */
export type ToolFailure = {
  /** Machine-readable code: "rate_limited", "url_not_allowed", "search_failed_401"… */
  error: string;
  message: string;
  /** Which tool, e.g. "tool.fetchPage". */
  scope: string;
  errorId: string;
  at: string;
  /** Set on a rate limit, when the service said how long to wait. */
  retryAfterSec?: number;
};

export function isToolFailure(value: unknown): value is ToolFailure {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.error === "string" &&
    typeof v.message === "string" &&
    typeof v.errorId === "string" &&
    typeof v.scope === "string"
  );
}
