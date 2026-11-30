import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UIMessage } from "ai";
import { latestProposal, proposalFromPart } from "./plan-proposal.ts";

const proposed = (id: string, revisedPlan: string, changes = 1) => ({
  type: "tool-proposePlanEdit",
  toolCallId: id,
  state: "output-available",
  input: { summary: `sum ${id}`, revisedPlan },
  output: { status: "proposed", changes, note: "" },
});

const assistant = (...parts: unknown[]): UIMessage =>
  ({ id: "m", role: "assistant", parts }) as UIMessage;

describe("proposalFromPart", () => {
  it("reads an accepted suggestion", () => {
    assert.deepEqual(proposalFromPart(proposed("a", "# P", 2)), {
      id: "a",
      summary: "sum a",
      revisedPlan: "# P",
      changes: 2,
    });
  });

  it("ignores running, failed and other tools", () => {
    assert.equal(
      proposalFromPart({ ...proposed("a", "x"), state: "input-available" }),
      null,
    );
    assert.equal(
      proposalFromPart({
        ...proposed("a", "x"),
        output: {
          error: "no_changes",
          message: "m",
          scope: "tool.proposePlanEdit",
          errorId: "e",
          at: "",
        },
      }),
      null,
    );
    assert.equal(
      proposalFromPart({
        type: "tool-webSearch",
        toolCallId: "s",
        state: "output-available",
      }),
      null,
    );
    assert.equal(proposalFromPart({ type: "text", text: "hi" }), null);
  });
});

describe("latestProposal", () => {
  it("returns the newest suggestion in the conversation", () => {
    const messages = [
      assistant(proposed("old", "A")),
      {
        id: "u",
        role: "user",
        parts: [{ type: "text", text: "again" }],
      } as UIMessage,
      assistant({ type: "text", text: "ok" }, proposed("new", "B")),
    ];
    assert.equal(latestProposal(messages)?.id, "new");
  });

  it("is null when there is none", () => {
    assert.equal(
      latestProposal([assistant({ type: "text", text: "hi" })]),
      null,
    );
    assert.equal(latestProposal([]), null);
  });
});
