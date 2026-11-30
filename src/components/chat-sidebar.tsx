"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { deleteChat, renameChat } from "@/app/actions";
import { signOut } from "@/app/auth/actions";
import type { ChatSummary } from "@/lib/chat-store";

/** Title shown for a chat that has no messages yet. */
export const UNTITLED_CHAT = "New chat";

/**
 * The chat history: a "New chat" button, the user's chats newest first (rename
 * and delete on each), and the account footer. Rendered as a fixed column on
 * wide screens and inside a drawer on phones.
 */
export function ChatSidebar({
  chats,
  activeChatId,
  userEmail,
  onNewChat,
  onChanged,
  onClose,
}: {
  chats: ChatSummary[];
  activeChatId: string | null;
  userEmail: string | null;
  onNewChat: () => void;
  /** Called after a rename or delete so the list can be reloaded. */
  onChanged: () => void;
  /** Called when the user picks something that should dismiss the drawer. */
  onClose: () => void;
}) {
  const router = useRouter();

  // The open chat has no title until its first message: show it anyway, so
  // the sidebar always says where you are.
  const rows =
    activeChatId && !chats.some((c) => c.id === activeChatId)
      ? [{ id: activeChatId, title: UNTITLED_CHAT }, ...chats]
      : chats;

  return (
    <nav
      aria-label="Chat history"
      className="flex h-full min-h-0 w-full flex-col"
    >
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <span className="font-semibold tracking-tight">Cosmic</span>
      </div>
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-background"
        >
          <PlusIcon />
          New chat
        </button>
      </div>

      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-1">
        {rows.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted">No chats yet.</li>
        )}
        {rows.map((chat) => (
          <ChatRow
            key={chat.id}
            chat={chat}
            active={chat.id === activeChatId}
            isDraft={!chats.some((c) => c.id === chat.id)}
            onNavigate={onClose}
            onChanged={onChanged}
            onDeleted={() => {
              onChanged();
              // Deleting the chat you're looking at: go to the latest one.
              if (chat.id === activeChatId) router.push("/");
            }}
          />
        ))}
      </ul>

      <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
        <span className="min-w-0 truncate text-sm text-muted">
          {userEmail ?? "Signed in"}
        </span>
        <form action={signOut}>
          <button
            type="submit"
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-background"
          >
            Sign out
          </button>
        </form>
      </div>
    </nav>
  );
}

type Mode = "idle" | "renaming" | "confirmingDelete";

function ChatRow({
  chat,
  active,
  isDraft,
  onNavigate,
  onChanged,
  onDeleted,
}: {
  chat: ChatSummary;
  active: boolean;
  /** The open chat that has no messages yet: nothing to rename or delete. */
  isDraft: boolean;
  onNavigate: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [draft, setDraft] = useState(chat.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  function startRename() {
    cancelled.current = false;
    setDraft(chat.title);
    setError(null);
    setMode("renaming");
  }

  async function saveRename() {
    if (cancelled.current || busy) return;
    const title = draft.trim();
    if (!title || title === chat.title) {
      setMode("idle");
      return;
    }
    setBusy(true);
    try {
      await renameChat(chat.id, title);
      setMode("idle");
      onChanged();
    } catch {
      setError("Couldn't rename. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    try {
      await deleteChat(chat.id);
      onDeleted();
    } catch {
      setError("Couldn't delete. Try again.");
      setBusy(false);
    }
  }

  if (mode === "confirmingDelete") {
    return (
      <li className="rounded-lg bg-background px-3 py-2 text-sm">
        <p className="truncate">
          Delete <span className="font-medium">{chat.title}</span>?
        </p>
        <p className="text-xs text-muted">This can&apos;t be undone.</p>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={confirmDelete}
            disabled={busy}
            className="rounded-md bg-red-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
          >
            {busy ? "Deleting…" : "Delete"}
          </button>
          <button
            type="button"
            onClick={() => setMode("idle")}
            disabled={busy}
            className="rounded-md border border-border px-3 py-1 text-xs hover:bg-surface"
          >
            Cancel
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-1 text-xs text-red-500">
            {error}
          </p>
        )}
      </li>
    );
  }

  if (mode === "renaming") {
    return (
      <li className="px-1">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveRename();
          }}
        >
          <input
            autoFocus
            value={draft}
            maxLength={80}
            aria-label="Chat title"
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => void saveRename()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancelled.current = true;
                setMode("idle");
              }
            }}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground"
          />
        </form>
        {error && (
          <p role="alert" className="px-1 pt-1 text-xs text-red-500">
            {error}
          </p>
        )}
      </li>
    );
  }

  return (
    <li
      className={`group relative flex items-center rounded-lg ${
        active ? "bg-background" : "hover:bg-background"
      }`}
    >
      <Link
        href={`/c/${chat.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={chat.title}
        className={`min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm ${
          active ? "font-medium" : ""
        } ${isDraft ? "text-muted" : ""}`}
      >
        {chat.title}
      </Link>
      {!isDraft && (
        <div className="flex shrink-0 pr-1 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
          <button
            type="button"
            onClick={startRename}
            aria-label={`Rename ${chat.title}`}
            className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-foreground"
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setMode("confirmingDelete");
            }}
            aria-label={`Delete ${chat.title}`}
            className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-red-500"
          >
            <TrashIcon />
          </button>
        </div>
      )}
    </li>
  );
}

const iconProps = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function PlusIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg {...iconProps}>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
    </svg>
  );
}

export function MenuIcon() {
  return (
    <svg {...iconProps} width={20} height={20}>
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}
