import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { cookies } from "next/headers";

/**
 * Temporary chat ownership until real auth exists.
 *
 * Each browser gets an anonymous visitor id in an httpOnly cookie. Chat ids
 * are prefixed with a hash of that id, so a browser can only start or resume
 * sessions for chats it created. Replace this with your auth provider's user
 * id (and a chats table) when you add accounts.
 */

const VISITOR_COOKIE = "cosmic_visitor";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function ownerPrefix(visitorId: string) {
  return createHash("sha256").update(visitorId).digest("hex").slice(0, 16);
}

async function getOrCreateVisitorId() {
  const store = await cookies();
  const existing = store.get(VISITOR_COOKIE)?.value;
  if (existing) return existing;

  const visitorId = randomUUID();
  store.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
  return visitorId;
}

/** Mint a new chat id owned by the current visitor. Call from a server action. */
export async function createOwnedChatId() {
  const visitorId = await getOrCreateVisitorId();
  return `${ownerPrefix(visitorId)}-${randomUUID()}`;
}

/** Throw unless the current visitor owns `chatId`. */
export async function requireChatOwner(chatId: string) {
  const visitorId = (await cookies()).get(VISITOR_COOKIE)?.value;
  if (!visitorId || !chatId.startsWith(`${ownerPrefix(visitorId)}-`)) {
    throw new Error("Not authorized for this chat");
  }
}
