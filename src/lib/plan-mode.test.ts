import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  shouldTogglePlanMode,
  type ShortcutKey,
  type ShortcutTarget,
} from "./plan-mode.ts";

const key = (over: Partial<ShortcutKey> = {}): ShortcutKey => ({
  key: "Tab",
  shiftKey: true,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  defaultPrevented: false,
  isComposing: false,
  ...over,
});
const target = (over: Partial<ShortcutTarget> = {}): ShortcutTarget => ({
  tag: "TEXTAREA",
  isContentEditable: false,
  inDialog: false,
  allowsPlanShortcut: true,
  ...over,
});

describe("shouldTogglePlanMode", () => {
  it("toggles from the message box, the editor, or nothing focused", () => {
    assert.equal(shouldTogglePlanMode(key(), target()), true);
    assert.equal(
      shouldTogglePlanMode(
        key(),
        target({ tag: "DIV", isContentEditable: true }),
      ),
      true,
    );
    assert.equal(shouldTogglePlanMode(key(), null), true);
    assert.equal(
      shouldTogglePlanMode(
        key(),
        target({ tag: "BODY", allowsPlanShortcut: false }),
      ),
      true,
    );
  });

  it("leaves Shift+Tab alone on buttons, links and fields elsewhere", () => {
    assert.equal(
      shouldTogglePlanMode(
        key(),
        target({ tag: "BUTTON", allowsPlanShortcut: false }),
      ),
      false,
    );
    assert.equal(
      shouldTogglePlanMode(
        key(),
        target({ tag: "INPUT", allowsPlanShortcut: false }),
      ),
      false,
    );
  });

  it("ignores other keys and other modifiers", () => {
    assert.equal(shouldTogglePlanMode(key({ key: "Enter" }), target()), false);
    assert.equal(
      shouldTogglePlanMode(key({ shiftKey: false }), target()),
      false,
    );
    assert.equal(shouldTogglePlanMode(key({ ctrlKey: true }), target()), false);
    assert.equal(shouldTogglePlanMode(key({ altKey: true }), target()), false);
    assert.equal(shouldTogglePlanMode(key({ metaKey: true }), target()), false);
  });

  it("steps aside inside a dialog, when already handled, and while composing", () => {
    assert.equal(
      shouldTogglePlanMode(key(), target({ inDialog: true })),
      false,
    );
    assert.equal(
      shouldTogglePlanMode(key({ defaultPrevented: true }), target()),
      false,
    );
    assert.equal(
      shouldTogglePlanMode(key({ isComposing: true }), target()),
      false,
    );
  });
});
