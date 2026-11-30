/**
 * Decide which part of a fetched page the model sees (the `fetchPage` tool).
 *
 * Reading a whole page is wasteful, so the agent chooses: the start (default),
 * a later window (`offset`), a bigger window (`maxChars`, up to a hard cap), or
 * only the sections that match some keywords (`focus`). Every answer says how
 * long the page is and, for a window, where to continue, and long pages come
 * with an outline of their headings so the agent can jump to the part it wants.
 *
 * Pure functions, free of the Trigger.dev SDK, so tests can run them directly.
 */
import { ToolError } from "./safety.ts";

export const MIN_CHARS = 500;
export const DEFAULT_CHARS = 6_000;
/** Most the agent can ask for in one read (about 10k tokens). */
export const MAX_CHARS = 40_000;
const MAX_OUTLINE = 40;
/** Chunk sizes used when searching a page for a focus. */
const CHUNK_MIN = 400;
const CHUNK_MAX = 1_200;

export type PageText = {
  url: string;
  title: string | null;
  markdown: string;
  source: "direct" | "jina";
  note?: string;
  /** True if the stored text was already cut for being enormous. */
  clipped?: boolean;
};

export type OutlineEntry = {
  heading: string;
  level: number;
  /** Character position to pass as `offset` to start reading here. */
  offset: number;
  /** Characters in this section, up to the next heading. */
  chars: number;
};

export type PageView = {
  url: string;
  title: string | null;
  source: "direct" | "jina";
  note?: string;
  /** Length of the whole page's text, in characters. */
  totalChars: number;
  /** The text. With `focus`, the matching sections in page order. */
  content: string;
  /** The window shown (absent with `focus`, whose sections come from all over). */
  range?: { start: number; end: number };
  /** Where to continue reading, or null at the end of the page. */
  nextOffset: number | null;
  /** True if there is more of the page (or more matches) than was returned. */
  truncated: boolean;
  /** Headings with positions; included when the page is longer than what was shown. */
  outline?: OutlineEntry[];
  focus?: { query: string; sectionsReturned: number; matched: boolean };
};

export type ViewOptions = {
  maxChars?: number;
  offset?: number;
  focus?: string;
};

/** Headings in the page with where they start and how long each section is. */
export function outlineOf(markdown: string): OutlineEntry[] {
  const found: Omit<OutlineEntry, "chars">[] = [];
  let pos = 0;
  for (const line of markdown.split("\n")) {
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      found.push({
        heading: m[2].length > 80 ? `${m[2].slice(0, 79)}…` : m[2],
        level: m[1].length,
        offset: pos,
      });
    }
    pos += line.length + 1;
  }
  return found.map((h, i) => ({
    ...h,
    chars: (found[i + 1]?.offset ?? markdown.length) - h.offset,
  }));
}

/** End of a window starting at `start`, pulled back to a paragraph or sentence break when one is near. */
function windowEnd(text: string, start: number, maxChars: number): number {
  const hard = Math.min(text.length, start + maxChars);
  if (hard >= text.length) return text.length;
  const floor = start + Math.floor(maxChars * 0.6);
  const para = text.lastIndexOf("\n\n", hard);
  if (para >= floor) return para;
  const sentence = text.lastIndexOf(". ", hard);
  if (sentence >= floor) return sentence + 1;
  return hard;
}

type Chunk = { offset: number; heading: string; text: string };

/** Split the page into paragraph-sized chunks, each knowing its position and nearest heading above. */
function chunksOf(markdown: string): Chunk[] {
  const chunks: Chunk[] = [];
  let heading = "";
  let current: Chunk | null = null;
  const flush = () => {
    if (current && current.text.trim()) chunks.push(current);
    current = null;
  };
  const re = /\n{2,}/g;
  let from = 0;
  const paragraphs: { offset: number; text: string }[] = [];
  for (let m = re.exec(markdown); ; m = re.exec(markdown)) {
    const end = m ? m.index : markdown.length;
    if (end > from)
      paragraphs.push({ offset: from, text: markdown.slice(from, end) });
    if (!m) break;
    from = m.index + m[0].length;
  }
  for (const p of paragraphs) {
    const h = /^#{1,6}\s+(.+)$/m.exec(p.text);
    if (h && p.text.startsWith("#")) {
      flush();
      heading = h[1].trim();
    }
    // Split a very long paragraph so one chunk can't swallow the budget.
    for (let i = 0; i < p.text.length; i += CHUNK_MAX) {
      const piece = p.text.slice(i, i + CHUNK_MAX);
      if (
        current &&
        current.text.length + piece.length < CHUNK_MAX &&
        current.text.length < CHUNK_MIN
      ) {
        current.text += `\n\n${piece}`;
      } else {
        flush();
        current = { offset: p.offset + i, heading, text: piece };
      }
    }
  }
  flush();
  return chunks;
}

const STOPWORDS = new Set(
  "a an and are as at be by for from how i in is it its of on or that the this to was what when where which who why with about does do did can will".split(
    " ",
  ),
);

export function termsOf(query: string): string[] {
  const words =
    query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 2 && !STOPWORDS.has(w)))];
}

function score(chunk: Chunk, terms: string[]): number {
  const text = chunk.text.toLowerCase();
  const head = chunk.heading.toLowerCase();
  let total = 0;
  let distinct = 0;
  for (const t of terms) {
    const count = text.split(t).length - 1;
    if (count > 0) {
      distinct += 1;
      total += Math.min(count, 5);
    }
    if (head.includes(t)) total += 3;
  }
  // Chunks that mention more of the different terms beat ones repeating one.
  return total > 0 ? total + distinct * 2 : 0;
}

/** The chunks that best match `focus`, in page order, within `budget` characters. */
function focusedContent(markdown: string, focus: string, budget: number) {
  const terms = termsOf(focus);
  if (terms.length === 0) {
    throw new ToolError(
      "invalid_focus",
      `"${focus}" has no usable keywords. Give a few specific words, e.g. "pricing plans" or "release date".`,
    );
  }
  const chunks = chunksOf(markdown);
  const ranked = chunks
    .map((chunk, index) => ({ chunk, index, score: score(chunk, terms) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const picked: typeof ranked = [];
  let used = 0;
  for (const c of ranked) {
    const cost = c.chunk.text.length + 40;
    if (used + cost > budget && picked.length > 0) continue;
    picked.push(c);
    used += cost;
  }
  picked.sort((a, b) => a.index - b.index);
  const content = picked
    .map(
      ({ chunk }) =>
        `[@${chunk.offset}${chunk.heading ? ` · ${chunk.heading}` : ""}]\n${chunk.text}`,
    )
    .join("\n\n");
  return {
    content,
    sectionsReturned: picked.length,
    matched: ranked.length > 0,
    more: ranked.length - picked.length,
  };
}

export function viewPage(page: PageText, opts: ViewOptions = {}): PageView {
  const maxChars = Math.min(
    MAX_CHARS,
    Math.max(MIN_CHARS, Math.floor(opts.maxChars ?? DEFAULT_CHARS)),
  );
  const text = page.markdown;
  const base = {
    url: page.url,
    title: page.title,
    source: page.source,
    ...(page.note || page.clipped
      ? {
          note: [
            page.note,
            page.clipped
              ? "The page was very long; only its first part is available."
              : undefined,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : {}),
    totalChars: text.length,
  };
  const outline = outlineOf(text);

  if (opts.focus !== undefined) {
    const found = focusedContent(text, opts.focus, maxChars);
    // Nothing matched: show the start instead so the call still teaches the agent something.
    const fallback = found.matched
      ? null
      : text.slice(0, windowEnd(text, 0, Math.min(maxChars, 2_000)));
    return {
      ...base,
      content: found.matched ? found.content : (fallback ?? ""),
      ...(found.matched
        ? {}
        : { range: { start: 0, end: fallback?.length ?? 0 } }),
      nextOffset: found.matched
        ? null
        : (fallback?.length ?? 0) < text.length
          ? (fallback?.length ?? 0)
          : null,
      truncated: found.matched
        ? found.more > 0
        : (fallback?.length ?? 0) < text.length,
      ...(outline.length >= 2
        ? { outline: outline.slice(0, MAX_OUTLINE) }
        : {}),
      focus: {
        query: opts.focus,
        sectionsReturned: found.sectionsReturned,
        matched: found.matched,
      },
    };
  }

  const start = Math.max(0, Math.floor(opts.offset ?? 0));
  if (start > 0 && start >= text.length) {
    throw new ToolError(
      "offset_out_of_range",
      `offset ${start} is past the end of the page (${text.length} characters).`,
      { totalChars: text.length },
    );
  }
  const end = windowEnd(text, start, maxChars);
  const more = end < text.length;
  return {
    ...base,
    content: text.slice(start, end),
    range: { start, end },
    nextOffset: more ? end : null,
    truncated: more || start > 0,
    // Worth showing only when there is more of the page than this window.
    ...(more || start > 0
      ? outline.length >= 2
        ? { outline: outline.slice(0, MAX_OUTLINE) }
        : {}
      : {}),
  };
}
