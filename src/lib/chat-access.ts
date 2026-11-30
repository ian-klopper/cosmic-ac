import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { requireUserId } from "@/lib/auth";

/**
 * Chat ownership, keyed on the signed-in Supabase user.
 *
 * Chat ids are prefixed with a hash of the owner's user id, so a user can only
 * start or resume sessions for chats they created, from any device. When chats
 * are saved to a table, check ownership against that table instead.
 */

function ownerPrefix(userId: string) {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}

/** Mint a new chat id owned by the signed-in user. Call from a server action. */
export async function createOwnedChatId() {
  const userId = await requireUserId();
  return `${ownerPrefix(userId)}-${randomUUID()}`;
}

/** Throw unless a user is signed in and owns `chatId`. */
export async function requireChatOwner(chatId: string) {
  const userId = await requireUserId();
  if (!chatId.startsWith(`${ownerPrefix(userId)}-`)) {
    throw new Error("Not authorized for this chat");
  }
}
