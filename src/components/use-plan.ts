"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { savePlan } from "@/app/actions";
import { callAction, type AppError } from "@/lib/errors";
import { PLAN_MAX_CHARS } from "@/lib/plan";
import type { SavedPlan } from "@/lib/chat-plan";

/** How long after the last keystroke the plan is saved. */
const AUTOSAVE_MS = 800;
/** Matches the database's limit on how many reviewed suggestions it keeps. */
const MAX_RESOLVED = 200;

export type SaveStatus = "saved" | "unsaved" | "saving" | "error";

/**
 * The plan's text and its autosave.
 *
 * Edits are saved shortly after typing stops, one save at a time (a save that
 * is running picks up whatever changed meanwhile). A failed save is never
 * dropped: the status turns to "error" with the failure for the screen, the
 * text stays in the editor, and the next edit or "Try again" saves it. Leaving
 * the page with unsaved text asks first.
 *
 * `enabled` is false while the saved plan couldn't be loaded, so an empty
 * editor can't overwrite a plan that exists but wasn't read.
 */
export function usePlan({
  chatId,
  initial,
  enabled,
}: {
  chatId: string;
  initial: SavedPlan;
  enabled: boolean;
}) {
  const [markdown, setMarkdownState] = useState(initial.markdown);
  const [resolved, setResolvedState] = useState(initial.resolved);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [saveError, setSaveError] = useState<AppError | null>(null);

  const latest = useRef<SavedPlan>(initial);
  const saved = useRef<SavedPlan>(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const enabledRef = useRef(enabled);
  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  const isSaved = () =>
    latest.current.markdown === saved.current.markdown &&
    latest.current.resolved.join("\n") === saved.current.resolved.join("\n");

  /** Save until what the server has matches what's on screen. True if it does. */
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (running.current) return running.current;
    if (!enabledRef.current || isSaved()) return Promise.resolve(true);

    const loop = (async () => {
      while (!isSaved()) {
        const snapshot = latest.current;
        if (snapshot.markdown.length > PLAN_MAX_CHARS) {
          const error: AppError = {
            scope: "client.savePlan",
            errorId: Math.random().toString(36).slice(2, 10),
            message: `The plan is ${snapshot.markdown.length.toLocaleString("en-US")} characters; the limit is ${PLAN_MAX_CHARS.toLocaleString("en-US")}. It isn't saved, and Cosmic can't read it, until you shorten it.`,
            code: "plan_too_long",
            at: new Date().toISOString(),
          };
          console.error(`[${error.scope}] ${error.errorId} ${error.message}`);
          setSaveError(error);
          setStatus("error");
          return false;
        }
        setStatus("saving");
        const result = await callAction("client.savePlan", () =>
          savePlan(chatId, snapshot),
        );
        if (!result.ok) {
          setSaveError(result.error);
          setStatus("error");
          return false;
        }
        saved.current = snapshot;
      }
      setSaveError(null);
      setStatus("saved");
      return true;
    })();
    running.current = loop;
    void loop.then(() => {
      if (running.current === loop) running.current = null;
    });
    return loop;
  }, [chatId]);

  const schedule = useCallback(() => {
    if (!enabledRef.current) return;
    setStatus((s) => (s === "saving" ? s : "unsaved"));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  }, [flush]);

  /** The editor's text changed. */
  const setMarkdown = useCallback(
    (next: string) => {
      if (next === latest.current.markdown) return;
      latest.current = { ...latest.current, markdown: next };
      setMarkdownState(next);
      schedule();
    },
    [schedule],
  );

  /** The user finished with a suggestion (every change accepted or rejected, or dismissed). */
  const markResolved = useCallback(
    (id: string) => {
      if (latest.current.resolved.includes(id)) return;
      const next = [...latest.current.resolved, id].slice(-MAX_RESOLVED);
      latest.current = { ...latest.current, resolved: next };
      setResolvedState(next);
      schedule();
    },
    [schedule],
  );

  /** Replace everything, e.g. after a plan that failed to load loads on a retry. */
  const reset = useCallback((next: SavedPlan) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    latest.current = next;
    saved.current = next;
    setMarkdownState(next.markdown);
    setResolvedState(next.resolved);
    setSaveError(null);
    setStatus("saved");
  }, []);

  // Save when the tab is hidden, and when leaving the chat.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void flush();
    };
  }, [flush]);

  // Closing the tab or reloading with text that isn't saved yet: ask first.
  useEffect(() => {
    if (status === "saved") return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [status]);

  return {
    markdown,
    resolved,
    status,
    saveError,
    setMarkdown,
    markResolved,
    reset,
    /** Save now. Resolves true when everything on screen is saved. */
    flush,
  };
}
