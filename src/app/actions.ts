"use server";

import { auth } from "@trigger.dev/sdk";
import { chat } from "@trigger.dev/sdk/ai";
import { createOwnedChat, requireChatOwner } from "@/lib/chat-access";
import { CHAT_AGENT_ID } from "@/lib/chat-config";
import { loadChatPlan, saveChatPlan, type SavedPlan } from "@/lib/chat-plan";
import { deleteOwnedChat, listChats, renameOwnedChat } from "@/lib/chat-store";
import { guarded, logged } from "@/lib/guarded";
import { getWebSearchUsage } from "@/lib/tool-usage";
import type { cosmicChat } from "@/trigger/chat";

const startSession =
  chat.createStartSessionAction<typeof cosmicChat>(CHAT_AGENT_ID);

// Every action re-checks the session itself: a signed-out call fails with
// UnauthorizedError, and a call for someone else's chat fails too.
//
// The actions the UI calls return an `ActionResult` (see `guarded`) so a
// failure reaches the user with debug info instead of a redacted error. The two
// the Trigger.dev transport calls must throw, so they use `logged`.

/** Create a new, empty chat owned by the signed-in user. */
export async function createChat() {
  return guarded("server.createChat", () => createOwnedChat());
}

/** The signed-in user's saved chats, newest first, for the sidebar. */
export async function listMyChats() {
  return guarded("server.listChats", () => listChats());
}

/** Free web searches left this month, for the line under the composer. */
export async function getSearchUsage() {
  return guarded("server.getSearchUsage", () => getWebSearchUsage());
}

/** Rename one of the signed-in user's chats. */
export async function renameChat(chatId: string, title: string) {
  return guarded("server.renameChat", () => renameOwnedChat(chatId, title));
}

/** Delete one of the signed-in user's chats and its messages. */
export async function deleteChat(chatId: string) {
  return guarded("server.deleteChat", () => deleteOwnedChat(chatId));
}

/** Load a chat's plan (the canvas's "try again" after a failed load). */
export async function loadPlan(chatId: string) {
  return guarded("server.loadPlan", () => loadChatPlan(chatId));
}

/** Autosave a chat's plan (Planning Mode). */
export async function savePlan(chatId: string, plan: SavedPlan) {
  return guarded("server.savePlan", () => saveChatPlan(chatId, plan));
}

/** Called by the transport on the first message to create the durable session. */
export async function startChatSession({ chatId }: { chatId: string }) {
  return logged("server.startChatSession", async () => {
    await requireChatOwner(chatId);
    return startSession({ chatId });
  });
}

/** Called by the transport on 401/403 to refresh the session-scoped token. */
export async function mintChatAccessToken(chatId: string) {
  return logged("server.mintChatAccessToken", async () => {
    await requireChatOwner(chatId);
    return auth.createPublicToken({
      scopes: {
        read: { sessions: chatId },
        write: { sessions: chatId },
      },
      expirationTime: "1h",
    });
  });
}
