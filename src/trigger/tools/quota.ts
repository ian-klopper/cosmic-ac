/**
 * Counting and enforcing the free web-search allowance (the count is in
 * Postgres: supabase/migrations/..._tool_usage.sql).
 *
 * The database calls are injected so the logic can be tested without one.
 * Fail closed: if the count can't be read or claimed, the search is refused
 * (with a visible error) rather than risk spending past the free tier.
 */
import {
  currentPeriod,
  toUsage,
  WEB_SEARCH_TOOL,
  webSearchLimit,
  type ToolUsage,
} from "../../lib/tool-quota.ts";
import { ToolError } from "./safety.ts";

export type Claim = { allowed: boolean; usage: ToolUsage };

export type QuotaStore = {
  /** Atomically count one use if under the limit. */
  claim(
    tool: string,
    period: string,
    limit: number,
  ): Promise<{ allowed: boolean; used: number }>;
  /** Current count, without counting. */
  read(tool: string, period: string): Promise<number>;
};

export async function readWebSearchUsage(
  store: QuotaStore,
  now: Date = new Date(),
): Promise<ToolUsage> {
  const used = await store.read(WEB_SEARCH_TOOL, currentPeriod(now));
  return toUsage(WEB_SEARCH_TOOL, used, webSearchLimit(), now);
}

/**
 * Run a search only if a free use can be claimed. Throws `ToolError`
 * `quota_exhausted` when none are left and `quota_unavailable` when the count
 * can't be reached. Adds how many are left to the result so the model can keep
 * track within a single answer.
 */
export async function searchWithinQuota<T extends object>(
  store: QuotaStore,
  search: () => Promise<T>,
  now: Date = new Date(),
): Promise<T & { freeSearchesLeft: number }> {
  const limit = webSearchLimit();
  let claim: { allowed: boolean; used: number };
  try {
    claim = await store.claim(WEB_SEARCH_TOOL, currentPeriod(now), limit);
  } catch (err) {
    throw new ToolError(
      "quota_unavailable",
      `Couldn't check the free web-search allowance, so no search was made: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const usage = toUsage(WEB_SEARCH_TOOL, claim.used, limit, now);
  if (!claim.allowed) {
    throw new ToolError(
      "quota_exhausted",
      `The free web searches for this month are used up (${usage.used} of ${usage.limit}). They reset on ${usage.resetsOn} (UTC).`,
      { resetsOn: usage.resetsOn },
    );
  }
  return { ...(await search()), freeSearchesLeft: usage.remaining };
}
