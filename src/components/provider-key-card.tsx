"use client";

import { useId, useState } from "react";
import { removeMyProviderKey, saveMyProviderKey } from "@/app/actions";
import { ErrorNotice } from "@/components/error-notice";
import { callAction, type AppError } from "@/lib/errors";
import {
  FREE_TIER_PRIVACY_NOTE,
  PROVIDER_INFO,
  type KeyStatus,
} from "@/lib/providers";

type Outcome =
  | { kind: "saved" }
  | { kind: "removed" }
  | { kind: "error"; title: string; error: AppError };

/** What went wrong, in the words the user needs, from the error's code. */
function saveFailureTitle(label: string, code: string | undefined) {
  switch (code) {
    case "invalid_key":
      return `${label} rejected this key`;
    case "rate_limited":
      return `${label} is rate limiting this key`;
    case "provider_unreachable":
      return `Couldn't reach ${label}`;
    default:
      return "Couldn't save the key";
  }
}

/**
 * One provider's key: its status, a password field, "Save and test" and
 * "Remove". The key is shown only while it is being typed; once saved, only
 * its last four characters are ever displayed. Every failure is an
 * `ErrorNotice` with Debug info.
 */
export function ProviderKeyCard({
  status,
  onChange,
  autoFocus = false,
}: {
  status: KeyStatus;
  /** Called with the new status after a save or a removal. */
  onChange: (next: KeyStatus) => void;
  autoFocus?: boolean;
}) {
  const info = PROVIDER_INFO[status.provider];
  const inputId = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<"saving" | "removing" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function save() {
    if (!value.trim() || busy) return;
    setBusy("saving");
    setOutcome(null);
    const result = await callAction("client.saveProviderKey", () =>
      saveMyProviderKey(status.provider, value),
    );
    setBusy(null);
    if (!result.ok) {
      setOutcome({
        kind: "error",
        title: saveFailureTitle(info.label, result.error.code),
        error: result.error,
      });
      return;
    }
    // The key has done its job: don't keep it in the page.
    setValue("");
    setOutcome({ kind: "saved" });
    onChange(result.data);
  }

  async function remove() {
    if (busy) return;
    setBusy("removing");
    setOutcome(null);
    const result = await callAction("client.removeProviderKey", () =>
      removeMyProviderKey(status.provider),
    );
    setBusy(null);
    if (!result.ok) {
      setOutcome({
        kind: "error",
        title: "Couldn't remove the key",
        error: result.error,
      });
      return;
    }
    setOutcome({ kind: "removed" });
    onChange(result.data);
  }

  const saved = status.last4 !== null;
  const savedOn = status.updatedAt
    ? new Date(status.updatedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <section
      aria-label={`${info.label} API key`}
      data-testid={`key-card-${status.provider}`}
      className="rounded-2xl border border-border p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{info.label}</h2>
          <p
            className="text-sm text-muted"
            data-testid={`key-status-${status.provider}`}
          >
            {saved
              ? `Added •••• ${status.last4}${savedOn ? ` · ${savedOn}` : ""}`
              : "Not set"}
          </p>
        </div>
        <a
          href={info.keyUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="shrink-0 text-sm text-muted underline"
        >
          Get a key
        </a>
      </div>

      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {info.label} API key
        </label>
        <input
          id={inputId}
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            saved ? "Paste a new key to replace it" : "Paste your key"
          }
          autoComplete="new-password"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          data-1p-ignore
          data-lpignore="true"
          disabled={busy !== null}
          className="h-11 w-full min-w-0 shrink-0 rounded-xl border border-border bg-background px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-foreground sm:w-auto sm:flex-1"
        />
        <button
          type="submit"
          disabled={!value.trim() || busy !== null}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-foreground px-4 text-sm font-medium text-background disabled:opacity-40"
        >
          {busy === "saving" && <Spinner />}
          {busy === "saving" ? "Testing…" : "Save and test"}
        </button>
        {saved && (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={busy !== null}
            className="h-11 rounded-xl border border-border px-4 text-sm hover:bg-surface disabled:opacity-40"
          >
            {busy === "removing" ? "Removing…" : "Remove"}
          </button>
        )}
      </form>

      <p className="mt-2 text-xs text-muted">{FREE_TIER_PRIVACY_NOTE}</p>

      {outcome?.kind === "saved" && (
        <p
          role="status"
          className="mt-2 text-sm text-green-700 dark:text-green-400"
        >
          Saved. The key works.
        </p>
      )}
      {outcome?.kind === "removed" && (
        <p role="status" className="mt-2 text-sm text-muted">
          Key removed. Models that need it will ask for a key again.
        </p>
      )}
      {outcome?.kind === "error" && (
        <ErrorNotice
          className="mt-2"
          title={outcome.title}
          error={outcome.error}
          tone="error"
          onDismiss={() => setOutcome(null)}
        />
      )}
    </section>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-4 animate-spin rounded-full border-2 border-background/40 border-t-background"
    />
  );
}
