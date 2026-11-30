"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { useTriggerChatTransport } from "@trigger.dev/sdk/chat/react";
import {
  createChat,
  getSearchUsage,
  listMyChats,
  loadPlan,
  mintChatAccessToken,
  startChatSession,
} from "@/app/actions";
import { ChatSidebar, MenuIcon } from "@/components/chat-sidebar";
import { ErrorNotice } from "@/components/error-notice";
import { Message, type PlanReview } from "@/components/message";
import { PlanPane } from "@/components/plan-pane";
import { usePlan } from "@/components/use-plan";
import { UnsavedNotice } from "@/components/unsaved-notice";
import { AGENT_PROBLEM_PART, CHAT_AGENT_ID } from "@/lib/chat-config";
import {
  callAction,
  toAppError,
  type ActionResult,
  type AppError,
} from "@/lib/errors";
import type { SavedPlan } from "@/lib/chat-plan";
import type { ChatSummary } from "@/lib/chat-store";
import { PLAN_MAX_CHARS } from "@/lib/plan";
import { describeShortcut, shouldTogglePlanMode } from "@/lib/plan-mode";
import { latestProposal } from "@/lib/plan-proposal";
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
  initialPlan,
  initialChats,
}: {
  userEmail: string | null;
  chatId: string | null;
  initialMessages: UIMessage[];
  /** The chat's saved plan, the load's failure, or null for a chat with none yet. */
  initialPlan: ActionResult<SavedPlan> | null;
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

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
            initialPlan={initialPlan}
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

const EMPTY_PLAN: SavedPlan = { markdown: "", resolved: [] };
const MIN_PANE = 0.3;
const MAX_PANE = 0.75;

/** What the "Improve my plan" button says for the user. */
const IMPROVE_PROMPT = "Please review my plan and suggest improvements.";

function ChatSession({
  chatId,
  initialMessages,
  initialPlan,
  onActivity,
  onAgentProblem,
  usage,
  usageError,
  onRetryUsage,
}: {
  chatId: string;
  initialMessages: UIMessage[];
  initialPlan: ActionResult<SavedPlan> | null;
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

  // --- Planning Mode ---------------------------------------------------
  const [planLoadError, setPlanLoadError] = useState<AppError | null>(
    initialPlan && !initialPlan.ok ? initialPlan.error : null,
  );
  const plan = usePlan({
    chatId,
    initial: initialPlan?.ok ? initialPlan.data : EMPTY_PLAN,
    enabled: planLoadError === null,
  });
  const [planMode, setPlanModeState] = useState(false);
  // Desktop: hide the canvas but stay in the mode. Phone: which tab is showing.
  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<"chat" | "plan">("chat");
  const [paneFraction, setPaneFraction] = useState(0.55);
  const [editorKey, setEditorKey] = useState(0);
  const splitRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const setPlanMode = useCallback((on: boolean) => {
    setPlanModeState(on);
    if (on) {
      setCollapsed(false);
      setTab("plan");
    }
  }, []);

  // Shift+Tab toggles Planning Mode (where it's safe to take the key: lib/plan-mode.ts).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { key, target } = describeShortcut(e);
      if (!shouldTogglePlanMode(key, target)) return;
      e.preventDefault();
      setPlanMode(!planMode);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [planMode, setPlanMode]);

  // Leaving the mode removes the editor, so put the cursor back in the message box.
  const wasPlanMode = useRef(false);
  useEffect(() => {
    if (wasPlanMode.current && !planMode) {
      if (!document.activeElement || document.activeElement === document.body) {
        composerRef.current?.focus();
      }
    }
    wasPlanMode.current = planMode;
  }, [planMode]);

  const retryPlanLoad = useCallback(async () => {
    const result = await callAction("client.loadPlan", () => loadPlan(chatId));
    if (!result.ok) {
      setPlanLoadError(result.error);
      return;
    }
    plan.reset(result.data);
    setEditorKey((k) => k + 1);
    setPlanLoadError(null);
  }, [chatId, plan]);

  const proposal = useMemo(() => latestProposal(messages), [messages]);
  const planReview: PlanReview = {
    latestId: proposal?.id ?? null,
    resolvedIds: plan.resolved,
    planMode,
    onReview: () => setPlanMode(true),
  };
  const showPane = planMode;
  const paneStyle = {
    "--plan-w": `${(paneFraction * 100).toFixed(1)}%`,
  } as CSSProperties;

  function startResize(e: ReactPointerEvent<HTMLDivElement>) {
    const container = splitRef.current;
    if (!container) return;
    e.preventDefault();
    const rect = container.getBoundingClientRect();
    const move = (ev: PointerEvent) =>
      setPaneFraction(
        Math.min(
          MAX_PANE,
          Math.max(MIN_PANE, 1 - (ev.clientX - rect.left) / rect.width),
        ),
      );
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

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
    void sendMessage(
      {
        text: trimmed,
        metadata: {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      },
      {
        // Per-turn data for the agent, not part of the message: it is never
        // saved into the chat or shown in it. Without a readable plan the
        // agent isn't told the mode is on, so it can't mistake "couldn't
        // load" for "empty". A plan over the limit is cut one character past
        // it, which the agent reads as "too long".
        metadata: {
          planMode: planMode && planLoadError === null,
          plan:
            planLoadError === null
              ? plan.markdown.slice(0, PLAN_MAX_CHARS + 1)
              : undefined,
        },
      },
    );
    setInput("");
  }

  function improvePlan() {
    send(IMPROVE_PROMPT);
    setTab("chat");
  }

  return (
    <>
      <PlanBar
        planMode={planMode}
        hasPlan={plan.markdown.trim() !== ""}
        collapsed={collapsed}
        tab={tab}
        onToggle={() => setPlanMode(!planMode)}
        onShowCanvas={() => setCollapsed(false)}
        onTab={setTab}
      />
      <div ref={splitRef} className="flex min-h-0 flex-1">
        <div
          className={`min-h-0 min-w-0 flex-1 flex-col lg:flex ${
            showPane && tab === "plan" ? "hidden" : "flex"
          }`}
        >
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8">
              {messages.length === 0 && planMode ? (
                <div
                  data-testid="plan-mode-empty-chat"
                  className="flex flex-col items-center gap-3 pt-[10vh] text-center"
                >
                  <h1 className="text-3xl font-semibold tracking-tight">
                    Plan first, then ask
                  </h1>
                  <p className="max-w-md text-muted">
                    Write what you&apos;re trying to accomplish on the canvas.
                    Once you have a draft, ask Cosmic to improve it: it will
                    look for gaps and risks, research, and suggest changes you
                    can accept or reject.
                  </p>
                </div>
              ) : messages.length === 0 ? (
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
                    planReview={planReview}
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
              className={`mx-auto flex w-full max-w-3xl items-end gap-2 rounded-3xl border bg-surface p-2 ${
                planMode ? "border-sky-500/60" : "border-border"
              }`}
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
                ref={composerRef}
                rows={1}
                placeholder={
                  planMode
                    ? "Ask Cosmic about your plan (Planning Mode)"
                    : "Message Cosmic"
                }
                aria-label="Message"
                // Shift+Tab in the message box toggles Planning Mode.
                data-plan-shortcut=""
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
        </div>

        {showPane && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the plan canvas"
              aria-valuemin={MIN_PANE * 100}
              aria-valuemax={MAX_PANE * 100}
              aria-valuenow={Math.round(paneFraction * 100)}
              tabIndex={0}
              onPointerDown={startResize}
              onKeyDown={(e) => {
                const step =
                  e.key === "ArrowLeft"
                    ? 0.05
                    : e.key === "ArrowRight"
                      ? -0.05
                      : 0;
                if (!step) return;
                e.preventDefault();
                setPaneFraction((f) =>
                  Math.min(MAX_PANE, Math.max(MIN_PANE, f + step)),
                );
              }}
              className={`hidden w-1.5 shrink-0 cursor-col-resize touch-none bg-border/60 hover:bg-sky-500/60 focus-visible:bg-sky-500 focus-visible:outline-none ${
                collapsed ? "" : "lg:block"
              }`}
            />
            <PlanPane
              className={`w-full border-l border-border lg:w-(--plan-w) ${
                tab === "plan" ? "flex" : "hidden"
              } ${collapsed ? "lg:hidden" : "lg:flex"}`}
              style={paneStyle}
              markdown={plan.markdown}
              resolved={plan.resolved}
              status={plan.status}
              saveError={plan.saveError}
              loadError={planLoadError}
              proposal={proposal}
              agentBusy={busy}
              editorKey={editorKey}
              autoFocus
              onChange={plan.setMarkdown}
              onResolved={plan.markResolved}
              onRetrySave={() => void plan.flush()}
              onRetryLoad={() => void retryPlanLoad()}
              onImprove={improvePlan}
              onHide={() => setCollapsed(true)}
            />
          </>
        )}
      </div>
    </>
  );
}

/**
 * The strip above the chat: the Planning Mode switch, a badge when it's on,
 * and on phones the Chat / Plan tabs (the canvas takes the whole screen there).
 */
function PlanBar({
  planMode,
  hasPlan,
  collapsed,
  tab,
  onToggle,
  onShowCanvas,
  onTab,
}: {
  planMode: boolean;
  hasPlan: boolean;
  collapsed: boolean;
  tab: "chat" | "plan";
  onToggle: () => void;
  onShowCanvas: () => void;
  onTab: (tab: "chat" | "plan") => void;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 ${
        planMode ? "border-sky-500/40 bg-sky-500/5" : "border-border"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        {planMode && (
          <span
            data-testid="plan-mode-badge"
            className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300"
          >
            Planning Mode
          </span>
        )}
        {planMode && (
          <div
            role="tablist"
            aria-label="Chat or plan"
            className="flex rounded-lg border border-border p-0.5 lg:hidden"
          >
            {(["chat", "plan"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => onTab(t)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  tab === t ? "bg-foreground text-background" : "text-muted"
                }`}
              >
                {t === "chat" ? "Chat" : "Plan"}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        {planMode && collapsed && (
          <button
            type="button"
            onClick={onShowCanvas}
            className="hidden rounded-md px-2 py-1 text-xs text-muted hover:bg-surface lg:block"
          >
            Show plan canvas
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={planMode}
          aria-keyshortcuts="Shift+Tab"
          title={
            planMode
              ? "Leave Planning Mode (Shift+Tab). Your plan is kept."
              : hasPlan
                ? "Open Planning Mode and your saved plan (Shift+Tab)"
                : "Plan first: open a canvas to write your plan before asking Cosmic (Shift+Tab)"
          }
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            planMode
              ? "border-sky-500/60 bg-sky-500/15 text-sky-700 dark:text-sky-300"
              : "border-border text-muted hover:bg-surface"
          }`}
        >
          Plan
          {!planMode && hasPlan && (
            <span
              aria-label="You have a saved plan"
              className="size-1.5 rounded-full bg-sky-500"
            />
          )}
          <kbd className="hidden rounded border border-border px-1 font-sans text-[10px] sm:inline">
            Shift+Tab
          </kbd>
        </button>
      </div>
    </div>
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
