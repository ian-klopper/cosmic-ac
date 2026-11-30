/**
 * Reviewing the agent's suggested plan edits (issue #10).
 *
 * The agent never edits the plan. It proposes a whole revised plan, and the
 * canvas shows the difference against the plan as it is *now* as a list of
 * changes, each of which the user accepts or rejects on its own. Accepting a
 * change rewrites just those lines of the current text, so the rest of what the
 * user wrote (including edits they made after the suggestion arrived) is kept.
 *
 * Lines are compared after `normalizePlan`, so line-ending or trailing-space
 * differences never show up as changes.
 *
 * Pure functions, no DOM, so they are unit-tested.
 */
import { normalizePlan } from "./plan.ts";

/** A stretch of text that is the same in both versions. */
export type SameSegment = { type: "same"; lines: string[] };

/** One suggested change: these lines are replaced by those (either may be empty). */
export type ChangeSegment = {
  type: "change";
  /** Stable for the same change, so a rejection survives edits elsewhere in the plan. */
  id: string;
  removed: string[];
  added: string[];
  /** The nearest non-blank line before the change, to say where it is. */
  after: string | null;
};

export type Segment = SameSegment | ChangeSegment;

/**
 * Past this many line-pairs the exact comparison is too slow for the browser,
 * so the whole plan is offered as one replacement instead.
 */
const MAX_CELLS = 4_000_000;

function splitLines(markdown: string): string[] {
  const text = normalizePlan(markdown);
  return text === "" ? [] : text.split("\n");
}

/** An id for a change, from what it removes and adds (not where it is). */
export function changeId(removed: string[], added: string[]): string {
  const text = `${removed.join("\n")}\u0000${added.join("\n")}`;
  // FNV-1a: short, deterministic, and good enough to tell changes apart.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Compare `base` (the plan now) with `proposed` (the agent's revision) line by
 * line. Returns the whole text as alternating unchanged and changed stretches.
 * Joining every segment's lines (`removed` for changes) gives `base` back, and
 * joining them with `added` gives `proposed`.
 */
export function diffPlan(base: string, proposed: string): Segment[] {
  const a = splitLines(base);
  const b = splitLines(proposed);

  // Trim what both ends share, so the table only covers the middle.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const ops = lcsOps(midA, midB);

  const segments: Segment[] = [];
  const pushSame = (lines: string[]) => {
    if (lines.length === 0) return;
    const last = segments.at(-1);
    if (last?.type === "same") last.lines.push(...lines);
    else segments.push({ type: "same", lines: [...lines] });
  };
  pushSame(a.slice(0, start));

  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    if (removed.length === 0 && added.length === 0) return;
    segments.push({
      type: "change",
      id: changeId(removed, added),
      removed,
      added,
      after: null,
    });
    removed = [];
    added = [];
  };
  for (const op of ops) {
    if (op.type === "same") {
      flush();
      pushSame([op.line]);
    } else if (op.type === "del") {
      removed.push(op.line);
    } else {
      added.push(op.line);
    }
  }
  flush();
  pushSame(a.slice(endA));

  // A change that only adds or removes blank lines is no change to the user
  // (Markdown ignores them, and the editor rewrites them on its own), so it is
  // folded back into the unchanged text. Same-id changes get a number so every
  // id in one diff is unique.
  const merged: Segment[] = [];
  const seen = new Map<string, number>();
  for (const segment of segments) {
    if (
      segment.type === "change" &&
      segment.removed.every((l) => l.trim() === "") &&
      segment.added.every((l) => l.trim() === "")
    ) {
      const last = merged.at(-1);
      if (last?.type === "same") last.lines.push(...segment.removed);
      else merged.push({ type: "same", lines: [...segment.removed] });
      continue;
    }
    if (segment.type === "change") {
      const n = seen.get(segment.id) ?? 0;
      seen.set(segment.id, n + 1);
      if (n > 0) segment.id = `${segment.id}-${n}`;
      merged.push(segment);
    } else {
      const last = merged.at(-1);
      if (last?.type === "same") last.lines.push(...segment.lines);
      else merged.push(segment);
    }
  }
  segments.length = 0;
  segments.push(...merged);

  // Say where each change is: the last real line before it.
  let lastLine: string | null = null;
  for (const segment of segments) {
    if (segment.type === "same") {
      const real = segment.lines.findLast((l) => l.trim() !== "");
      if (real !== undefined) lastLine = real;
    } else {
      segment.after = lastLine;
      const real = segment.removed.findLast((l) => l.trim() !== "");
      if (real !== undefined) lastLine = real;
    }
  }
  return segments;
}

type Op =
  | { type: "same"; line: string }
  | { type: "del"; line: string }
  | { type: "add"; line: string };

/** Longest-common-subsequence edit script between two lists of lines. */
function lcsOps(a: string[], b: string[]): Op[] {
  if (a.length === 0) return b.map((line) => ({ type: "add", line }));
  if (b.length === 0) return a.map((line) => ({ type: "del", line }));
  if ((a.length + 1) * (b.length + 1) > MAX_CELLS) {
    return [
      ...a.map((line): Op => ({ type: "del", line })),
      ...b.map((line): Op => ({ type: "add", line })),
    ];
  }

  const width = b.length + 1;
  // lcs[i * width + j] = length of the LCS of a[i..] and b[j..]
  const lcs = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }

  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ type: "same", line: a[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      ops.push({ type: "del", line: a[i++] });
    } else {
      ops.push({ type: "add", line: b[j++] });
    }
  }
  while (i < a.length) ops.push({ type: "del", line: a[i++] });
  while (j < b.length) ops.push({ type: "add", line: b[j++] });
  return ops;
}

/** The changes in a diff, in order. */
export function changesOf(segments: Segment[]): ChangeSegment[] {
  return segments.filter((s): s is ChangeSegment => s.type === "change");
}

/**
 * The text after taking `accepted` changes and leaving every other change as
 * it is in `base`. With every change accepted this is the proposal.
 */
export function applyChanges(
  segments: Segment[],
  accepted: ReadonlySet<string>,
): string {
  const lines: string[] = [];
  for (const segment of segments) {
    if (segment.type === "same") lines.push(...segment.lines);
    else
      lines.push(
        ...(accepted.has(segment.id) ? segment.added : segment.removed),
      );
  }
  return lines.join("\n");
}

/**
 * The changes still worth showing: the diff of `base` against `proposed`,
 * minus the ones the user already rejected (by id).
 */
export function pendingChanges(
  base: string,
  proposed: string,
  rejected: ReadonlySet<string>,
): ChangeSegment[] {
  return changesOf(diffPlan(base, proposed)).filter((c) => !rejected.has(c.id));
}
