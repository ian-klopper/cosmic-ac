/**
 * The providers a user can add their own API key for (issue #4). Pure data, so
 * the Settings screen, the server actions and the agent share one list.
 * Imported by the Trigger.dev agent: no `@/` imports, no `server-only`.
 */
export const KEY_PROVIDERS = [
  "google",
  "groq",
  "openrouter",
  "mistral",
  "cerebras",
] as const;
export type KeyProvider = (typeof KEY_PROVIDERS)[number];

export function isKeyProvider(value: unknown): value is KeyProvider {
  return (
    typeof value === "string" &&
    (KEY_PROVIDERS as readonly string[]).includes(value)
  );
}

export const PROVIDER_INFO: Record<
  KeyProvider,
  {
    label: string;
    /** Where the user gets a key. */
    keyUrl: string;
    /** Read-only call that proves a key works without spending quota. */
    test: { url: string; header: "authorization" | "x-goog-api-key" };
  }
> = {
  google: {
    label: "Google Gemini",
    keyUrl: "https://aistudio.google.com/apikey",
    test: {
      url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      header: "x-goog-api-key",
    },
  },
  groq: {
    label: "Groq",
    keyUrl: "https://console.groq.com/keys",
    test: {
      url: "https://api.groq.com/openai/v1/models",
      header: "authorization",
    },
  },
  openrouter: {
    label: "OpenRouter",
    keyUrl: "https://openrouter.ai/keys",
    test: { url: "https://openrouter.ai/api/v1/key", header: "authorization" },
  },
  mistral: {
    label: "Mistral",
    keyUrl: "https://console.mistral.ai/api-keys",
    test: { url: "https://api.mistral.ai/v1/models", header: "authorization" },
  },
  cerebras: {
    label: "Cerebras",
    keyUrl: "https://cloud.cerebras.ai/",
    test: { url: "https://api.cerebras.ai/v1/models", header: "authorization" },
  },
};

/** Shown on every key card. */
export const FREE_TIER_PRIVACY_NOTE =
  "Free tiers may use your prompts to improve their products. Don't paste anything sensitive when using a free model.";

/** What the browser may know about a saved key. Never the key itself. */
export type KeyStatus = {
  provider: KeyProvider;
  /** Last four characters, or null when no key is saved. */
  last4: string | null;
  /** ISO time the key was last saved. */
  updatedAt: string | null;
};
