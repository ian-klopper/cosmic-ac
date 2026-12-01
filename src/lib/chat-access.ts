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

/**
 * The signed-in user's most recently active chat that has been used (it has a
 * title, which the agent sets when it saves the first message), or null.
 */
export async function getLatestChat() {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("id")
    .eq("user_id", userId)
    .not("title", "is", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? { id: data.id as string } : null;
}

/**
 * The choice a brand-new chat starts from: the one saved on the user's most
 * recently active chat that has been used (it has a title). Null when they
 * have no such chat or it never saved a choice, which means the default.
 */
export async function getLastChoice(): Promise<{
  model: string | null;
  effort: string | null;
} | null> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("model, effort")
    .eq("user_id", userId)
    .not("title", "is", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data
    ? {
        model: (data.model as string | null) ?? null,
        effort: (data.effort as string | null) ?? null,
      }
    : null;
}

/**
 * Create a chat owned by the signed-in user and return its id.
 *
 * Always a new chat, never a reused blank one: a chat whose agent session has
 * started stays pinned to the agent version it started on, and "blank" can't
 * tell whether a session exists, so reusing it could hand back a session
 * running old code. Blank chats aren't listed in the sidebar, so extra rows
 * are invisible.
 */
export async function createOwnedChat(): Promise<string> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const id = randomUUID();
  // A new chat starts on the user's last choice of model and effort.
  const last = await getLastChoice();
  const { error } = await supabase.from("chats").insert({
    id,
    user_id: userId,
    ...(last?.model ? { model: last.model, effort: last.effort } : {}),
  });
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
