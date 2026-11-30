import { supabase } from "../supabase.ts";
import type { QuotaStore } from "./quota.ts";

/** The real store: Postgres through the worker's secret-key client. */
export const postgresQuotaStore: QuotaStore = {
  async claim(tool, period, limit) {
    const { data, error } = await supabase().rpc("claim_tool_use", {
      p_tool: tool,
      p_period: period,
      p_limit: limit,
    });
    if (error) throw error;
    const result = data as { allowed?: unknown; used?: unknown } | null;
    if (
      typeof result?.allowed !== "boolean" ||
      typeof result.used !== "number"
    ) {
      throw new Error(
        `claim_tool_use returned an unexpected result: ${JSON.stringify(data)}`,
      );
    }
    return { allowed: result.allowed, used: result.used };
  },

  async read(tool, period) {
    const { data, error } = await supabase()
      .from("tool_usage")
      .select("used")
      .eq("tool", tool)
      .eq("period", period)
      .maybeSingle();
    if (error) throw error;
    return (data?.used as number | undefined) ?? 0;
  },
};
