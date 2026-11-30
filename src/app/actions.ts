"use server";

import { auth } from "@trigger.dev/sdk";
import { chat } from "@trigger.dev/sdk/ai";
import { createOwnedChatId, requireChatOwner } from "@/lib/chat-access";
import { CHAT_AGENT_ID } from "@/lib/chat-config";
import type { cosmicChat } from "@/trigger/chat";

const startSession =
  chat.createStartSessionAction<typeof cosmicChat>(CHAT_AGENT_ID);

// Every action re-checks the session itself: a signed-out call throws
// UnauthorizedError, and a call for someone else's chat throws too.

/** Create a new, empty chat owned by the signed-in user. */
export async function createChat() {
  return createOwnedChatId();
}

/** Called by the transport on the first message to create the durable session. */
export async function startChatSession({ chatId }: { chatId: string }) {
  await requireChatOwner(chatId);
  return startSession({ chatId });
}

/** Called by the transport on 401/403 to refresh the session-scoped token. */
export async function mintChatAccessToken(chatId: string) {
  await requireChatOwner(chatId);
  return auth.createPublicToken({
    scopes: {
      read: { sessions: chatId },
      write: { sessions: chatId },
    },
    expirationTime: "1h",
  });
}
