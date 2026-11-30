import "server-only";

import { createClient } from "@/lib/supabase/server";

export type CurrentUser = { id: string; email: string | null };

/** Error thrown when a server action is called without a signed-in user. */
export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized: sign in to continue");
    this.name = "UnauthorizedError";
  }
}

/**
 * The signed-in user, or null. Verifies the access token (`getClaims`)
 * rather than trusting the session cookie's contents.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
  };
}

/** The signed-in user's id. Throws `UnauthorizedError` when signed out. */
export async function requireUserId(): Promise<string> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user.id;
}
