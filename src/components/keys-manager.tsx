"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { listMyProviderKeys } from "@/app/actions";
import { ErrorNotice } from "@/components/error-notice";
import { ProviderKeyCard } from "@/components/provider-key-card";
import { callAction, type AppError } from "@/lib/errors";
import { KEY_PROVIDERS, type KeyStatus } from "@/lib/providers";

/** The Settings → API keys screen: one card per provider. */
export function KeysManager({
  initialKeys,
  initialError,
}: {
  /** Null when the list couldn't be loaded (`initialError` says why). */
  initialKeys: KeyStatus[] | null;
  initialError?: AppError;
}) {
  const [keys, setKeys] = useState(initialKeys);
  const [error, setError] = useState<AppError | null>(initialError ?? null);

  const reload = useCallback(async () => {
    const result = await callAction(
      "client.listProviderKeys",
      listMyProviderKeys,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setKeys(result.data);
  }, []);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8">
      <Link href="/" className="text-sm text-muted underline">
        ← Back to chat
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">API keys</h1>
      <p className="mt-1 text-sm text-muted">
        Add your own key to use a free model from another provider. Keys are
        encrypted, never shown again after saving (only the last four
        characters), and used only to answer your own chats. Claude models use
        Cosmic&apos;s key and need nothing here.
      </p>

      {error && (
        <ErrorNotice
          className="mt-4"
          title="Couldn't load your saved keys"
          error={error}
          onRetry={() => void reload()}
        />
      )}

      {keys && (
        <div className="mt-6 flex flex-col gap-4">
          {KEY_PROVIDERS.map((provider) => {
            const status = keys.find((k) => k.provider === provider) ?? {
              provider,
              last4: null,
              updatedAt: null,
            };
            return (
              <ProviderKeyCard
                key={provider}
                status={status}
                onChange={(next) =>
                  setKeys((prev) =>
                    (prev ?? []).some((k) => k.provider === next.provider)
                      ? (prev ?? []).map((k) =>
                          k.provider === next.provider ? next : k,
                        )
                      : [...(prev ?? []), next],
                  )
                }
              />
            );
          })}
        </div>
      )}
    </main>
  );
}
