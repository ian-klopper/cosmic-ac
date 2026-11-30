import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireUserId } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * Chat ownership, backed by the `chats` table.
 *
 * Every query here runs as the signed-in user, so row-level security already
 * hides other users' chats; the explicit `user_id` filters are a second check
 * that keeps working if a policy is ever loosened. A chat row must exist
 * before its Trigger.dev session can start, which is also what lets the
 * agent write messages without knowing who the user is.
 */

const chatIdSchema = z.uuid();

/** Whether `value` has the shape of a chat id (so it's safe to query with). */
export function isChatId(value: string) {
  return chatIdSchema.safeParse(value).success;
}

/** The signed-in user's most recently active chat, or null if they have none. */
export async function getLatestChat() {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("id")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id as string } : null;
}

/**
 * Create a chat owned by the signed-in user and return its id. Reuses the
 * user's latest chat when it's still empty, so repeated "New chat" clicks
 * don't pile up blank rows.
 */
export async function createOwnedChat(): Promise<string> {
  const userId = await requireUserId();
  const supabase = await createClient();

  const latest = await getLatestChat();
  if (latest) {
    const { count, error } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("chat_id", latest.id);
    if (error) throw error;
    if (count === 0) return latest.id;
  }

  const id = randomUUID();
  const { error } = await supabase
    .from("chats")
    .insert({ id, user_id: userId });
  if (error) throw error;
  return id;
}

/** Whether the signed-in user owns `chatId`. Throws `UnauthorizedError` when signed out. */
export async function ownsChat(chatId: string) {
  const userId = await requireUserId();
  if (!isChatId(chatId)) return false;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("id")
    .eq("id", chatId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

/** Throw unless a user is signed in and owns `chatId`. */
export async function requireChatOwner(chatId: string) {
  if (!(await ownsChat(chatId))) {
    throw new Error("Not authorized for this chat");
  }
}
