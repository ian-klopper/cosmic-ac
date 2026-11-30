"use client";

import { useEffect, type Ref } from "react";
import { useImperativeHandle } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { planExtensions } from "@/components/plan-extensions";
import { PLAN_SHORTCUT_ATTR } from "@/lib/plan-mode";

/** What the pane can ask of the editor. */
export type PlanEditorHandle = {
  /** Replace the whole plan (an undoable edit, so Ctrl/Cmd+Z brings the old text back). */
  setMarkdown: (markdown: string) => void;
  focus: () => void;
};

const PLACEHOLDER =
  "What are you trying to accomplish? Write your plan here before involving Cosmic.\n\nGoals, constraints, rough steps: even a few bullets will do.";

/**
 * The plan canvas: a rich-text editor that reads and writes Markdown, so the
 * plan can be sent to the agent, copied and exported as it is. Client-only.
 *
 * Markdown shortcuts work as you type (`#` heading, `-` bullet, `1.` numbered,
 * `[ ]` checklist, `**bold**`, `*italic*`, backticks for code, ``` for a code
 * block), and so do the usual keyboard shortcuts (see the toolbar tooltips).
 */
export default function PlanEditor({
  initialMarkdown,
  onChange,
  handleRef,
  autoFocus,
  readOnly,
}: {
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  handleRef: Ref<PlanEditorHandle>;
  autoFocus: boolean;
  readOnly: boolean;
}) {
  const editor = useEditor({
    extensions: [
      ...planExtensions(),
      Placeholder.configure({ placeholder: PLACEHOLDER }),
    ],
    content: initialMarkdown,
    contentType: "markdown",
    editable: !readOnly,
    // Next.js renders client components on the server first; render the editor
    // only in the browser.
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "plan-editor-content prose-chat",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Plan",
        // Shift+Tab here toggles Planning Mode (except to outdent a list item).
        [PLAN_SHORTCUT_ATTR]: "",
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getMarkdown()),
  });

  useImperativeHandle(
    handleRef,
    () => ({
      setMarkdown: (markdown: string) => {
        editor?.commands.setContent(markdown, {
          contentType: "markdown",
          emitUpdate: true,
        });
      },
      focus: () => {
        editor?.commands.focus("end");
      },
    }),
    [editor],
  );

  useEffect(() => {
    if (editor && autoFocus) editor.commands.focus("end");
  }, [editor, autoFocus]);

  useEffect(() => {
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  if (!editor) {
    return (
      <div
        className="flex-1 animate-pulse p-4 text-sm text-muted"
        aria-busy="true"
      >
        Loading the plan editor…
      </div>
    );
  }
  return (
    <>
      <Toolbar editor={editor} disabled={readOnly} />
      <EditorContent
        editor={editor}
        className="plan-editor min-h-0 flex-1 overflow-y-auto"
      />
    </>
  );
}

type ToolbarEditor = NonNullable<ReturnType<typeof useEditor>>;

type Button = {
  label: string;
  shortcut: string;
  glyph: React.ReactNode;
  active: (e: ToolbarEditor) => boolean;
  run: (e: ToolbarEditor) => void;
  can?: (e: ToolbarEditor) => boolean;
};

// "Mod" is Ctrl on Windows/Linux and Cmd on a Mac; the tooltip says both.
const BUTTONS: Button[][] = [
  [
    {
      label: "Heading 1",
      shortcut: "Mod+Alt+1, or type # then space",
      glyph: "H1",
      active: (e) => e.isActive("heading", { level: 1 }),
      run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: "Heading 2",
      shortcut: "Mod+Alt+2, or type ## then space",
      glyph: "H2",
      active: (e) => e.isActive("heading", { level: 2 }),
      run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Heading 3",
      shortcut: "Mod+Alt+3, or type ### then space",
      glyph: "H3",
      active: (e) => e.isActive("heading", { level: 3 }),
      run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    },
  ],
  [
    {
      label: "Bold",
      shortcut: "Mod+B",
      glyph: <b>B</b>,
      active: (e) => e.isActive("bold"),
      run: (e) => e.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      shortcut: "Mod+I",
      glyph: <i>I</i>,
      active: (e) => e.isActive("italic"),
      run: (e) => e.chain().focus().toggleItalic().run(),
    },
    {
      label: "Inline code",
      shortcut: "Mod+E",
      glyph: <span className="font-mono">{"`"}</span>,
      active: (e) => e.isActive("code"),
      run: (e) => e.chain().focus().toggleCode().run(),
    },
  ],
  [
    {
      label: "Bulleted list",
      shortcut: "Mod+Shift+8, or type - then space",
      glyph: "•",
      active: (e) => e.isActive("bulletList"),
      run: (e) => e.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      shortcut: "Mod+Shift+7, or type 1. then space",
      glyph: "1.",
      active: (e) => e.isActive("orderedList"),
      run: (e) => e.chain().focus().toggleOrderedList().run(),
    },
    {
      label: "Checklist",
      shortcut: "Mod+Shift+9, or type [ ] then space",
      glyph: "☑",
      active: (e) => e.isActive("taskList"),
      run: (e) => e.chain().focus().toggleTaskList().run(),
    },
    {
      label: "Code block",
      shortcut: "Mod+Alt+C, or type ``` then space",
      glyph: <span className="font-mono">{"</>"}</span>,
      active: (e) => e.isActive("codeBlock"),
      run: (e) => e.chain().focus().toggleCodeBlock().run(),
    },
  ],
  [
    {
      label: "Undo",
      shortcut: "Mod+Z",
      glyph: "↶",
      active: () => false,
      can: (e) => e.can().undo(),
      run: (e) => e.chain().focus().undo().run(),
    },
    {
      label: "Redo",
      shortcut: "Mod+Shift+Z",
      glyph: "↷",
      active: () => false,
      can: (e) => e.can().redo(),
      run: (e) => e.chain().focus().redo().run(),
    },
  ],
];

function Toolbar({
  editor,
  disabled,
}: {
  editor: ToolbarEditor;
  disabled: boolean;
}) {
  // The toolbar re-renders as the cursor moves, so each button's on/off state
  // follows what is under it.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      BUTTONS.flat().map((b) => ({
        active: b.active(e),
        can: b.can ? b.can(e) : true,
      })),
    equalityFn: (a, b) =>
      !!b && a.every((x, i) => x.active === b[i].active && x.can === b[i].can),
  });
  let index = 0;
  return (
    <div
      role="toolbar"
      aria-label="Plan formatting"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-1.5"
    >
      {BUTTONS.map((group, g) => (
        <div key={g} className="flex items-center gap-0.5">
          {group.map((b) => {
            const s = state[index++];
            return (
              <button
                key={b.label}
                type="button"
                // Keep the editor's selection when clicking a button.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => b.run(editor)}
                disabled={disabled || !s.can}
                aria-label={b.label}
                aria-pressed={b.can ? undefined : s.active}
                title={`${b.label} (${b.shortcut})`}
                className={`grid h-8 min-w-8 place-items-center rounded-md px-1.5 text-sm hover:bg-surface disabled:opacity-30 ${
                  s.active ? "bg-surface text-foreground" : "text-muted"
                }`}
              >
                {b.glyph}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
