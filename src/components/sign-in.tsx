"use client";

import { useActionState, useEffect, useState } from "react";
import {
  signInWithEmail,
  signInWithGitHub,
  type EmailSignInState,
} from "@/app/auth/actions";

const AUTH_ERRORS: Record<string, string> = {
  callback:
    "That sign-in link is invalid or has expired. Request a new one below.",
  provider: "GitHub sign-in was cancelled or failed. Please try again.",
  oauth: "Couldn't start GitHub sign-in. Please try again.",
};

/** Shown to signed-out visitors in place of the chat. */
export function SignIn({ authError }: { authError?: string }) {
  const [showAuthError, setShowAuthError] = useState(Boolean(authError));
  // Bumping the key remounts the email form, resetting its action state.
  const [emailFormKey, setEmailFormKey] = useState(0);

  useEffect(() => {
    // Drop `?auth_error=` so a reload doesn't show the stale message again.
    if (authError) window.history.replaceState(null, "", "/");
  }, [authError]);

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight">Cosmic</h1>
          <p className="mt-2 text-sm text-muted">Sign in to start chatting.</p>
        </div>

        {showAuthError && authError && (
          <p role="alert" className="text-center text-sm text-red-500">
            {AUTH_ERRORS[authError] ?? AUTH_ERRORS.callback}
          </p>
        )}

        <form
          action={signInWithGitHub}
          onSubmit={() => setShowAuthError(false)}
        >
          <button
            type="submit"
            className="h-11 w-full rounded-full bg-foreground px-4 text-sm font-medium text-background"
          >
            Continue with GitHub
          </button>
        </form>

        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>

        <EmailSignIn
          key={emailFormKey}
          onSubmit={() => setShowAuthError(false)}
          onReset={() => setEmailFormKey((k) => k + 1)}
        />
      </div>
    </main>
  );
}

function EmailSignIn({
  onSubmit,
  onReset,
}: {
  onSubmit: () => void;
  onReset: () => void;
}) {
  const [state, emailAction, sending] = useActionState<
    EmailSignInState,
    FormData
  >(signInWithEmail, { status: "idle" });

  if (state.status === "sent") {
    return (
      <div role="status" className="flex flex-col items-center gap-2 text-sm">
        <p className="text-center">
          Check <span className="font-medium">{state.email}</span> for a sign-in
          link.
        </p>
        <button
          type="button"
          onClick={onReset}
          className="text-muted underline underline-offset-4 hover:text-foreground"
        >
          Use a different email or resend
        </button>
      </div>
    );
  }

  return (
    <form
      action={emailAction}
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
    >
      <label htmlFor="email" className="sr-only">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@example.com"
        className="h-11 rounded-full border border-border bg-surface px-4 text-sm outline-none focus:border-foreground"
      />
      <button
        type="submit"
        disabled={sending}
        className="h-11 rounded-full border border-border px-4 text-sm font-medium hover:bg-surface disabled:opacity-50"
      >
        {sending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {state.status === "error" && (
        <p role="alert" className="text-center text-sm text-red-500">
          {state.message}
        </p>
      )}
    </form>
  );
}
