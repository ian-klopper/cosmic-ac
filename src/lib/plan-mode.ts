/**
 * Planning Mode's keyboard shortcut (issue #10): Shift + Tab turns the mode on
 * and off.
 *
 * Shift + Tab normally means "focus the previous element", so taking it over
 * costs keyboard users something. To keep that cost small, the shortcut only
 * fires where Shift + Tab has no better job:
 *   - in the message box, the plan editor, or with nothing focused; it never
 *     fires on a button, link or other field, so reverse tabbing through the
 *     page and sidebar still works;
 *   - never inside a dialog (the history drawer, a confirmation);
 *   - never when something already handled the key (the plan editor outdents a
 *     list item with Shift + Tab, and keeps doing so);
 *   - never while an input method editor is composing text.
 *
 * Pure so it is unit-tested; the browser's event and element are passed as
 * plain data.
 */

/** What the shortcut needs to know about the key press. */
export type ShortcutKey = {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  defaultPrevented: boolean;
  isComposing: boolean;
};

/** What it needs to know about the focused element. */
export type ShortcutTarget = {
  tag: string;
  isContentEditable: boolean;
  /** True when the element is inside `[role="dialog"]`. */
  inDialog: boolean;
  /** Set on the message box and the plan editor, the two places the shortcut works. */
  allowsPlanShortcut: boolean;
};

/** Attribute on the elements where Shift + Tab toggles Planning Mode. */
export const PLAN_SHORTCUT_ATTR = "data-plan-shortcut";

export function shouldTogglePlanMode(
  event: ShortcutKey,
  target: ShortcutTarget | null,
): boolean {
  if (event.key !== "Tab" || !event.shiftKey) return false;
  if (event.ctrlKey || event.altKey || event.metaKey) return false;
  if (event.defaultPrevented || event.isComposing) return false;
  if (target === null) return true; // nothing focused
  if (target.tag === "BODY" || target.tag === "HTML") return true;
  if (target.inDialog) return false;
  return target.allowsPlanShortcut;
}

/** Read what `shouldTogglePlanMode` needs from a DOM event. */
export function describeShortcut(event: KeyboardEvent): {
  key: ShortcutKey;
  target: ShortcutTarget | null;
} {
  const el = event.target instanceof HTMLElement ? event.target : null;
  return {
    key: {
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      defaultPrevented: event.defaultPrevented,
      isComposing: event.isComposing,
    },
    target: el
      ? {
          tag: el.tagName,
          isContentEditable: el.isContentEditable,
          inDialog: el.closest('[role="dialog"]') !== null,
          allowsPlanShortcut: el.closest(`[${PLAN_SHORTCUT_ATTR}]`) !== null,
        }
      : null,
  };
}
