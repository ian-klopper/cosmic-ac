/**
 * Reading saved chats and mapping between `UIMessage`s and `messages` rows.
 *
 * Shared by the web app (reads as the signed-in user, under RLS) and the
 * Trigger.dev agent (reads with the secret key), so it takes whatever Supabase
 * client the caller has and must stay free of `@/` imports and `server-only`:
 * `src/trigger/` is bundled by the Trigger.dev CLI, not Next.js.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UIMessage } from "ai";

export type MessageRow = {
  id: string;
  role: UIMessage["role"];
  parts: UIMessage["parts"];
  metadata: unknown;
  status: "complete" | "interrupted";
};

const MESSAGE_COLUMNS = "id, role, parts, metadata, status";
const PAGE_SIZE = 500;
export const TITLE_MAX_LENGTH = 80;

export type TranscriptPage = {
  messages: UIMessage[];
  /** Ids (among `messages`) saved as a partial answer from a failed or stopped turn. */
  interruptedIds: string[];
  /** Pass as `before` to read the page of older messages; absent on the last page. */
  nextCursor?: string;
};

function toUIMessage(row: MessageRow): UIMessage {
  const message: UIMessage = { id: row.id, role: row.role, parts: row.parts };
  if (row.metadata != null) message.metadata = row.metadata;
  return message;
}

/**
 * Read a chat's messages in order. With `limit`, returns the most recent
 * messages plus a `nextCursor` for older ones. Without it, returns everything
 * (PostgREST caps one response at 1000 rows, so it reads in pages).
 */
export async function loadMessages(
  client: SupabaseClient,
  chatId: string,
  opts: { limit?: number; before?: string } = {},
): Promise<TranscriptPage> {
  let beforePosition: number | undefined;
  if (opts.before) {
    const { data, error } = await client
      .from("messages")
      .select("position")
      .eq("chat_id", chatId)
      .eq("id", opts.before)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { messages: [], interruptedIds: [] };
    beforePosition = data.position as number;
  }

  const rows: MessageRow[] = [];
  let hasMore = false;

  if (opts.limit !== undefined) {
    // Newest first, one extra row to learn whether older messages exist.
    let query = client
      .from("messages")
      .select(MESSAGE_COLUMNS)
      .eq("chat_id", chatId)
      .order("position", { ascending: false })
      .limit(opts.limit + 1);
    if (beforePosition !== undefined) {
      query = query.lt("position", beforePosition);
    }
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as MessageRow[];
    hasMore = page.length > opts.limit;
    rows.push(...page.slice(0, opts.limit).reverse());
  } else {
    for (let from = 0; ; from += PAGE_SIZE) {
      let query = client
        .from("messages")
        .select(MESSAGE_COLUMNS)
        .eq("chat_id", chatId)
        .order("position", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (beforePosition !== undefined) {
        query = query.lt("position", beforePosition);
      }
      const { data, error } = await query;
      if (error) throw error;
      const page = (data ?? []) as MessageRow[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }

  return {
    messages: rows.map(toUIMessage),
    interruptedIds: rows
      .filter((r) => r.status === "interrupted")
      .map((r) => r.id),
    nextCursor: hasMore && rows.length > 0 ? rows[0].id : undefined,
  };
}

/**
 * A chat title from its first user message: the text, whitespace collapsed,
 * cut to `TITLE_MAX_LENGTH`. Null when the message has no text.
 */
export function titleFromMessage(message: UIMessage): string | null {
  if (message.role !== "user") return null;
  const text = message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > TITLE_MAX_LENGTH
    ? `${text.slice(0, TITLE_MAX_LENGTH - 1).trimEnd()}…`
    : text;
}

/** Part appended to an interrupted answer when it's shown, so it never reads as complete. */
export const INTERRUPTED_PART_TYPE = "data-interrupted";

/** Add the interrupted marker to the messages saved as partial answers. */
export function markInterrupted(
  messages: UIMessage[],
  interruptedIds: readonly string[],
): UIMessage[] {
  if (interruptedIds.length === 0) return messages;
  const interrupted = new Set(interruptedIds);
  return messages.map((m) =>
    interrupted.has(m.id)
      ? {
          ...m,
          parts: [...m.parts, { type: INTERRUPTED_PART_TYPE, data: {} }],
        }
      : m,
  );
}
