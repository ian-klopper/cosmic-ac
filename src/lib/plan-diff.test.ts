import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyChanges,
  changesOf,
  diffPlan,
  pendingChanges,
} from "./plan-diff.ts";

const BASE = "# Trip\n\n- book flights\n- pack\n\n## Notes\nwarm";

describe("diffPlan", () => {
  it("finds no changes in identical text, ignoring line endings and trailing spaces", () => {
    const segments = diffPlan(BASE, BASE.replace(/\n/g, " \r\n"));
    assert.equal(changesOf(segments).length, 0);
  });

  it("finds an insertion with the line it follows", () => {
    const proposed = BASE.replace("- pack", "- book hotel\n- pack");
    const changes = changesOf(diffPlan(BASE, proposed));
    assert.equal(changes.length, 1);
    assert.deepEqual(changes[0].removed, []);
    assert.deepEqual(changes[0].added, ["- book hotel"]);
    assert.equal(changes[0].after, "- book flights");
  });

  it("finds a replacement and a deletion as separate changes", () => {
    const proposed = BASE.replace(
      "- book flights",
      "- book flights early",
    ).replace("\n## Notes\nwarm", "");
    const changes = changesOf(diffPlan(BASE, proposed));
    assert.equal(changes.length, 2);
    assert.deepEqual(changes[0].removed, ["- book flights"]);
    assert.deepEqual(changes[0].added, ["- book flights early"]);
    assert.deepEqual(changes[1].added, []);
    assert.ok(changes[1].removed.includes("warm"));
  });

  it("treats an empty base as one big addition", () => {
    const changes = changesOf(diffPlan("", "# New\n- a"));
    assert.equal(changes.length, 1);
    assert.deepEqual(changes[0].added, ["# New", "- a"]);
  });

  it("gives the same change the same id wherever it sits", () => {
    const a = changesOf(diffPlan("x\ny", "x\ny\nnew"))[0];
    const b = changesOf(diffPlan("x\ny\nz", "x\nnew\ny\nz"))[0];
    assert.equal(a.id, b.id);
  });
});

describe("applyChanges", () => {
  const proposed =
    "# Trip\n\n- book flights early\n- pack\n- pack a hat\n\n## Notes\nwarm";
  const segments = diffPlan(BASE, proposed);

  it("gives the proposal when every change is accepted", () => {
    const all = new Set(changesOf(segments).map((c) => c.id));
    assert.equal(applyChanges(segments, all), proposed);
  });

  it("gives the base when none is accepted", () => {
    assert.equal(applyChanges(segments, new Set()), BASE);
  });

  it("applies only the accepted change", () => {
    const [first] = changesOf(segments);
    const out = applyChanges(segments, new Set([first.id]));
    assert.match(out, /book flights early/);
    assert.doesNotMatch(out, /pack a hat/);
  });
});

describe("pendingChanges", () => {
  it("drops rejected changes and follows edits made after the suggestion", () => {
    const proposed = BASE.replace("- pack", "- pack\n- pack a hat");
    const [change] = pendingChanges(BASE, proposed, new Set());
    assert.equal(
      pendingChanges(BASE, proposed, new Set([change.id])).length,
      0,
    );

    // The user typed the same line themselves: nothing left to suggest.
    const edited = BASE.replace("- pack", "- pack\n- pack a hat");
    assert.equal(pendingChanges(edited, proposed, new Set()).length, 0);

    // The user changed something unrelated: the suggestion still applies.
    const other = BASE.replace("warm", "hot");
    const still = pendingChanges(other, proposed, new Set());
    assert.ok(still.some((c) => c.added.includes("- pack a hat")));
  });

  it("falls back to one replacement for a plan too big to compare", () => {
    const big = Array.from({ length: 2500 }, (_, i) => `a${i}`).join("\n");
    const other = Array.from({ length: 2500 }, (_, i) => `b${i}`).join("\n");
    const changes = pendingChanges(big, other, new Set());
    assert.equal(changes.length, 1);
    assert.equal(changes[0].removed.length, 2500);
  });
});

describe("blank lines and ids", () => {
  it("ignores changes that only add or remove blank lines", () => {
    const a = "## Risks\n- a\n\n## Open\n- b";
    const b = "## Risks\n\n- a\n\n## Open\n\n- b";
    assert.equal(changesOf(diffPlan(a, b)).length, 0);
    assert.equal(
      applyChanges(diffPlan(a, b), new Set()),
      a,
      "the base text is kept as it is",
    );
  });

  it("gives identical changes different ids within one diff", () => {
    const a = "x\n---\ny\n---\nz";
    const b = "x\nNEW\n---\ny\nNEW\n---\nz";
    const ids = changesOf(diffPlan(a, b)).map((c) => c.id);
    assert.equal(ids.length, 2);
    assert.equal(new Set(ids).size, 2);
  });
});
