import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TranscriptChange, TranscriptStorage } from "@trigger.dev/sdk/ai";
import { loadMessages, titleFromMessage } from "../lib/transcript-rows";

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
 */

let client: SupabaseClient | undefined;

function supabase() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SECRET_KEY: set them as Trigger.dev environment variables.",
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

export const supabaseTranscriptStorage: TranscriptStorage = {
  async load({ chatId }, opts) {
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
  },

  async save({ chatId }, { changes, cursors }) {
    const { error } = await supabase().rpc("apply_transcript_changes", {
      p_chat_id: chatId,
      p_changes: changes,
      p_cursors: cursors ?? null,
      p_title: titleFrom(changes),
    });
    if (error) throw error;
  },
};
