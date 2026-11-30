import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getPage, clearPageCache, PAGE_TTL_MS } from "./page-cache.ts";
import {
  DEFAULT_CHARS,
  MAX_CHARS,
  MIN_CHARS,
  outlineOf,
  termsOf,
  viewPage,
  type PageText,
} from "./page-view.ts";
import { ToolError, type LookupFn } from "./safety.ts";

const para = (label: string, n = 3) =>
  Array.from(
    { length: n },
    (_, i) =>
      `${label} sentence ${i} is here to add some words to the paragraph.`,
  ).join(" ");

/** A long page with headings; pricing and a release date sit deep inside. */
function longPage(): PageText {
  const sections = [
    `# Product overview\n\n${para("Overview", 6)}`,
    ...Array.from(
      { length: 30 },
      (_, i) =>
        `## Chapter ${i}\n\n${para(`Chapter ${i} filler`, 8)}\n\n${para("More filler", 8)}`,
    ),
    `## Pricing plans\n\nThe Pro plan costs $29 per month and the Team plan costs $99 per month. Annual billing saves two months of pricing.`,
    `## Release schedule\n\nThe next major release date is March 3, 2027, with a beta in January.`,
    ...Array.from(
      { length: 10 },
      (_, i) => `## Appendix ${i}\n\n${para(`Appendix ${i}`, 8)}`,
    ),
  ];
  return {
    url: "https://example.com/doc",
    title: "Doc",
    markdown: sections.join("\n\n"),
    source: "direct",
  };
}

describe("viewPage: windows", () => {
  const page = longPage();

  it("returns the start by default, cut at a paragraph, with where to continue", () => {
    const v = viewPage(page);
    assert.ok(v.content.length <= DEFAULT_CHARS);
    assert.ok(v.content.length > DEFAULT_CHARS * 0.5);
    assert.equal(v.range?.start, 0);
    assert.equal(v.nextOffset, v.range?.end);
    assert.equal(v.truncated, true);
    assert.equal(v.totalChars, page.markdown.length);
    assert.ok(page.markdown.slice(0, v.nextOffset ?? 0).endsWith(v.content));
  });

  it("paging with nextOffset reads the whole page with no gaps or overlap", () => {
    let offset: number | null = 0;
    let rebuilt = "";
    let guard = 0;
    while (offset !== null && guard++ < 200) {
      const v = viewPage(page, { offset, maxChars: 10_000 });
      rebuilt +=
        page.markdown.slice(offset, v.range!.end).slice(0, 0) +
        page.markdown.slice(v.range!.start, v.range!.end);
      offset = v.nextOffset;
    }
    assert.equal(rebuilt, page.markdown);
  });

  it("the last window has no nextOffset", () => {
    const v = viewPage(page, { offset: page.markdown.length - 100 });
    assert.equal(v.nextOffset, null);
    assert.equal(v.range?.end, page.markdown.length);
  });

  it("clamps maxChars to the allowed range", () => {
    assert.ok(viewPage(page, { maxChars: 10 }).content.length <= MIN_CHARS);
    assert.ok(
      viewPage(page, { maxChars: 10_000_000 }).content.length <= MAX_CHARS,
    );
    assert.ok(viewPage(page, { maxChars: 30_000 }).content.length > 20_000);
  });

  it("returns a short page whole, with no outline or continuation", () => {
    const short: PageText = {
      url: "https://e.com",
      title: null,
      markdown: "# A\n\nhello\n\n## B\n\nworld",
      source: "direct",
    };
    const v = viewPage(short);
    assert.equal(v.content, short.markdown);
    assert.equal(v.nextOffset, null);
    assert.equal(v.truncated, false);
    assert.equal(v.outline, undefined);
  });

  it("rejects an offset past the end with a clear error", () => {
    assert.throws(
      () => viewPage(page, { offset: page.markdown.length + 5 }),
      (e: unknown) =>
        e instanceof ToolError &&
        e.code === "offset_out_of_range" &&
        e.extra.totalChars === page.markdown.length,
    );
  });

  it("flags a clipped page in the note", () => {
    assert.match(viewPage({ ...page, clipped: true }).note ?? "", /very long/);
  });
});

describe("viewPage: outline", () => {
  const page = longPage();
  it("lists headings with offsets that land on the heading", () => {
    const outline = outlineOf(page.markdown);
    const pricing = outline.find((h) => h.heading === "Pricing plans");
    assert.ok(pricing);
    assert.equal(pricing.level, 2);
    assert.ok(
      page.markdown.slice(pricing.offset).startsWith("## Pricing plans"),
    );
    assert.ok(pricing.chars > 50);
  });
  it("is included for a long page, capped, and jumping to a heading reads that section", () => {
    const v = viewPage(page);
    assert.ok(v.outline && v.outline.length > 0 && v.outline.length <= 40);
    const release = outlineOf(page.markdown).find(
      (h) => h.heading === "Release schedule",
    )!;
    const jumped = viewPage(page, { offset: release.offset, maxChars: 1000 });
    assert.match(jumped.content, /^## Release schedule/);
    assert.match(jumped.content, /March 3, 2027/);
  });
});

describe("viewPage: focus", () => {
  const page = longPage();

  it("finds the right sections deep in the page, in a fraction of the size", () => {
    const v = viewPage(page, { focus: "pricing plans cost" });
    assert.equal(v.focus?.matched, true);
    assert.match(v.content, /Pro plan costs \$29/);
    assert.match(v.content, /· Pricing plans\]/);
    assert.ok(v.content.length < DEFAULT_CHARS / 2);
    assert.equal(v.range, undefined);
    assert.equal(v.nextOffset, null);
  });

  it("labels each section with its position so the agent can read around it", () => {
    const v = viewPage(page, { focus: "release date" });
    const m = /\[@(\d+) · Release schedule\]/.exec(v.content);
    assert.ok(m);
    // The label points at the section's heading, so reading from it starts at the top of the section.
    assert.ok(
      page.markdown.slice(Number(m[1])).startsWith("## Release schedule"),
    );
  });

  it("returns sections in page order and respects the budget", () => {
    const v = viewPage(page, {
      focus: "filler sentence paragraph",
      maxChars: 2000,
    });
    assert.ok(v.content.length <= 2000 + 300);
    const offsets = [...v.content.matchAll(/\[@(\d+)/g)].map((m) =>
      Number(m[1]),
    );
    assert.deepEqual(
      offsets,
      [...offsets].sort((a, b) => a - b),
    );
    assert.equal(v.truncated, true);
  });

  it("when nothing matches, says so and shows the start instead", () => {
    const v = viewPage(page, { focus: "zebra quantum" });
    assert.equal(v.focus?.matched, false);
    assert.match(v.content, /^# Product overview/);
    assert.ok(v.nextOffset && v.nextOffset > 0);
    assert.ok(v.outline);
  });

  it("rejects a focus with no usable keywords", () => {
    assert.throws(
      () => viewPage(page, { focus: "what is the" }),
      (e: unknown) => e instanceof ToolError && e.code === "invalid_focus",
    );
  });

  it("extracts keywords without stopwords, deduplicated", () => {
    assert.deepEqual(termsOf("What is the Pricing, pricing and Plans?"), [
      "pricing",
      "plans",
    ]);
  });
});

describe("page cache", () => {
  beforeEach(() => clearPageCache());
  const dns: LookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
  const counting = () => {
    let calls = 0;
    const fn = (async () => {
      calls += 1;
      return new Response(
        `<html><body><article><h1>T</h1>${"<p>Some real words in a paragraph here.</p>".repeat(30)}</article></body></html>`,
        {
          headers: { "content-type": "text/html" },
        },
      );
    }) as typeof fetch;
    return { fn, calls: () => calls };
  };

  it("fetches once for repeated reads of the same page, ignoring #fragments", async () => {
    const c = counting();
    const deps = { fetch: c.fn, lookup: dns };
    assert.equal((await getPage("https://example.com/a", deps)).cached, false);
    assert.equal((await getPage("https://example.com/a", deps)).cached, true);
    assert.equal(
      (await getPage("https://example.com/a#section-2", deps)).cached,
      true,
    );
    assert.equal(c.calls(), 1);
    await getPage("https://example.com/b", deps);
    assert.equal(c.calls(), 2);
  });

  it("fetches again after the TTL", async () => {
    const c = counting();
    let now = 1_000;
    const deps = { fetch: c.fn, lookup: dns, now: () => now };
    await getPage("https://example.com/a", deps);
    now += PAGE_TTL_MS + 1;
    assert.equal((await getPage("https://example.com/a", deps)).cached, false);
    assert.equal(c.calls(), 2);
  });

  it("never caches a failure", async () => {
    const bad = (async () =>
      new Response("no", { status: 403 })) as typeof fetch;
    const deps = { fetch: bad, lookup: dns };
    await assert.rejects(
      () => getPage("https://example.com/a", deps),
      ToolError,
    );
    await assert.rejects(
      () => getPage("https://example.com/a", deps),
      ToolError,
    );
  });
});
