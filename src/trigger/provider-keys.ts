import { decryptProviderKey } from "../lib/provider-key-crypto";
import { PROVIDER_INFO, type KeyProvider } from "../lib/providers";
import { supabase } from "./supabase";

/** The chat's owner has no key saved for this provider (or the chat has no owner). */
export class ProviderKeyMissingError extends Error {
  readonly code = "provider_key_missing";
  readonly provider: KeyProvider;
  constructor(provider: KeyProvider) {
    super(
      `No ${PROVIDER_INFO[provider].label} key is saved. Add your ${PROVIDER_INFO[provider].label} key in Settings → API keys, then send your message again.`,
    );
    this.name = "ProviderKeyMissingError";
    this.provider = provider;
  }
}

/**
 * The decrypted key the chat's owner saved for `provider`. Read with the
 * secret key by the chat's `user_id`, held in memory for the turn, and never
 * put in `clientData`, message metadata, the transcript, logs or run payloads.
 */
export async function readProviderKey(
  chatId: string,
  provider: KeyProvider,
): Promise<string> {
  const db = supabase();
  const { data: chat, error: chatError } = await db
    .from("chats")
    .select("user_id")
    .eq("id", chatId)
    .maybeSingle();
  if (chatError) throw chatError;
  if (!chat) throw new Error(`Chat ${chatId} not found`);
  const userId = chat.user_id as string;

  const { data, error } = await db
    .from("provider_keys")
    .select("ciphertext")
    .eq("user_id", userId)
    .eq("provider", provider)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new ProviderKeyMissingError(provider);
  return decryptProviderKey(data.ciphertext as string, { userId, provider });
}
