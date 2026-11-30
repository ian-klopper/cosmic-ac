"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type EmailSignInState =
  | { status: "idle" }
  | { status: "sent"; email: string }
  | { status: "error"; message: string };

/** Where Supabase sends the browser back to after OAuth or a magic link. */
async function callbackUrl() {
  const h = await headers();
  const origin =
    h.get("origin") ??
    `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return `${origin}/auth/callback`;
}

/** Email a magic sign-in link. */
export async function signInWithEmail(
  _prev: EmailSignInState,
  formData: FormData,
): Promise<EmailSignInState> {
  const parsed = z
    .email()
    .safeParse(String(formData.get("email") ?? "").trim());
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email address." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { emailRedirectTo: await callbackUrl() },
  });
  if (error) {
    console.error("signInWithOtp failed", error);
    return {
      status: "error",
      message:
        error.status === 429
          ? "Too many sign-in emails. Wait a minute and try again."
          : "Couldn't send the sign-in link. Please try again.",
    };
  }
  return { status: "sent", email: parsed.data };
}

/** Start GitHub OAuth: redirects the browser to GitHub via Supabase. */
export async function signInWithGitHub() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: await callbackUrl() },
  });
  if (error || !data.url) {
    console.error("signInWithOAuth failed", error);
    redirect("/?auth_error=oauth");
  }
  redirect(data.url);
}

/**
 * Sign out of this device only. The `local` scope clears the session cookies
 * before calling Supabase, so a network failure can't leave the user signed in.
 */
export async function signOut() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error("signOut failed to revoke the refresh token", error);
  redirect("/");
}
