/**
 * Free-tier accounting for the agent's paid-by-the-call tools (today: Tavily
 * web search). Shared by the agent (which counts and enforces) and the web app
 * (which only shows how many are left), so it holds pure logic and imports
 * nothing but types.
 *
 * The allowance is per calendar month (UTC) and global: Tavily's free tier is
 * per account, not per user. The count lives in Postgres (`tool_usage`).
 */
import type { ModelMessage } from "ai";

/** Name the count is stored under. */
export const WEB_SEARCH_TOOL = "webSearch";
/** Tavily's free tier. */
export const DEFAULT_WEB_SEARCH_MONTHLY_LIMIT = 1000;
/** At or below this share of the allowance, the agent is told to be frugal. */
export const LOW_SHARE = 0.1;

export type ToolUsage = {
  tool: string;
  /** Calendar month, UTC: "2026-11". */
  period: string;
  used: number;
  limit: number;
  remaining: number;
  /** ISO date the count starts again. */
  resetsOn: string;
};

/** "2026-11" for the month containing `now` (UTC). */
export function currentPeriod(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/** First day of the next month (UTC) as "2026-12-01". */
export function nextResetDate(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
}

/**
 * The monthly search allowance: `WEB_SEARCH_MONTHLY_LIMIT` or Tavily's free
 * 1,000. A set-but-invalid value throws, naming the variable, rather than
 * silently falling back to a limit nobody chose. The agent and the web app
 * each read their own environment, so set it in both or leave it unset.
 */
export function webSearchLimit(
  raw: string | undefined = process.env.WEB_SEARCH_MONTHLY_LIMIT,
): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_WEB_SEARCH_MONTHLY_LIMIT;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `WEB_SEARCH_MONTHLY_LIMIT must be a whole number of 0 or more, got "${raw}". Set it as an environment variable in Trigger.dev (agent) and Vercel (web app), or remove it to use the default of ${DEFAULT_WEB_SEARCH_MONTHLY_LIMIT}.`,
    );
  }
  return n;
}

export function toUsage(
  tool: string,
  used: number,
  limit: number,
  now: Date = new Date(),
): ToolUsage {
  return {
    tool,
    period: currentPeriod(now),
    used,
    limit,
    remaining: Math.max(0, limit - used),
    resetsOn: nextResetDate(now),
  };
}

/** True when the allowance is nearly or fully spent. */
export function isLow(usage: ToolUsage): boolean {
  return usage.remaining <= Math.ceil(usage.limit * LOW_SHARE);
}

/**
 * The hidden note the agent reads each turn: the facts only (how many are
 * left and when they reset). How to behave about it is in the system prompt.
 * `null` means the count could not be read.
 */
export function describeBudget(usage: ToolUsage | null): string {
  const lines = usage
    ? [
        `Free web searches left this month: ${usage.remaining} of ${usage.limit} (resets ${usage.resetsOn}, UTC).`,
        usage.remaining === 0
          ? "None left: webSearch will refuse until the reset."
          : isLow(usage)
            ? "Status: LOW."
            : "Status: plenty.",
      ]
    : [
        "Free web searches left this month: UNKNOWN (the count could not be read).",
        "webSearch will refuse until that is fixed.",
      ];
  return `<tool_budget>\n${lines.join("\n")}\n</tool_budget>`;
}

/**
 * Add the budget note to the model's copy of the newest user message. Earlier
 * messages are left alone: the number only matters now. Neither input is
 * changed, and the UI messages never see it.
 */
export function withToolBudget(
  messages: ModelMessage[],
  usage: ToolUsage | null,
): ModelMessage[] {
  const last = messages.findLastIndex((m) => m.role === "user");
  if (last === -1) return messages;
  const message = messages[last];
  if (message.role !== "user") return messages;
  const block = {
    type: "text" as const,
    text: describeBudget(usage),
  };
  const content =
    typeof message.content === "string"
      ? [block, { type: "text" as const, text: message.content }]
      : [block, ...message.content];
  return messages.map((m, i) => (i === last ? { ...message, content } : m));
}
