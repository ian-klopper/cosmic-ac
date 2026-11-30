"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { useTriggerChatTransport } from "@trigger.dev/sdk/chat/react";
import {
  createChat,
  getSearchUsage,
  listMyChats,
  mintChatAccessToken,
  startChatSession,
} from "@/app/actions";
import { ChatSidebar, MenuIcon } from "@/components/chat-sidebar";
import { ErrorNotice } from "@/components/error-notice";
import { Message } from "@/components/message";
import { UnsavedNotice } from "@/components/unsaved-notice";
import { AGENT_PROBLEM_PART, CHAT_AGENT_ID } from "@/lib/chat-config";
import { callAction, toAppError, type AppError } from "@/lib/errors";
import type { ChatSummary } from "@/lib/chat-store";
import { isLow, type ToolUsage } from "@/lib/tool-quota";
import type { cosmicChat } from "@/trigger/chat";
import type { AgentProblem } from "@/trigger/problems";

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
  const [agentProblems, setAgentProblems] = useState<AgentProblem[]>([]);
  const [listError, setListError] = useState<AppError | null>(null);
  const [usage, setUsage] = useState<ToolUsage | null>(null);
  const [usageError, setUsageError] = useState<AppError | null>(null);
  const [notice, setNotice] = useState<{
    title: string;
    error: AppError;
    tone?: "error" | "warning";
  } | null>(null);

  // Reload the sidebar list. A failure is shown in the sidebar (with a retry),
  // never swallowed. Returns the list, or null if it couldn't be loaded.
  const refreshChats = useCallback(async () => {
    const result = await callAction("client.listChats", listMyChats);
    if (!result.ok) {
      setListError(result.error);
      return null;
    }
    setListError(null);
    setChats(result.data);
    return result.data;
  }, []);

  // Reload how many free web searches are left. A failure is shown under the
  // composer with debug info, never left as a blank or stale number.
  const refreshUsage = useCallback(async () => {
    const result = await callAction("client.getSearchUsage", getSearchUsage);
    if (!result.ok) {
      setUsageError(result.error);
      return;
    }
    setUsageError(null);
    setUsage(result.data);
  }, []);

  useEffect(() => {
    // First load. (Later refreshes go through refreshUsage.)
    let cancelled = false;
    void callAction("client.getSearchUsage", getSearchUsage).then((result) => {
      if (cancelled) return;
      if (result.ok) setUsage(result.data);
      else setUsageError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A reply started or a turn ended: reload the list. After a turn, a chat that
  // still has no title wasn't saved by the agent, so say so.
  const handleActivity = useCallback(
    async (phase: "started" | "finished") => {
      // A turn may have used a search: refresh the count when it ends.
      if (phase === "finished") void refreshUsage();
      const list = await refreshChats();
      if (!list) return;
      const saved = chatId !== null && list.some((c) => c.id === chatId);
      if (saved) setUnsaved(false);
      else if (phase === "finished") setUnsaved(true);
    },
    [chatId, refreshChats, refreshUsage],
  );

  const handleAgentProblem = useCallback((problem: AgentProblem) => {
    console.error(
      `[agent] ${problem.errorId} ${problem.stage}: ${problem.message}`,
      problem,
    );
    setAgentProblems((prev) =>
      prev.some((p) => p.errorId === problem.errorId)
        ? prev
        : [...prev, problem],
    );
  }, []);

  const newChat = useCallback(async () => {
    setNotice(null);
    const result = await callAction("client.createChat", createChat);
    if (!result.ok) {
      setNotice({ title: "Couldn't start a new chat", error: result.error });
      return;
    }
    router.push(`/c/${result.data}`);
  }, [router]);

  useEffect(() => {
    if (initialChatId) return;
    // First visit: mint the first chat and put it in the URL (without a
    // navigation) so a reload reopens it.
    let cancelled = false;
    void callAction("client.createChat", createChat).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setNotice({ title: "Couldn't start a chat", error: result.error });
        return;
      }
      window.history.replaceState(null, "", `/c/${result.data}`);
      setChatId(result.data);
    });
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
      listError={listError}
      onRetryList={() => void refreshChats()}
      onNewChat={newChat}
      onChanged={() => void refreshChats()}
      onNotice={setNotice}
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
        {notice && (
          <ErrorNotice
            className="mx-4 mt-3"
            title={notice.title}
            error={notice.error}
            tone={notice.tone}
            onDismiss={() => setNotice(null)}
          />
        )}
        {(unsaved || agentProblems.length > 0) && (
          <UnsavedNotice chatId={chatId} problems={agentProblems} />
        )}
        {chatId && (
          <ChatSession
            key={chatId}
            chatId={chatId}
            initialMessages={initialMessages}
            onActivity={handleActivity}
            onAgentProblem={handleAgentProblem}
            usage={usage}
            usageError={usageError}
            onRetryUsage={() => void refreshUsage()}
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
  onAgentProblem,
  usage,
  usageError,
  onRetryUsage,
}: {
  chatId: string;
  initialMessages: UIMessage[];
  /** Called when a reply starts and when a turn ends, so the sidebar can catch up. */
  onActivity: (phase: "started" | "finished") => void;
  /** Called when the agent reports that it couldn't save or load this chat. */
  onAgentProblem: (problem: AgentProblem) => void;
  /** Free web searches left this month; null until loaded. */
  usage: ToolUsage | null;
  usageError: AppError | null;
  onRetryUsage: () => void;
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
    // The agent reports save/load failures as a transient data part.
    onData: (part) => {
      if (part.type === AGENT_PROBLEM_PART) {
        onAgentProblem(part.data as AgentProblem);
      }
    },
  });
  const chatError = useMemo(
    () => (error ? toAppError("client.chat", error) : null),
    [error],
  );
  useEffect(() => {
    if (chatError && error) {
      console.error(
        `[client.chat] ${chatError.errorId} ${chatError.message}`,
        error,
      );
    }
  }, [chatError, error]);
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
    // The browser's time zone rides along as message metadata. The agent adds
    // the send time itself (server clock) and keeps the zone only if it's real.
    void sendMessage({
      text: trimmed,
      metadata: { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    });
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
          {chatError && (
            <ErrorNotice
              title="Couldn't get a response"
              error={chatError}
              extra={{ "chat id": chatId, status }}
            />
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
        {usageError && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title="Couldn't load the web search allowance"
            error={usageError}
            tone="warning"
            onRetry={onRetryUsage}
          />
        )}
        <p className="mt-2 text-center text-xs text-muted">
          {usage && <SearchAllowance usage={usage} />}
          Cosmic can make mistakes. Check important info.
        </p>
      </footer>
    </>
  );
}

/** "Free web searches left this month: 412 of 1,000", amber when low or used up. */
function SearchAllowance({ usage }: { usage: ToolUsage }) {
  const fmt = (n: number) => n.toLocaleString("en-US");
  const low = isLow(usage);
  const resets = new Date(`${usage.resetsOn}T00:00:00Z`).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", timeZone: "UTC" },
  );
  return (
    <span
      data-testid="search-allowance"
      className={`mb-1 block ${low ? "font-medium text-amber-600 dark:text-amber-400" : ""}`}
    >
      {usage.remaining === 0
        ? `No free web searches left this month (resets ${resets}).`
        : `Free web searches left this month: ${fmt(usage.remaining)} of ${fmt(usage.limit)}${low ? " (running low)" : ""}`}
    </span>
  );
}
