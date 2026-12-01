import "server-only";

import { requireUserId } from "@/lib/auth";
import { encryptProviderKey, lastFour } from "@/lib/provider-key-crypto";
import { testProviderKey } from "@/lib/provider-key-test";
import {
  KEY_PROVIDERS,
  PROVIDER_INFO,
  isKeyProvider,
  type KeyProvider,
  type KeyStatus,
} from "@/lib/providers";
import { createClient } from "@/lib/supabase/server";

/** Longest key we accept; real keys are well under 200 characters. */
const KEY_MAX_LENGTH = 512;
const KEY_MIN_LENGTH = 8;

function assertProvider(provider: string): asserts provider is KeyProvider {
  if (!isKeyProvider(provider)) {
    throw new Error(
      `Unknown provider ${JSON.stringify(provider.slice(0, 40))}. Expected one of ${KEY_PROVIDERS.join(", ")}.`,
    );
  }
}

/**
 * Which providers the signed-in user has a key for: provider, last four and
 * date only. Lists the readable columns by name, because the browser role
 * can't select `ciphertext` (and `select *` would be refused).
 */
export async function listProviderKeys(): Promise<KeyStatus[]> {
  const userId = await requireUserId();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("provider_keys")
    .select("provider, last4, updated_at")
    .eq("user_id", userId);
  if (error) throw error;
  const saved = new Map(
    (data ?? []).map((row) => [row.provider as string, row]),
  );
  return KEY_PROVIDERS.map((provider) => {
    const row = saved.get(provider);
    return {
      provider,
      last4: row ? (row.last4 as string) : null,
      updatedAt: row ? (row.updated_at as string) : null,
    };
  });
}

/**
 * Test the key against the provider, and only if it works, encrypt and save
 * it for the signed-in user. A rejected, rate-limited or unreachable provider
 * throws a `KeyTestError` (with a plain-language message) and saves nothing.
 */
export async function saveProviderKey(
  provider: string,
  rawKey: string,
): Promise<KeyStatus> {
  const userId = await requireUserId();
  assertProvider(provider);
  const key = rawKey.trim();
  if (
    key.length < KEY_MIN_LENGTH ||
    key.length > KEY_MAX_LENGTH ||
    /\s/.test(key)
  ) {
    throw new Error(
      `That doesn't look like a ${PROVIDER_INFO[provider].label} key (it should be one string, ${KEY_MIN_LENGTH}–${KEY_MAX_LENGTH} characters, with no spaces). Nothing was saved.`,
    );
  }

  await testProviderKey(provider, key);

  const ciphertext = encryptProviderKey(key, { userId, provider });
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_provider_key", {
    p_provider: provider,
    p_ciphertext: ciphertext,
    p_last4: lastFour(key),
  });
  if (error) throw error;
  const status = (await listProviderKeys()).find(
    (s) => s.provider === provider,
  );
  if (!status?.last4)
    throw new Error("The key was saved but could not be read back");
  return status;
}

/** Delete the signed-in user's key for a provider. */
export async function removeProviderKey(provider: string): Promise<KeyStatus> {
  const userId = await requireUserId();
  assertProvider(provider);
  const supabase = await createClient();
  const { error } = await supabase
    .from("provider_keys")
    .delete()
    .eq("user_id", userId)
    .eq("provider", provider);
  if (error) throw error;
  return { provider, last4: null, updatedAt: null };
}
