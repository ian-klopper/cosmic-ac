"use client";

import { useEffect } from "react";
import { DebugInfo } from "@/components/error-notice";

/**
 * Last-resort boundary for errors while rendering a page (for example the
 * database being unreachable when loading a chat). Next.js hides the real
 * message in production, so this shows the digest to match against server logs.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[page] render failed", error);
  }, [error]);

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-3 text-sm [overflow-wrap:anywhere] text-muted">
          {error.message}
        </p>
        <div className="mt-2 text-left">
          <DebugInfo
            text={[
              `message: ${error.message}`,
              `name: ${error.name}`,
              error.digest ? `digest: ${error.digest}` : "",
              `time: ${new Date().toISOString()}`,
              "The digest matches the server log line for this failure.",
            ]
              .filter(Boolean)
              .join("\n")}
          />
        </div>
        <button
          type="button"
          onClick={reset}
          className="mt-4 rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
