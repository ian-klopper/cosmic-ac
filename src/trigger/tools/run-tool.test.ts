import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runTool, type ToolLog } from "./run-tool.ts";
import { ToolError } from "./safety.ts";

/** Like the Trigger.dev logger: its methods use `this`, so a detached call throws. */
class StrictLogger implements ToolLog {
  readonly lines: {
    level: string;
    message: string;
    data?: Record<string, unknown>;
  }[] = [];
  private readonly sink = {
    push: (l: (typeof this.lines)[number]) => this.lines.push(l),
  };
  warn(message: string, data?: Record<string, unknown>) {
    this.sink.push({ level: "warn", message, data });
  }
  error(message: string, data?: Record<string, unknown>) {
    this.sink.push({ level: "error", message, data });
  }
}

describe("runTool", () => {
  it("returns the result when the body succeeds", async () => {
    const log = new StrictLogger();
    assert.deepEqual(
      await runTool(log, "tool.x", {}, async () => ({ ok: 1 })),
      { ok: 1 },
    );
    assert.equal(log.lines.length, 0);
  });

  it("turns an expected failure into data and logs a warning (not a crash)", async () => {
    const log = new StrictLogger();
    const out = await runTool(
      log,
      "tool.fetchPage",
      { url: "https://apnews.com" },
      async () => {
        throw new ToolError(
          "fetch_failed_403",
          "The server answered 403 Forbidden.",
          { extra: 1 },
        );
      },
    );
    assert.deepEqual(
      {
        error: (out as { error: string }).error,
        scope: (out as { scope: string }).scope,
      },
      { error: "fetch_failed_403", scope: "tool.fetchPage" },
    );
    assert.match((out as { errorId: string }).errorId, /^[a-z0-9]{6,}$/);
    assert.equal(log.lines.length, 1);
    assert.equal(log.lines[0].level, "warn");
    assert.equal(log.lines[0].data?.url, "https://apnews.com");
    assert.equal(
      log.lines[0].data?.errorId,
      (out as { errorId: string }).errorId,
    );
  });

  it("turns an unexpected failure into data and logs an error with the cause", async () => {
    const log = new StrictLogger();
    const boom = new TypeError("boom");
    const out = (await runTool(log, "tool.x", {}, async () => {
      throw boom;
    })) as { error: string; message: string };
    assert.equal(out.error, "tool_failed");
    assert.equal(out.message, "boom");
    assert.equal(log.lines[0].level, "error");
    assert.equal(log.lines[0].data?.cause, boom);
  });

  it("still returns the real failure if the logger itself throws", async () => {
    const broken: ToolLog = {
      warn() {
        throw new TypeError(
          "Cannot read properties of undefined (reading '_LoggerAPI')",
        );
      },
      error() {
        throw new TypeError("logger down");
      },
    };
    const out = (await runTool(broken, "tool.fetchPage", {}, async () => {
      throw new ToolError("fetch_failed_403", "The server answered 403.");
    })) as { error: string; message: string };
    assert.equal(out.error, "fetch_failed_403");
    assert.equal(out.message, "The server answered 403.");
  });
});
