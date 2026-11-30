"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { useTriggerChatTransport } from "@trigger.dev/sdk/chat/react";
import {
  createChat,
  listMyChats,
  mintChatAccessToken,
  startChatSession,
} from "@/app/actions";
import { ChatSidebar, MenuIcon } from "@/components/chat-sidebar";
import { Message } from "@/components/message";
import { UnsavedNotice } from "@/components/unsaved-notice";
import { CHAT_AGENT_ID } from "@/lib/chat-config";
import type { ChatSummary } from "@/lib/chat-store";
import type { cosmicChat } from "@/trigger/chat";

const SUGGESTIONS = [
  "Explain how transformers work in simple terms",
  "Write a haiku about distributed systems",
  "Help me plan a 3-day trip to Lisbon",
  "What are good habits for writing clean TypeScript?",
];

/**
 * Top-level chat app: the history sidebar (a drawer on phones) next to one
 * saved chat. `chatId` is null only when the user has no chats yet; one is
 * created on mount and put in the URL so a reload reopens it.
 */
export function ChatApp({
  userEmail,
  chatId: initialChatId,
  initialMessages,
  initialChats,
}: {
  userEmail: string | null;
  chatId: string | null;
  initialMessages: UIMessage[];
  initialChats: ChatSummary[];
}) {
  const router = useRouter();
  const [chatId, setChatId] = useState(initialChatId);
  const [chats, setChats] = useState(initialChats);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshChats = useCallback(async () => {
    try {
      setChats(await listMyChats());
    } catch {
      // Keep showing the list we have; the next change retries.
    }
  }, []);

  // A reply started or a turn ended: reload the list. After a turn, a chat that
  // still has no title wasn't saved by the agent, so say so.
  const handleActivity = useCallback(
    async (phase: "started" | "finished") => {
      try {
        const list = await listMyChats();
        setChats(list);
        const saved = chatId !== null && list.some((c) => c.id === chatId);
        if (saved) setUnsaved(false);
        else if (phase === "finished") setUnsaved(true);
      } catch {
        // Keep showing what we have; the next change retries.
      }
    },
    [chatId],
  );

  const newChat = useCallback(async () => {
    setError(null);
    try {
      router.push(`/c/${await createChat()}`);
    } catch {
      // Most likely the session expired: refreshing shows the sign-in screen.
      setError("Couldn't start a new chat. Please refresh and try again.");
    }
  }, [router]);

  useEffect(() => {
    if (initialChatId) return;
    // First visit: mint the first chat and put it in the URL (without a
    // navigation) so a reload reopens it.
    let cancelled = false;
    createChat()
      .then((id) => {
        if (cancelled) return;
        window.history.replaceState(null, "", `/c/${id}`);
        setChatId(id);
      })
      .catch(() =>
        setError("Couldn't start a new chat. Please refresh and try again."),
      );
    return () => {
      cancelled = true;
    };
  }, [initialChatId]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const sidebar = (
    <ChatSidebar
      chats={chats}
      activeChatId={chatId}
      userEmail={userEmail}
      onNewChat={newChat}
      onChanged={refreshChats}
      onClose={() => setDrawerOpen(false)}
    />
  );

  return (
    <div className="flex h-dvh">
      {/* Wide screens: a fixed column. */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface md:block">
        {sidebar}
      </aside>

      {/* Phones: the same sidebar in a drawer. */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="Close chat history"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/50"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Chat history"
            className="absolute inset-y-0 left-0 w-[min(20rem,85vw)] border-r border-border bg-surface shadow-xl"
          >
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-border px-3 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open chat history"
            className="rounded-lg p-2 hover:bg-surface"
          >
            <MenuIcon />
          </button>
          <span className="font-semibold tracking-tight">Cosmic</span>
          <button
            type="button"
            onClick={newChat}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface"
          >
            New chat
          </button>
        </header>
        {error && (
          <p className="p-4 text-center text-sm text-red-500">{error}</p>
        )}
        {unsaved && <UnsavedNotice />}
        {chatId && (
          <ChatSession
            key={chatId}
            chatId={chatId}
            initialMessages={initialMessages}
            onActivity={handleActivity}
          />
        )}
      </div>
    </div>
  );
}

function ChatSession({
  chatId,
  initialMessages,
  onActivity,
}: {
  chatId: string;
  initialMessages: UIMessage[];
  /** Called when a reply starts and when a turn ends, so the sidebar can catch up. */
  onActivity: (phase: "started" | "finished") => void;
}) {
  const transport = useTriggerChatTransport<typeof cosmicChat>({
    task: CHAT_AGENT_ID,
    accessToken: ({ chatId }) => mintChatAccessToken(chatId),
    startSession: ({ chatId }) => startChatSession({ chatId }),
  });

  const { messages, sendMessage, stop, status, error } = useChat({
    id: chatId,
    messages: initialMessages,
    transport,
  });
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // The agent saves the first message (and so the chat's title) before the
  // reply starts streaming: refresh the sidebar then, and again when done.
  const previousStatus = useRef(status);
  useEffect(() => {
    const before = previousStatus.current;
    previousStatus.current = status;
    if (before === status) return;
    if (status === "streaming" && before === "submitted") {
      onActivity("started");
    } else if (
      before !== "ready" &&
      (status === "ready" || status === "error")
    ) {
      onActivity("finished");
    }
  }, [status, onActivity]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    void sendMessage({ text: trimmed });
    setInput("");
  }

  return (
    <>
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center gap-6 pt-[15vh] text-center">
              <h1 className="text-3xl font-semibold tracking-tight">
                What can I help with?
              </h1>
              <div className="grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-xl border border-border p-3 text-left text-sm text-muted hover:bg-surface"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, i) => (
              <Message
                key={m.id}
                message={m}
                isStreaming={
                  status === "streaming" && i === messages.length - 1
                }
              />
            ))
          )}
          {status === "submitted" && (
            <p className="animate-pulse text-sm text-muted">…</p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-500">
              {process.env.NODE_ENV === "development"
                ? `Something went wrong: ${error.message}`
                : "Couldn't get a response. Please try again."}
            </p>
          )}
          <div ref={bottomRef} />
        </div>
      </main>

      <footer className="px-4 pb-4">
        <form
          className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-3xl border border-border bg-surface p-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder="Message Cosmic"
            aria-label="Message"
            className="field-sizing-content max-h-48 min-h-10 flex-1 resize-none bg-transparent px-3 py-2 outline-none"
          />
          {busy ? (
            <button
              type="button"
              onClick={() => void stop()}
              className="h-10 rounded-full bg-foreground px-4 text-sm font-medium text-background"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="h-10 rounded-full bg-foreground px-4 text-sm font-medium text-background disabled:opacity-30"
            >
              Send
            </button>
          )}
        </form>
        <p className="mt-2 text-center text-xs text-muted">
          Cosmic can make mistakes. Check important info.
        </p>
      </footer>
    </>
  );
}
