/**
 * `webSearch` core: Tavily search, trimmed to what the model needs.
 * Free of the Trigger.dev SDK so tests can run it with a fake `fetch`.
 */
import { ToolError, truncate } from "./safety.ts";

export const SEARCH_TIMEOUT_MS = 15_000;
export const SNIPPET_CHARS = 500;
const ENDPOINT = "https://api.tavily.com/search";

export type SearchInput = {
  query: string;
  maxResults: number;
  topic: "general" | "news";
};

export type SearchHit = { title: string; url: string; snippet: string };

export async function searchWeb(
  input: SearchInput,
  deps: { apiKey?: string; fetch?: typeof fetch } = {},
): Promise<{ results: SearchHit[] }> {
  const apiKey = deps.apiKey ?? process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new ToolError(
      "missing_config",
      "Web search isn't set up: TAVILY_API_KEY is missing. Set it as a Trigger.dev environment variable (Prod) or in .env.local for dev, then redeploy/restart the agent.",
    );
  }

  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: input.query,
        max_results: input.maxResults,
        topic: input.topic,
        search_depth: "basic",
        include_answer: false,
      }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new ToolError(
        "search_timeout",
        `The search service didn't answer within ${SEARCH_TIMEOUT_MS / 1000} seconds.`,
      );
    }
    throw new ToolError(
      "search_failed",
      `Couldn't reach the search service: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (response.status === 429) {
    const retry = Number(response.headers.get("retry-after"));
    await response.body?.cancel();
    throw new ToolError(
      "rate_limited",
      "The search service is rate limiting us.",
      {
        ...(Number.isFinite(retry) && retry > 0
          ? { retryAfterSec: retry }
          : {}),
      },
    );
  }
  if (!response.ok) {
    // The body explains plan/quota/auth problems; it never contains our key.
    let detail: string;
    try {
      detail = truncate(await response.text(), 300).text;
    } catch (err) {
      detail = `(couldn't read the error body: ${err instanceof Error ? err.message : String(err)})`;
    }
    throw new ToolError(
      `search_failed_${response.status}`,
      `The search service answered ${response.status}${detail ? `: ${detail}` : ""}`,
    );
  }

  const json = (await response.json()) as {
    results?: { title?: unknown; url?: unknown; content?: unknown }[];
  };
  const results = (json.results ?? [])
    .filter((r) => typeof r.url === "string")
    .map((r) => ({
      title: typeof r.title === "string" ? r.title : String(r.url),
      url: r.url as string,
      snippet: truncate(
        typeof r.content === "string" ? r.content : "",
        SNIPPET_CHARS,
      ).text,
    }));
  return { results };
}
