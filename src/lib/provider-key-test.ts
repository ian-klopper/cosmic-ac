/**
 * "Save and test": one cheap, read-only call that proves a key works before it
 * is stored (issue #4). Classifies the answer so the UI can say what's wrong.
 *
 * The key is only ever sent as a header, never put in a URL, and every message
 * built here is scrubbed of it, so it can't reach an error, a log or Debug info.
 */
import { PROVIDER_INFO, type KeyProvider } from "./providers.ts";

export type KeyTestCode =
  "invalid_key" | "rate_limited" | "provider_unreachable" | "provider_error";

/** A failed key test. `code` drives the UI; the message names the provider. */
export class KeyTestError extends Error {
  readonly code: KeyTestCode;
  readonly retryAfterSec?: number;
  constructor(code: KeyTestCode, message: string, retryAfterSec?: number) {
    super(message);
    this.name = "KeyTestError";
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

/** Remove every occurrence of `secret` from `text`. */
export function redactSecret(text: string, secret: string): string {
  return secret ? text.split(secret).join("[redacted]") : text;
}

export async function testProviderKey(
  provider: KeyProvider,
  key: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 10_000,
): Promise<void> {
  const { label, test } = PROVIDER_INFO[provider];
  const headers: Record<string, string> =
    test.header === "authorization"
      ? { authorization: `Bearer ${key}` }
      : { [test.header]: key };

  let res: Response;
  try {
    res = await fetchImpl(test.url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = redactSecret(
      err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      key,
    );
    throw new KeyTestError(
      "provider_unreachable",
      `Couldn't reach ${label} to test the key (${reason}). Nothing was saved. Try again in a moment.`,
    );
  }

  if (res.ok) return;
  // Drain the body so the connection is freed; its text is never shown.
  await res.body?.cancel();

  if (res.status === 401 || res.status === 403) {
    throw new KeyTestError(
      "invalid_key",
      `${label} rejected this key (HTTP ${res.status}). Check that you copied the whole key and that it's active. Nothing was saved.`,
    );
  }
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after"));
    const retryAfterSec =
      Number.isFinite(retry) && retry > 0 ? retry : undefined;
    throw new KeyTestError(
      "rate_limited",
      `${label} is rate limiting this key right now${retryAfterSec ? ` (try again in about ${Math.ceil(retryAfterSec)}s)` : ""}. Nothing was saved.`,
      retryAfterSec,
    );
  }
  throw new KeyTestError(
    "provider_error",
    `${label} answered the key test with HTTP ${res.status}. Nothing was saved.`,
  );
}
