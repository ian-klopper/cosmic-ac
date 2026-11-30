import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * The Supabase client the Trigger.dev worker uses, with the secret key (it
 * bypasses RLS). Only the agent's own code may use it: it never decides whose
 * data it touches, see transcript-storage.ts and tools/quota.ts.
 */
let client: SupabaseClient | undefined;

export function supabase() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  const missing = [
    !url && "SUPABASE_URL",
    !key && "SUPABASE_SECRET_KEY",
  ].filter(Boolean);
  if (!url || !key) {
    throw new Error(
      `Missing ${missing.join(" and ")}: set ${missing.length > 1 ? "them" : "it"} as Trigger.dev environment variable${missing.length > 1 ? "s" : ""} for this environment, then deploy the agent.`,
    );
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
