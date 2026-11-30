import "server-only";

import { markInterrupted, loadMessages } from "@/lib/transcript-rows";
import { createClient } from "@/lib/supabase/server";
import { requireChatOwner } from "@/lib/chat-access";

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
