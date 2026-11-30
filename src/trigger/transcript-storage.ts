import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@trigger.dev/sdk";
import type { TranscriptChange, TranscriptStorage } from "@trigger.dev/sdk/ai";
import { logError, toAppError } from "../lib/errors";
import { loadMessages, titleFromMessage } from "../lib/transcript-rows";
import { recordProblem } from "./problems";

/**
 * The chat agent's transcript, stored in Supabase Postgres (`chats` and
 * `messages`, see supabase/migrations).
 *
 * Runs in the Trigger.dev worker with the secret key, which bypasses RLS. That
 * is safe because the agent never decides whose chat it is: the web app
 * creates the `chats` row for the signed-in user before a session can start,
 * and a write for a chat that has no row fails.
 *
 * The runtime drives this: it calls `save` when a turn starts (the user's
 * message) and when it ends (the answer, or the partial answer with
 * `final: false` if the turn failed or was stopped), and `load` when a run
 * continues a chat.
 *
 * The runtime logs a failed save/load and carries on, so nobody would hear
 * about it. Every failure is therefore logged here with its context, recorded
 * for the user (problems.ts), and rethrown.
 */

let client: SupabaseClient | undefined;

function supabase() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const missing = [
    !url && "SUPABASE_URL",
    !key && "SUPABASE_SECRET_KEY",
  ].filter(Boolean);
  if (!url || !key) {
    throw new Error(
      `Missing ${missing.join(" and ")}: set ${missing.length > 1 ? "them" : "it"} as Trigger.dev environment variable${missing.length > 1 ? "s" : ""} for this environment, then deploy the agent.`,
    );
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** The title to set if this changeset carries the chat's first user message. */
function titleFrom(changes: TranscriptChange[]) {
  for (const change of changes) {
    if (change.op === "put") {
      const title = titleFromMessage(change.message);
      if (title) return title;
    }
  }
  return null;
}

/** Log a failure in the run trace and the worker log, and queue it for the user. */
function fail(
  stage: string,
  ctx: { chatId: string; runId?: string; turn?: number },
  err: unknown,
): never {
  const error = toAppError(`agent.${stage}`, err);
  logError(error, err);
  logger.error(`Transcript ${stage} failed`, { ...error, ...ctx });
  recordProblem({ ...error, stage, ...ctx });
  throw err;
}

export const supabaseTranscriptStorage: TranscriptStorage = {
  async load({ chatId }, opts) {
    try {
      const db = supabase();
      const page = await loadMessages(db, chatId, opts);

      // A paged read is for rendering; the runtime state is only needed when a
      // run restores its context, which reads the whole transcript.
      let state: unknown = null;
      let cursors:
        { lastOutEventId?: string; lastInEventId?: string } | undefined;
      if (opts?.limit === undefined) {
        const { data, error } = await db
          .from("chats")
          .select("runtime_state, cursors")
          .eq("id", chatId)
          .maybeSingle();
        if (error) throw error;
        state = data?.runtime_state ?? null;
        cursors = data?.cursors ?? undefined;
      }

      return {
        // `load` is generic over the UIMessage subtype; rows are plain UIMessages.
        messages: page.messages as never,
        state,
        cursors,
        nextCursor: page.nextCursor,
        nonFinalIds: page.interruptedIds,
      };
    } catch (err) {
      return fail("load", { chatId }, err);
    }
  },

  async save({ chatId, runId, turn }, { reason, changes, cursors }) {
    try {
      const { error } = await supabase().rpc("apply_transcript_changes", {
        p_chat_id: chatId,
        p_changes: changes,
        p_cursors: cursors ?? null,
        p_title: titleFrom(changes),
      });
      if (error) throw error;
    } catch (err) {
      return fail(`save (${reason})`, { chatId, runId, turn }, err);
    }
  },
};
