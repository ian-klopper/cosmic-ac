/**
 * Keeps recently fetched pages for a few minutes, so reading the next part of
 * a page, or searching it with a different focus, doesn't download and convert
 * it again (and doesn't spend another call on the Jina fallback).
 *
 * In memory, per worker process; one run serves one chat. Stores the extracted
 * text, never the raw HTML.
 */
import { fetchPageContent, type FetchPageDeps } from "./fetch-page.ts";
import type { PageText } from "./page-view.ts";

export const PAGE_TTL_MS = 10 * 60_000;
const MAX_PAGES = 20;

const cache = new Map<string, { expires: number; page: PageText }>();

export function clearPageCache() {
  cache.clear();
}

function keyOf(url: string) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.toString();
  } catch {
    // Not parseable: fetchPageContent will reject it with a proper error; use it as is.
    return url;
  }
}

export async function getPage(
  url: string,
  deps: FetchPageDeps & { now?: () => number } = {},
): Promise<{ page: PageText; cached: boolean }> {
  const now = (deps.now ?? Date.now)();
  const key = keyOf(url);
  const hit = cache.get(key);
  if (hit && hit.expires > now) return { page: hit.page, cached: true };
  cache.delete(key);

  const page = await fetchPageContent(url, deps);
  if (cache.size >= MAX_PAGES) {
    // Drop the oldest entry (Maps keep insertion order).
    cache.delete(cache.keys().next().value as string);
  }
  cache.set(key, { expires: now + PAGE_TTL_MS, page });
  return { page, cached: false };
}
