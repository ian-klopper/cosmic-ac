import "server-only";

import {
  logError,
  toAppError,
  type ActionResult,
  type AppError,
} from "@/lib/errors";

/**
 * Run a server action body so a failure is never swallowed or redacted.
 *
 * Next.js replaces the message of an error thrown from a server action with a
 * generic one in production, which hides the real cause from the user and from
 * us. So actions return an `ActionResult` instead: a failure is logged here
 * with its id and cause, and the id, message and code travel to the browser
 * to be shown as debug info.
 */
export async function guarded<T>(
  scope: string,
  fn: () => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const error = toAppError(scope, err);
    logError(error, err);
    return { ok: false, error };
  }
}

/**
 * For the two actions the Trigger.dev transport calls (`startChatSession`,
 * `mintChatAccessToken`), which must throw: log with an id, then rethrow with
 * the id in the message so it can be found in the logs even when the client
 * only sees a redacted error.
 */
export async function logged<T>(scope: string, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (err) {
    const error: AppError = toAppError(scope, err);
    logError(error, err);
    throw new Error(`${error.message} [${scope} ${error.errorId}]`, {
      cause: err,
    });
  }
}
