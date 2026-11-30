/**
 * `fetchPage` core: fetch a URL safely and turn it into Markdown.
 *
 * Kept free of the Trigger.dev SDK (the tool wrapper in tools.ts does the
 * logging) so tests can run it with a fake `fetch` and DNS.
 */
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import {
  assertPublicUrl,
  readCapped,
  ToolError,
  truncate,
  type LookupFn,
} from "./safety.ts";

export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_OUTPUT_CHARS = 10_000;
export const MAX_REDIRECTS = 3;
/** Below this much extracted text the page is probably rendered by JavaScript. */
export const MIN_USEFUL_CHARS = 500;

export type FetchPageResult = {
  url: string;
  title: string | null;
  markdown: string;
  truncated: boolean;
  /** `jina` when the page needed a hosted reader because it renders with JavaScript. */
  source: "direct" | "jina";
  /** Something the model should know, e.g. the page had little text. */
  note?: string;
};

export type FetchPageDeps = {
  fetch?: typeof fetch;
  lookup?: LookupFn;
  /** Optional; raises Jina's rate limit. Never logged or returned. */
  jinaKey?: string;
  /** Overall time limit in ms (default 10 s); a parameter so tests needn't wait. */
  timeoutMs?: number;
  /** Called when something went wrong but the call still produced a result. */
  onWarning?: (message: string, detail?: Record<string, unknown>) => void;
};

const USER_AGENT =
  "Mozilla/5.0 (compatible; CosmicBot/1.0; +https://github.com/ian-klopper/cosmic-ac)";

/**
 * GET `rawUrl`, following at most `MAX_REDIRECTS` redirects by hand so that
 * every hop is checked by `assertPublicUrl` (a public page can redirect to an
 * internal address). The timeout covers the whole call, redirects included.
 */
async function getWithSafeRedirects(
  rawUrl: string,
  deps: FetchPageDeps,
  signal: AbortSignal,
): Promise<{ response: Response; url: URL }> {
  const doFetch = deps.fetch ?? fetch;
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicUrl(current, deps.lookup);
    const response = await doFetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) {
        throw new ToolError(
          "fetch_failed_redirect",
          `The server answered ${response.status} without a Location.`,
        );
      }
      current = new URL(location, url).toString();
      continue;
    }
    return { response, url };
  }
  throw new ToolError(
    "too_many_redirects",
    `The page redirected more than ${MAX_REDIRECTS} times.`,
  );
}

/** HTML to Markdown: main article if Readability finds one, else the whole body. */
export function htmlToMarkdown(
  html: string,
  baseUrl: string,
): { title: string | null; markdown: string } {
  const { document } = parseHTML(html);
  // Make relative links absolute in the output.
  if (document.head && !document.querySelector("base")) {
    const base = document.createElement("base");
    base.setAttribute("href", baseUrl);
    document.head.prepend(base);
  }
  const title = document.title?.trim() || null;

  const article = new Readability(document as unknown as Document, {
    charThreshold: 100,
  }).parse();
  const contentHtml = article?.content ?? document.body?.innerHTML ?? "";

  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });
  turndown.remove(["script", "style", "noscript", "iframe", "img"]);
  turndown.remove((node) => node.nodeName.toLowerCase() === "svg");
  const markdown = turndown
    .turndown(contentHtml)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title: article?.title?.trim() || title, markdown };
}

async function readViaJina(
  url: string,
  deps: FetchPageDeps,
  signal: AbortSignal,
): Promise<string> {
  const doFetch = deps.fetch ?? fetch;
  const response = await doFetch(`https://r.jina.ai/${url}`, {
    signal,
    headers: {
      accept: "text/plain",
      ...(deps.jinaKey ? { authorization: `Bearer ${deps.jinaKey}` } : {}),
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ToolError(
      response.status === 429
        ? "rate_limited"
        : `reader_failed_${response.status}`,
      `The fallback reader answered ${response.status}.`,
    );
  }
  return (await readCapped(response, MAX_BODY_BYTES)).trim();
}

export async function fetchPageContent(
  rawUrl: string,
  deps: FetchPageDeps = {},
): Promise<FetchPageResult> {
  const timeoutMs = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const { response, url } = await getWithSafeRedirects(rawUrl, deps, signal);
    if (!response.ok) {
      await response.body?.cancel();
      throw new ToolError(
        `fetch_failed_${response.status}`,
        `The server answered ${response.status} ${response.statusText}.`.trim(),
      );
    }

    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    const isHtml = type === "" || /html|xml/.test(type);
    const isText = /^text\/|json|markdown/.test(type);
    if (!isHtml && !isText) {
      await response.body?.cancel();
      throw new ToolError(
        "unsupported_content_type",
        `Can't read "${type.split(";")[0]}" content, only web pages and text.`,
      );
    }

    const body = await readCapped(response, MAX_BODY_BYTES);
    const extracted =
      isHtml && !type.startsWith("text/plain")
        ? htmlToMarkdown(body, url.toString())
        : { title: null, markdown: body.trim() };
    const { title } = extracted;
    let { markdown } = extracted;
    let source: FetchPageResult["source"] = "direct";
    let note: string | undefined;

    // Little text usually means a page that builds itself with JavaScript.
    if (markdown.length < MIN_USEFUL_CHARS && isHtml) {
      try {
        const viaJina = await readViaJina(url.toString(), deps, signal);
        if (viaJina.length > markdown.length) {
          markdown = viaJina;
          source = "jina";
        }
      } catch (err) {
        // The page itself was fetched fine; report the reader failure, return what we have.
        const message = err instanceof Error ? err.message : String(err);
        deps.onWarning?.("Jina Reader fallback failed", {
          url: url.toString(),
          message,
        });
        note = `The page had little text and the fallback reader failed (${message}).`;
      }
    }

    if (!markdown) {
      throw new ToolError(
        "empty_page",
        "The page had no readable text (it may need JavaScript or a login).",
      );
    }
    const cut = truncate(markdown, MAX_OUTPUT_CHARS);
    return {
      url: url.toString(),
      title,
      markdown: cut.text,
      truncated: cut.truncated,
      source,
      ...(note ? { note } : {}),
    };
  } catch (err) {
    if (err instanceof ToolError) throw err;
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new ToolError(
        "timeout",
        `The page didn't answer within ${timeoutMs / 1000} seconds.`,
      );
    }
    throw new ToolError(
      "fetch_failed",
      `Couldn't fetch the page: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
