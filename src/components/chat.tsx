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
  listMyProviderKeys,
  mintChatAccessToken,
  setChatModel,
  startChatSession,
} from "@/app/actions";
import { ChatSidebar, MenuIcon } from "@/components/chat-sidebar";
import { ErrorNotice } from "@/components/error-notice";
import { Message } from "@/components/message";
import { KeyDialog } from "@/components/key-dialog";
import { Badge, ModelPicker, type Choice } from "@/components/model-picker";
import { UnsavedNotice } from "@/components/unsaved-notice";
import { AGENT_PROBLEM_PART, CHAT_AGENT_ID } from "@/lib/chat-config";
import { callAction, toAppError, type AppError } from "@/lib/errors";
import { getModel, keyProviderOf } from "@/lib/models";
import { parseAgentError } from "@/lib/provider-errors";
import {
  PROVIDER_INFO,
  type KeyProvider,
  type KeyStatus,
} from "@/lib/providers";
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
  initialChoice,
  choiceWarning,
  choiceError,
}: {
  userEmail: string | null;
  chatId: string | null;
  initialMessages: UIMessage[];
  initialChats: ChatSummary[];
  /** The model and effort this chat opens on (the default for a brand-new user). */
  initialChoice: Choice;
  /** The saved model was removed, so the chat opened on the default: say so. */
  choiceWarning?: string;
  /** The saved choice couldn't be read: shown in the composer with Debug info. */
  choiceError?: AppError;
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
            initialChoice={initialChoice}
            choiceWarning={choiceWarning}
            choiceError={choiceError}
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
  initialChoice,
  choiceWarning,
  choiceError,
  onActivity,
  onAgentProblem,
  usage,
  usageError,
  onRetryUsage,
}: {
  chatId: string;
  initialMessages: UIMessage[];
  initialChoice: Choice;
  choiceWarning?: string;
  choiceError?: AppError;
  /** Called when a reply starts and when a turn ends, so the sidebar can catch up. */
  onActivity: (phase: "started" | "finished") => void;
  /** Called when the agent reports that it couldn't save or load this chat. */
  onAgentProblem: (problem: AgentProblem) => void;
  /** Free web searches left this month; null until loaded. */
  usage: ToolUsage | null;
  usageError: AppError | null;
  onRetryUsage: () => void;
}) {
  // The model and effort for the next message. Sent with every turn as client
  // data; the agent checks it against its own list and never trusts it.
  const [choice, setChoice] = useState<Choice>(initialChoice);
  const [saving, setSaving] = useState(false);
  const [pickError, setPickError] = useState<AppError | null>(null);

  // Which provider keys the user has (status only), for the picker's badges and
  // the "needs a key" flow. A failed load is shown, never an empty menu.
  const [keys, setKeys] = useState<KeyStatus[] | null>(null);
  const [keysError, setKeysError] = useState<AppError | null>(null);
  const [keyDialog, setKeyDialog] = useState<{
    provider: KeyProvider;
    then?: Choice;
  } | null>(null);
  const [missingKey, setMissingKey] = useState<KeyProvider | null>(null);
  const hasKey = (p: KeyProvider) =>
    keys?.find((k) => k.provider === p)?.last4 != null;

  const loadKeys = useCallback(async () => {
    const result = await callAction(
      "client.listProviderKeys",
      listMyProviderKeys,
    );
    if (!result.ok) {
      setKeysError(result.error);
      return null;
    }
    setKeysError(null);
    setKeys(result.data);
    return result.data;
  }, []);
  useEffect(() => {
    let cancelled = false;
    void callAction("client.listProviderKeys", listMyProviderKeys).then(
      (result) => {
        if (cancelled) return;
        if (result.ok) setKeys(result.data);
        else setKeysError(result.error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  const [warning, setWarning] = useState<AppError | null>(() =>
    choiceWarning
      ? {
          scope: "client.model",
          errorId: "n/a",
          message: choiceWarning,
          code: "model_removed",
          at: new Date().toISOString(),
        }
      : null,
  );

  const transport = useTriggerChatTransport<typeof cosmicChat>({
    task: CHAT_AGENT_ID,
    accessToken: ({ chatId }) => mintChatAccessToken(chatId),
    startSession: ({ chatId }) => startChatSession({ chatId }),
    clientData: {
      model: choice.modelId,
      ...(choice.effort ? { effort: choice.effort } : {}),
    },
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
  // The agent tags failures about a provider key ("[provider_key_rejected:groq]
  // …") so the notice can offer a button to fix the key.
  const chatError = useMemo(() => {
    if (!error) return null;
    const app = toAppError("client.chat", error);
    const parsed = parseAgentError(app.message);
    return {
      app: { ...app, message: parsed.message, code: parsed.code ?? app.code },
      provider: parsed.provider,
      code: parsed.code,
    };
  }, [error]);
  useEffect(() => {
    if (chatError && error) {
      console.error(
        `[client.chat] ${chatError.app.errorId} ${chatError.app.message}`,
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

  // Switch model/effort. Shown at once, saved for this chat, and put back (with
  // the reason on screen) if the save fails. Works while a reply streams: it
  // applies to the next message.
  async function pick(next: Choice) {
    const before = choice;
    setChoice(next);
    setPickError(null);
    setWarning(null);
    setSaving(true);
    const result = await callAction("client.setChatModel", () =>
      setChatModel(chatId, next.modelId, next.effort),
    );
    setSaving(false);
    if (!result.ok) {
      setChoice(before);
      setPickError(result.error);
      return;
    }
    setChoice({ modelId: result.data.modelId, effort: result.data.effort });
  }

  // A model that needs a key opens the add-key dialog instead of being picked
  // without one; the pick completes once the key is saved.
  function choose(next: Choice) {
    const model = getModel(next.modelId);
    const provider = model ? keyProviderOf(model) : null;
    if (provider && !hasKey(provider)) {
      setKeyDialog({ provider, then: next });
      return;
    }
    void pick(next);
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    // The key may have been removed in another tab: check before sending, and
    // keep the message in the box if it can't go.
    const model = getModel(choice.modelId);
    const provider = model ? keyProviderOf(model) : null;
    if (provider) {
      const fresh = await loadKeys();
      if (!fresh) return;
      if (!fresh.find((k) => k.provider === provider)?.last4) {
        setMissingKey(provider);
        return;
      }
      setMissingKey(null);
    }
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
              title={
                chatError.provider
                  ? `Couldn't get a response from ${PROVIDER_INFO[chatError.provider].label}`
                  : "Couldn't get a response"
              }
              error={chatError.app}
              action={
                chatError.provider &&
                (chatError.code === "provider_key_rejected" ||
                  chatError.code === "provider_key_missing") ? (
                  <button
                    type="button"
                    onClick={() =>
                      setKeyDialog({ provider: chatError.provider! })
                    }
                    className="rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background"
                  >
                    {chatError.code === "provider_key_missing"
                      ? "Add"
                      : "Update"}{" "}
                    your {PROVIDER_INFO[chatError.provider].label} key
                  </button>
                ) : undefined
              }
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
          <ModelPicker
            choice={choice}
            onChange={choose}
            badges={(m) => {
              const p = keyProviderOf(m);
              return p ? (
                <Badge>{hasKey(p) ? "Key added" : "Needs key"}</Badge>
              ) : null;
            }}
            streaming={busy}
            saving={saving}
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
        {missingKey && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title={`Your message wasn't sent: no ${PROVIDER_INFO[missingKey].label} key`}
            error={{
              scope: "client.send",
              errorId: "n/a",
              message: `This chat uses a ${PROVIDER_INFO[missingKey].label} model, but no ${PROVIDER_INFO[missingKey].label} key is saved (it may have been removed in another tab). Add the key, or pick another model.`,
              code: "provider_key_missing",
              at: new Date().toISOString(),
            }}
            extra={{ "chat id": chatId }}
            action={
              <button
                type="button"
                onClick={() => setKeyDialog({ provider: missingKey })}
                className="rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background"
              >
                Add your {PROVIDER_INFO[missingKey].label} key
              </button>
            }
            onDismiss={() => setMissingKey(null)}
          />
        )}
        {keysError && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title="Couldn't check your API keys"
            error={keysError}
            tone="warning"
            onRetry={() => void loadKeys()}
          />
        )}
        {warning && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title="Model no longer available"
            error={warning}
            extra={{ "chat id": chatId }}
            tone="warning"
            onDismiss={() => setWarning(null)}
          />
        )}
        {(pickError ?? choiceError) && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title={
              pickError
                ? "Couldn't save the model choice"
                : "Couldn't load this chat's model choice"
            }
            error={(pickError ?? choiceError)!}
            extra={{ "chat id": chatId }}
            tone="warning"
            onDismiss={pickError ? () => setPickError(null) : undefined}
          />
        )}
        {usageError && (
          <ErrorNotice
            className="mx-auto mt-2 max-w-3xl"
            title="Couldn't load the web search allowance"
            error={usageError}
            tone="warning"
            onRetry={onRetryUsage}
          />
        )}
        {keyDialog && (
          <KeyDialog
            provider={keyDialog.provider}
            status={
              keys?.find((k) => k.provider === keyDialog.provider) ?? {
                provider: keyDialog.provider,
                last4: null,
                updatedAt: null,
              }
            }
            onClose={() => setKeyDialog(null)}
            onSaved={(next) => {
              setKeys((prev) => [
                ...(prev ?? []).filter((k) => k.provider !== next.provider),
                next,
              ]);
              setMissingKey(null);
              const then = keyDialog.then;
              setKeyDialog(null);
              if (then) void pick(then);
            }}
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
