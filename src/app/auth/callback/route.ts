import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Supabase redirects here after GitHub OAuth or a magic link.
 *
 * - `?code=` (PKCE): OAuth, and magic links from the default email template.
 *   Must be opened in the browser that requested it.
 * - `?token_hash=&type=`: magic links from a template that links here
 *   directly; these work in any browser.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const home = new URL("/", request.url);
  const supabase = await createClient();

  let ok = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) console.error("exchangeCodeForSession failed", error);
    ok = !error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (error) console.error("verifyOtp failed", error);
    ok = !error;
  }

  if (!ok) home.searchParams.set("auth_error", "callback");
  return NextResponse.redirect(home);
}
