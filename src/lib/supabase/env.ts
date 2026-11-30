/**
 * Supabase project URL and publishable key, read at request time.
 *
 * Deliberately not `NEXT_PUBLIC_`: only server code (proxy, server actions,
 * route handlers) talks to Supabase, so the values never reach the browser.
 */
export function supabaseEnv() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY. See .env.example.",
    );
  }
  return { url, key };
}
