"use client";

import { useEffect, useId } from "react";
import { ProviderKeyCard } from "@/components/provider-key-card";
import {
  PROVIDER_INFO,
  type KeyProvider,
  type KeyStatus,
} from "@/lib/providers";

/**
 * "Add your Groq key": the same card as Settings, in a dialog, opened when a
 * model that needs a key is picked (or a message can't be sent without one).
 * Escape or the backdrop closes it.
 */
export function KeyDialog({
  provider,
  status,
  onSaved,
  onClose,
}: {
  provider: KeyProvider;
  status: KeyStatus;
  /** The key was tested and saved. */
  onSaved: (next: KeyStatus) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/50"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl border border-border bg-background p-4 shadow-xl md:max-w-lg md:rounded-2xl"
      >
        <h2 id={titleId} className="mb-3 text-lg font-semibold">
          Add your {PROVIDER_INFO[provider].label} key
        </h2>
        <ProviderKeyCard
          status={status}
          autoFocus
          onChange={(next) => {
            if (next.last4) onSaved(next);
          }}
        />
        <button
          type="button"
          onClick={onClose}
          className="mt-3 h-11 w-full rounded-xl border border-border text-sm hover:bg-surface"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
