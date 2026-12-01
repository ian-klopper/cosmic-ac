import "server-only";

import { sessions } from "@trigger.dev/sdk";
import { z } from "zod";
import { requireUserId } from "@/lib/auth";
import { requireChatOwner } from "@/lib/chat-access";
import { logError, toAppError, type AppError } from "@/lib/errors";
import { resolveModel, resolveSaved, type SavedChoice } from "@/lib/models";
import { createClient } from "@/lib/supabase/server";
import {
  loadMessages,
  markInterrupted,
  TITLE_MAX_LENGTH,
} from "@/lib/transcript-rows";

/** A chat as the sidebar lists it. */
export type ChatSummary = { id: string; title: string };

/**
 * A saved chat's messages, ready for `useChat`. Throws unless the signed-in
 * user owns the chat. Answers cut short by an error or a stop carry an
 * "interrupted" marker part so they never read as complete.
 */
export async function loadChatMessages(chatId: string) {
  await requireChatOwner(chatId);
  const supabase = await createClient();
  const { messages, interruptedIds } = await loadMessages(supabase, chatId);
  return markInterrupted(messages, interruptedIds);
}

/**
 * The signed-in user's chats that have a title (so at least one message),
 * most recently active first. An empty, brand-new chat isn't listed.
 */
export async function listChats(): Promise<ChatSummary[]> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("id, title")
    .eq("user_id", userId)
    .not("title", "is", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((c) => ({
    id: c.id as string,
    title: c.title as string,
  }));
}

const titleSchema = z.string().trim().min(1).max(TITLE_MAX_LENGTH);

/** Rename a chat the signed-in user owns. Returns the saved title. */
export async function renameOwnedChat(chatId: string, title: string) {
  const userId = await requireUserId();
  await requireChatOwner(chatId);
  const parsed = titleSchema.safeParse(title);
  if (!parsed.success) {
    throw new Error(`Title must be 1–${TITLE_MAX_LENGTH} characters`);
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .update({ title: parsed.data })
    .eq("id", chatId)
    .eq("user_id", userId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Chat not found");
  return parsed.data;
}

/**
 * Delete a chat the signed-in user owns, with its messages. The delete itself
 * either succeeds or throws. Closing the chat's Trigger.dev session afterwards
 * is best effort, but its failure is returned (and logged), never swallowed.
 */
export async function deleteOwnedChat(
  chatId: string,
): Promise<{ sessionCloseError?: AppError }> {
  const userId = await requireUserId();
  await requireChatOwner(chatId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .delete()
    .eq("id", chatId)
    .eq("user_id", userId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Chat not found");

  // Stop the chat's agent session from taking more turns. The chat is already
  // gone and nobody can mint a token for it, so this isn't fatal.
  try {
    await sessions.close(chatId, { reason: "chat deleted" });
    return {};
  } catch (err) {
    const sessionCloseError = toAppError("server.closeSession", err);
    logError(sessionCloseError, err);
    return { sessionCloseError };
  }
}

/**
 * The model and effort a chat opens on. A saved model that has since been
 * removed from the registry comes back as the default plus a `warning` naming
 * it. Throws unless the signed-in user owns the chat.
 */
export async function getChatChoice(chatId: string): Promise<SavedChoice> {
  const userId = await requireUserId();
  await requireChatOwner(chatId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("model, effort")
    .eq("id", chatId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Chat not found");
  return resolveSaved(data);
}

/**
 * Save the model and effort for a chat the signed-in user owns. Validated
 * against the registry (an unknown id throws, naming it); an effort the model
 * doesn't support is clamped. Returns what was actually saved.
 */
export async function setOwnedChatModel(
  chatId: string,
  modelId: string,
  effort: string | null,
): Promise<SavedChoice> {
  const userId = await requireUserId();
  await requireChatOwner(chatId);
  const resolved = resolveModel({ modelId, effort: effort ?? undefined });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .update({ model: resolved.model.id, effort: resolved.effort })
    .eq("id", chatId)
    .eq("user_id", userId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Chat not found");
  return { modelId: resolved.model.id, effort: resolved.effort };
}
