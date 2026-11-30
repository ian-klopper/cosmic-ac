/**
 * `callApi` core: run a registry entry (apis.ts) with a TTL cache.
 * Free of the Trigger.dev SDK so tests can run it with a fake `fetch`.
 */
import { API_NAMES, APIS, type ApiName } from "./apis.ts";
import {
  assertPublicUrl,
  readCapped,
  ToolError,
  type LookupFn,
} from "./safety.ts";

export const API_TIMEOUT_MS = 10_000;
const MAX_API_BYTES = 1024 * 1024;
const MAX_CACHE_ENTRIES = 200;

type CacheEntry = { expires: number; value: unknown };
/** Per worker process; one run serves one chat, so this is per-conversation. */
const cache = new Map<string, CacheEntry>();

export function clearApiCache() {
  cache.clear();
}

export type CallApiDeps = {
  fetch?: typeof fetch;
  lookup?: LookupFn;
  now?: () => number;
};

function cacheKey(api: string, params: Record<string, string>) {
  const normalised = Object.keys(params)
    .sort()
    .map((k) => [k.toLowerCase(), params[k].trim().toLowerCase()]);
  return `${api}:${JSON.stringify(normalised)}`;
}

export async function callApiEntry(
  api: ApiName,
  rawParams: Record<string, string>,
  deps: CallApiDeps = {},
): Promise<{ api: ApiName; cached: boolean; data: unknown }> {
  const entry = APIS[api];
  if (!entry) {
    throw new ToolError(
      "unknown_api",
      `Unknown api "${api}". Available: ${API_NAMES.join(", ")}.`,
    );
  }
  const params = Object.fromEntries(
    Object.entries(rawParams).map(([k, v]) => [k, v.trim()]),
  );
  const missing = entry.required.filter((k) => !params[k]);
  if (missing.length > 0) {
    throw new ToolError(
      "invalid_params",
      `Missing param${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Params: ${JSON.stringify(entry.params)}`,
    );
  }

  const now = (deps.now ?? Date.now)();
  const key = cacheKey(api, params);
  const hit = cache.get(key);
  if (hit && hit.expires > now) {
    return { api, cached: true, data: hit.value };
  }
  cache.delete(key);

  const getJson = async (url: URL): Promise<unknown> => {
    if (!entry.hosts.includes(url.hostname)) {
      // A bug in the registry entry, not a model mistake: say so loudly.
      throw new ToolError(
        "host_not_allowed",
        `The "${api}" API tried to contact ${url.hostname}, which is not one of its hosts.`,
      );
    }
    await assertPublicUrl(url.toString(), deps.lookup);
    let response: Response;
    try {
      response = await (deps.fetch ?? fetch)(url, {
        redirect: "error",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: { accept: "application/json" },
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        throw new ToolError(
          "timeout",
          `The ${api} API didn't answer within ${API_TIMEOUT_MS / 1000} seconds.`,
        );
      }
      throw new ToolError(
        "api_failed",
        `Couldn't reach the ${api} API: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after"));
      await response.body?.cancel();
      throw new ToolError(
        "rate_limited",
        `The ${api} API is rate limiting us.`,
        {
          retryAfterSec: Number.isFinite(retry) && retry > 0 ? retry : 60,
        },
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ToolError(
        `api_failed_${response.status}`,
        `The ${api} API answered ${response.status}.`,
      );
    }
    try {
      return JSON.parse(await readCapped(response, MAX_API_BYTES));
    } catch (err) {
      if (err instanceof ToolError) throw err;
      throw new ToolError(
        "bad_response",
        `The ${api} API didn't return valid JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const { url, context } = await entry.build(params, getJson);
  const data = entry.shape(await getJson(url), params, context);

  if (cache.size >= MAX_CACHE_ENTRIES) {
    // Drop the oldest entry (Maps keep insertion order).
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(key, { expires: now + entry.ttlMs, value: data });
  return { api, cached: false, data };
}
