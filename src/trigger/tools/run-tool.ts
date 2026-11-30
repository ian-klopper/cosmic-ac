/**
 * Run a tool body so a failure comes back as data instead of throwing.
 *
 * A throw that escapes `run` makes Trigger.dev retry and re-pay every model
 * call, so tools return a `ToolFailure` the model can explain and the UI shows
 * with debug info. The failure is logged here (run trace + worker log) with
 * its id. Expected failures (`ToolError`) log a warning, anything else an error.
 *
 * The logger is passed in (the Trigger.dev `logger`), and its methods are
 * called on it, never detached: they use `this`.
 */
import type { ToolFailure } from "../../lib/tool-failure.ts";
import { ToolError } from "./safety.ts";

export type ToolLog = {
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
};

function errorId() {
  return Math.random().toString(36).slice(2, 10);
}

export async function runTool<T>(
  log: ToolLog,
  scope: string,
  context: Record<string, unknown>,
  body: () => Promise<T>,
): Promise<T | ToolFailure> {
  try {
    return await body();
  } catch (err) {
    const known = err instanceof ToolError;
    const failure: ToolFailure = {
      error: known ? err.code : "tool_failed",
      message: err instanceof Error ? err.message : String(err),
      scope,
      errorId: errorId(),
      at: new Date().toISOString(),
      ...(known ? err.extra : {}),
    };
    console.error(
      `[${scope}] ${failure.errorId} ${failure.error}: ${failure.message}`,
    );
    try {
      // Debug info carries codes, messages and ids only: never keys or headers.
      if (known) {
        log.warn(`Tool ${scope} failed`, { ...failure, ...context });
      } else {
        log.error(`Tool ${scope} failed`, {
          ...failure,
          ...context,
          cause: err,
        });
      }
    } catch (logErr) {
      // The failure still goes back to the model and the UI below; say that the
      // run-trace log line is missing rather than let it replace the real error.
      console.error(
        `[${scope}] ${failure.errorId} couldn't write the run-trace log line`,
        logErr,
      );
    }
    return failure;
  }
}
