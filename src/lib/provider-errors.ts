/**
 * Turning a failed model call into something the user can act on (issue #4).
 *
 * The agent describes the failure with `describeModelError` and sends the
 * result as the stream's error text; the browser reads it back with
 * `parseAgentError`. Nothing here ever includes the user's API key: a
 * rejected-key message uses no provider text at all, and everything else has
 * the key scrubbed out and is cut short.
 *
 * Imported by the Trigger.dev agent: no `@/` imports, no `server-only`.
 */
import { PROVIDER_INFO, isKeyProvider, type KeyProvider } from "./providers.ts";

export type ModelErrorCode =
  | "provider_key_rejected"
  | "provider_key_missing"
  | "provider_rate_limited"
  | "provider_no_access"
  | "provider_model_gone"
  | "provider_error";

export type DescribedError = {
  code: ModelErrorCode;
  /** Plain language, safe to show. */
  message: string;
  provider: KeyProvider;
  retryAfterSec?: number;
};

type Failure = {
  statusCode?: unknown;
  responseHeaders?: unknown;
  message?: unknown;
  code?: unknown;
};

const MAX_PROVIDER_TEXT = 300;

function scrub(text: string, secret: string | undefined): string {
  const cleaned = secret ? text.split(secret).join("[redacted]") : text;
  return cleaned.length > MAX_PROVIDER_TEXT
    ? `${cleaned.slice(0, MAX_PROVIDER_TEXT)}…`
    : cleaned;
}

function header(headers: unknown, name: string): string | undefined {
  if (typeof headers !== "object" || headers === null) return undefined;
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === name && typeof v === "string") return v;
  }
  return undefined;
}

/** Seconds until a rate limit resets, if the provider said. */
function retryAfter(headers: unknown): number | undefined {
  const raw =
    header(headers, "retry-after") ??
    header(headers, "x-ratelimit-reset-requests") ??
    header(headers, "x-ratelimit-reset-tokens");
  if (!raw) return undefined;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  // Groq sends durations like "7m12.5s" or "2h3m".
  const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?$/.exec(raw);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function inWords(sec: number): string {
  if (sec < 90) return `${Math.ceil(sec)} seconds`;
  if (sec < 5400) return `${Math.round(sec / 60)} minutes`;
  return `${Math.round(sec / 3600)} hours`;
}

/** Describe a failed call to `provider`. `apiKey` (if known) is scrubbed from any text kept. */
export function describeModelError(
  provider: KeyProvider,
  err: unknown,
  apiKey?: string,
): DescribedError {
  const label = PROVIDER_INFO[provider].label;
  const f: Failure = typeof err === "object" && err !== null ? err : {};
  const status = typeof f.statusCode === "number" ? f.statusCode : undefined;

  if (status === 401 || status === 403) {
    return {
      code: "provider_key_rejected",
      provider,
      message: `Your ${label} key was rejected (HTTP ${status}). It may have been revoked or expired. Update it in Settings → API keys, or pick another model.`,
    };
  }
  if (status === 429) {
    const sec = retryAfter(f.responseHeaders);
    return {
      code: "provider_rate_limited",
      provider,
      retryAfterSec: sec,
      message: `${label}'s rate limit or daily free cap was hit${sec ? `; it should reset in about ${inWords(sec)}` : ""}. Wait, or switch to another model.`,
    };
  }
  if (status === 402) {
    return {
      code: "provider_no_access",
      provider,
      message: `${label} says this key can't be used for API calls on its current plan (HTTP 402). Check your plan on ${label}, or pick another model.`,
    };
  }
  if (status === 404) {
    return {
      code: "provider_model_gone",
      provider,
      message: `${label} doesn't serve this model any more (HTTP 404). Pick another model.`,
    };
  }
  const raw = typeof f.message === "string" ? f.message : String(err);
  return {
    code: "provider_error",
    provider,
    message: `${label} returned an error${status ? ` (HTTP ${status})` : ""}: ${scrub(raw, apiKey)}`,
  };
}

const TAG = /^\[(provider_[a-z_]+):([a-z]+)\]\s*/;

/** Encode a described error as the text the agent puts on the stream. */
export function encodeAgentError(e: DescribedError): string {
  return `[${e.code}:${e.provider}] ${e.message}`;
}

/**
 * Read an agent error back in the browser: the plain message, plus the
 * provider and code when the agent tagged it (so the UI can offer a button to
 * update that provider's key).
 */
export function parseAgentError(text: string): {
  message: string;
  code?: ModelErrorCode;
  provider?: KeyProvider;
} {
  const m = TAG.exec(text);
  if (!m || !isKeyProvider(m[2])) return { message: text };
  return {
    message: text.slice(m[0].length),
    code: m[1] as ModelErrorCode,
    provider: m[2],
  };
}
