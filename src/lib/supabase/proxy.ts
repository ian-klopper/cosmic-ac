import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseEnv } from "./env";

/**
 * Refresh the Supabase session cookie on every request, so Server Components
 * (which can't write cookies) always see a valid access token.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  // Unconfigured deployment: let the page explain instead of failing every
  // request here.
  const env = readSupabaseEnv();
  if (!env) return response;
  const { url, key } = env;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([name, value]) =>
          response.headers.set(name, value),
        );
      },
    },
  });

  // Don't add code between createServerClient and getClaims: getClaims is what
  // refreshes an expired token, and skipping it logs users out at random.
  await supabase.auth.getClaims();

  return response;
}
