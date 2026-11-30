import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelMessage, UIMessage } from "ai";
import {
  describeTimeContext,
  formatDuration,
  isValidTimeZone,
  readMessageTime,
  stampIncoming,
  withTimeContext,
} from "./time-context.ts";

const user = (id: string, text: string, metadata?: unknown): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
  ...(metadata === undefined ? {} : { metadata }),
});

describe("formatDuration", () => {
  it("handles each size", () => {
    assert.equal(formatDuration(5_000), "less than a minute");
    assert.equal(formatDuration(-5_000), "less than a minute");
    assert.equal(formatDuration(60_000), "1 minute");
    assert.equal(formatDuration(5 * 60_000), "5 minutes");
    assert.equal(
      formatDuration(3 * 3_600_000 + 20 * 60_000),
      "3 hours, 20 minutes",
    );
    assert.equal(
      formatDuration(2 * 86_400_000 + 3 * 3_600_000 + 9 * 60_000),
      "2 days, 3 hours",
    );
    assert.equal(formatDuration(86_400_000), "1 day");
  });
});

describe("isValidTimeZone", () => {
  it("accepts real zones and rejects junk", () => {
    assert.ok(isValidTimeZone("Europe/Lisbon"));
    assert.ok(isValidTimeZone("UTC"));
    assert.ok(!isValidTimeZone("Mars/Olympus"));
    assert.ok(!isValidTimeZone(""));
    assert.ok(!isValidTimeZone(42));
    assert.ok(!isValidTimeZone("x".repeat(100)));
  });
});

describe("stampIncoming", () => {
  const now = new Date("2026-11-30T14:05:00Z");

  it("sets the server time and ignores a spoofed sentAt", () => {
    const [m] = stampIncoming(
      [
        user("1", "hi", {
          sentAt: "1999-01-01T00:00:00Z",
          timeZone: "Europe/Lisbon",
          other: 1,
        }),
      ],
      now,
    );
    assert.deepEqual(m.metadata, {
      sentAt: "2026-11-30T14:05:00.000Z",
      timeZone: "Europe/Lisbon",
    });
  });

  it("drops an invalid zone and leaves other roles alone", () => {
    const assistant: UIMessage = { id: "a", role: "assistant", parts: [] };
    const [m, a] = stampIncoming(
      [user("1", "hi", { timeZone: "nope" }), assistant],
      now,
    );
    assert.deepEqual(m.metadata, { sentAt: "2026-11-30T14:05:00.000Z" });
    assert.equal(a, assistant);
  });
});

describe("stampIncoming with known messages", () => {
  it("keeps the original stamp of a message that is sent again", () => {
    const original = { sentAt: "2026-11-27T11:00:00.000Z", timeZone: "UTC" };
    const [again, fresh] = stampIncoming(
      [user("1", "hi", { sentAt: "2030-01-01T00:00:00Z" }), user("2", "new")],
      new Date("2026-11-30T14:05:00Z"),
      new Map([["1", original]]),
    );
    assert.deepEqual(again.metadata, original);
    assert.equal(
      (fresh.metadata as { sentAt: string }).sentAt,
      "2026-11-30T14:05:00.000Z",
    );
  });
});

describe("describeTimeContext", () => {
  const current = { sentAt: "2026-11-30T14:05:00.000Z", timeZone: "UTC" };

  it("first message has the time but no gap", () => {
    const text = describeTimeContext(current, null);
    assert.match(text, /Monday, November 30, 2026/);
    assert.match(text, /2026-11-30T14:05:00.000Z/);
    assert.match(text, /first message/);
    assert.doesNotMatch(text, /Since the user's previous message/);
  });

  it("later messages say how long it has been", () => {
    const text = describeTimeContext(current, {
      sentAt: "2026-11-27T11:00:00.000Z",
    });
    assert.match(text, /Since the user's previous message: 3 days, 3 hours/);
  });

  it("converts to the user's zone and says when it is unknown", () => {
    const lisbon = describeTimeContext(
      { ...current, timeZone: "Asia/Tokyo" },
      null,
    );
    assert.match(lisbon, /11:05 PM/);
    assert.match(lisbon, /Asia\/Tokyo/);
    const unknown = describeTimeContext({ sentAt: current.sentAt }, null);
    assert.match(unknown, /time zone is unknown/);
  });
});

describe("withTimeContext", () => {
  const ui = [
    user("1", "first", { sentAt: "2026-11-27T11:00:00.000Z", timeZone: "UTC" }),
    {
      id: "2",
      role: "assistant",
      parts: [{ type: "text", text: "hello" }],
    } as UIMessage,
    user("3", "second", {
      sentAt: "2026-11-30T14:05:00.000Z",
      timeZone: "UTC",
    }),
  ];
  const model: ModelMessage[] = [
    { role: "user", content: [{ type: "text", text: "first" }] },
    { role: "assistant", content: [{ type: "text", text: "hello" }] },
    { role: "user", content: "second" },
  ];

  it("adds a block to each user message and leaves the rest alone", () => {
    const { messages, mismatch } = withTimeContext(model, ui);
    assert.equal(mismatch, false);
    assert.equal(messages[1], model[1]);
    const first = messages[0].content as { type: string; text: string }[];
    assert.match(first[0].text, /first message in the conversation/);
    assert.equal(first[1].text, "first");
    const second = messages[2].content as { type: string; text: string }[];
    assert.match(second[0].text, /3 days, 3 hours/);
    assert.equal(second[1].text, "second");
  });

  it("doesn't touch its inputs", () => {
    const before = JSON.stringify(model);
    withTimeContext(model, ui);
    assert.equal(JSON.stringify(model), before);
  });

  it("an earlier message's block doesn't change when a new one arrives", () => {
    const a = withTimeContext(model.slice(0, 1), ui.slice(0, 1)).messages[0];
    const b = withTimeContext(model, ui).messages[0];
    assert.deepEqual(a, b);
  });

  it("skips unstamped (older) messages", () => {
    const old = [user("1", "first"), ui[1], ui[2]];
    const { messages } = withTimeContext(model, old);
    assert.equal(messages[0], model[0]);
    const second = messages[2].content as { text: string }[];
    assert.match(second[0].text, /<time_context>/);
    assert.match(second[0].text, /first message in the conversation/);
  });

  it("reports a mismatch and still stamps the newest message", () => {
    const { messages, mismatch } = withTimeContext(model, [ui[2]]);
    assert.equal(mismatch, true);
    assert.equal(messages[0], model[0]);
    assert.ok(Array.isArray(messages[2].content));
  });
});

describe("readMessageTime", () => {
  it("reads good metadata and rejects bad", () => {
    assert.deepEqual(
      readMessageTime(user("1", "x", { sentAt: "2026-11-30T14:05:00Z" })),
      { sentAt: "2026-11-30T14:05:00Z", timeZone: undefined },
    );
    assert.equal(readMessageTime(user("1", "x")), null);
    assert.equal(readMessageTime(user("1", "x", { sentAt: "garbage" })), null);
    assert.equal(readMessageTime(user("1", "x", "str")), null);
  });
});
