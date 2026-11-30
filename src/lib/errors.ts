/**
 * One error shape for the whole app, so every failure can be shown to the user
 * with debug information and matched to a log line by its id.
 *
 * Shared by the web app and the Trigger.dev agent, so it must stay free of
 * `@/` imports and `server-only`.
 *
 * Debug info must never contain secrets: it holds the error's message and
 * code, ids and timestamps, nothing read from env vars or request headers.
 */

export type AppError = {
  /** Where it failed, e.g. "server.deleteChat" or "agent.save". */
  scope: string;
  /** Short id, also written to the logs, so a screenshot can be matched to them. */
  errorId: string;
  message: string;
  /** Error class or Postgres/Supabase error code, when there is one. */
  code?: string;
  /** ISO timestamp. */
  at: string;
};

export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; error: AppError };

function errorId() {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Turn anything thrown into an `AppError`. Handles `Error`s and the plain
 * objects Supabase returns (`{ message, details, hint, code }`), so the real
 * reason always survives.
 */
export function toAppError(scope: string, err: unknown): AppError {
  let message = "Unknown error";
  let code: string | undefined;

  if (err instanceof Error) {
    message = err.message || err.name;
    const withCode = err as unknown as { code?: unknown };
    code = typeof withCode.code === "string" ? withCode.code : err.name;
  } else if (typeof err === "object" && err !== null) {
    const e = err as Record<string, unknown>;
    const parts = [e.message, e.details, e.hint].filter(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    if (parts.length) message = parts.join(" — ");
    if (typeof e.code === "string") code = e.code;
  } else if (typeof err === "string" && err) {
    message = err;
  }

  return {
    scope,
    errorId: errorId(),
    message,
    code,
    at: new Date().toISOString(),
  };
}

/** Plain-text debug block for the "Debug info" disclosure (and for copying into a bug report). */
export function formatDebug(
  error: AppError,
  extra: Record<string, string | undefined> = {},
) {
  const lines = [
    `error id: ${error.errorId}`,
    `where: ${error.scope}`,
    `message: ${error.message}`,
    ...(error.code ? [`code: ${error.code}`] : []),
    `time: ${error.at}`,
    ...Object.entries(extra)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`),
  ];
  return lines.join("\n");
}

/** Log an `AppError` with its original cause, tagged so it can be found by id. */
export function logError(error: AppError, cause?: unknown) {
  console.error(
    `[${error.scope}] ${error.errorId} ${error.message}`,
    cause ?? "",
  );
}

/**
 * Call a server action from the browser. A failure is always returned as an
 * `AppError` and logged to the console, whether the action reported it or the
 * call itself failed (network down, deploy mismatch, redacted server error).
 */
export async function callAction<T>(
  scope: string,
  action: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const result = await action();
    if (!result.ok) logError(result.error);
    return result;
  } catch (err) {
    const error = toAppError(scope, err);
    logError(error, err);
    return { ok: false, error };
  }
}
