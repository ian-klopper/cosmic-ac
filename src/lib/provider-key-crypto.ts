/**
 * Encrypting users' provider API keys at rest (issue #4, step 2).
 *
 * AES-256-GCM with `PROVIDER_KEY_ENCRYPTION_KEY` (32 random bytes, base64).
 * Chosen over Supabase Vault: no extra dependency, and the same code runs in
 * the Next.js server (to save) and the Trigger.dev agent (to read).
 *
 * The row's owner and provider are bound in as authenticated data, so a
 * ciphertext copied to another user's row or provider fails to decrypt.
 * Stored form: `v1:<iv>:<tag>:<ciphertext>` (base64url parts).
 *
 * Imported by the Trigger.dev agent: no `@/` imports, no `server-only`.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ENV_NAME = "PROVIDER_KEY_ENCRYPTION_KEY";
const VERSION = "v1";

/** The encryption key from the environment. Throws naming the variable if it is missing or malformed. */
export function readEncryptionKey(
  raw: string | undefined = process.env[ENV_NAME],
): Buffer {
  if (!raw) {
    throw new Error(
      `Missing ${ENV_NAME}: set it (32 random bytes, base64: \`openssl rand -base64 32\`) as a Vercel environment variable AND a Trigger.dev environment variable for this environment, then redeploy.`,
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(
      `${ENV_NAME} must be 32 bytes encoded as base64 (got ${key.length} bytes). Generate one with \`openssl rand -base64 32\`.`,
    );
  }
  return key;
}

export type KeyBinding = { userId: string; provider: string };

const aad = (b: KeyBinding) => Buffer.from(`${b.userId}:${b.provider}`);

export function encryptProviderKey(
  plain: string,
  binding: KeyBinding,
  key: Buffer = readEncryptionKey(),
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(binding));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ct]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(":");
}

/** Decrypt a stored key. Throws a generic error on any failure (never includes the ciphertext). */
export function decryptProviderKey(
  stored: string,
  binding: KeyBinding,
  key: Buffer = readEncryptionKey(),
): string {
  const [version, iv, tag, ct] = stored.split(":");
  if (version !== VERSION || !iv || !tag || !ct) {
    throw new Error("Stored provider key has an unknown format");
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(aad(binding));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ct, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch (err) {
    // The underlying message ("Unsupported state or unable to authenticate
    // data") says nothing useful, and the cause is logged by the caller.
    throw new Error(
      `Couldn't decrypt the saved ${binding.provider} key: it was encrypted with a different ${ENV_NAME}, or the row was altered. Add the key again in Settings.`,
      { cause: err },
    );
  }
}

/** The part of a key that may be shown again. */
export function lastFour(key: string): string {
  return key.slice(-4);
}
