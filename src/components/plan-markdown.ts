import { Editor } from "@tiptap/core";
import { planExtensions } from "@/components/plan-extensions";

/**
 * Write Markdown the way the plan canvas does (`*` bullets become `-`, a blank
 * line follows each heading, and so on). The agent's suggestion goes through
 * this before it is compared with the plan, so that accepting a change leaves
 * nothing behind to "suggest" again. Loaded on demand with the editor.
 */
export function tidyMarkdown(markdown: string): string {
  const editor = new Editor({
    extensions: planExtensions(),
    content: markdown,
    contentType: "markdown",
  });
  try {
    return editor.getMarkdown();
  } finally {
    editor.destroy();
  }
}
