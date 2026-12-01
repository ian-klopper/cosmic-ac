import { connection } from "next/server";
import { KeysManager } from "@/components/keys-manager";
import { SignIn } from "@/components/sign-in";
import { getCurrentUser } from "@/lib/auth";
import { logError, toAppError, type AppError } from "@/lib/errors";
import { listProviderKeys } from "@/lib/provider-keys";
import type { KeyStatus } from "@/lib/providers";
import { readSupabaseEnv } from "@/lib/supabase/env";

/**
 * Settings → API keys. Signed-out visitors get sign-in. If the saved keys
 * can't be listed the page still opens, with the error and its Debug info
 * (never an empty list that hides the failure).
 */
export async function KeysGate() {
  await connection();
  if (!readSupabaseEnv()) {
    return (
      <main className="mx-auto max-w-md px-4 py-12 text-center text-sm text-muted">
        Sign-in isn&apos;t configured: set <code>SUPABASE_URL</code> and{" "}
        <code>SUPABASE_PUBLISHABLE_KEY</code>, then redeploy.
      </main>
    );
  }
  const user = await getCurrentUser();
  if (!user) return <SignIn />;

  let keys: KeyStatus[] | null = null;
  let error: AppError | undefined;
  try {
    keys = await listProviderKeys();
  } catch (err) {
    error = toAppError("server.listProviderKeys", err);
    logError(error, err);
  }
  return <KeysManager initialKeys={keys} initialError={error} />;
}
