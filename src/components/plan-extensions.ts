import { Markdown } from "@tiptap/markdown";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";

/**
 * What the plan canvas can hold. Shared by the visible editor and the hidden
 * one that tidies the agent's suggestions, so both write Markdown the same way.
 */
export function planExtensions() {
  return [
    // Underline and link are left out: Markdown has no underline, and links in
    // a plan are written as text.
    StarterKit.configure({ underline: false, link: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Markdown,
  ];
}
