import "server-only";

import { requireUserId } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  toUsage,
  WEB_SEARCH_TOOL,
  webSearchLimit,
  currentPeriod,
  type ToolUsage,
} from "@/lib/tool-quota";

/**
 * How many free web searches are left this month, read as the signed-in user
 * (RLS lets any signed-in user read the counter; only the agent writes it).
 * A missing row means none used yet. Throws on a database error.
 */
export async function getWebSearchUsage(): Promise<ToolUsage> {
  await requireUserId();
  const supabase = await createClient();
  const now = new Date();
  const { data, error } = await supabase
    .from("tool_usage")
    .select("used")
    .eq("tool", WEB_SEARCH_TOOL)
    .eq("period", currentPeriod(now))
    .maybeSingle();
  if (error) throw error;
  return toUsage(
    WEB_SEARCH_TOOL,
    (data?.used as number | undefined) ?? 0,
    webSearchLimit(),
    now,
  );
}
