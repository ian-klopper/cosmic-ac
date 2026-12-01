/**
 * How a resolved model choice (src/lib/models.ts) becomes an AI SDK model and
 * its provider options. The registry says which providers and effort levels
 * exist; this is the one place that knows each provider's option shape and
 * how a provider is constructed.
 *
 * A model from another provider needs the user's own key, which the agent
 * reads and decrypts itself (provider-keys.ts) and hands straight to the
 * provider client. It is never put in options, metadata, logs or the stream.
 */
import {
  anthropic,
  type AnthropicLanguageModelOptions,
} from "@ai-sdk/anthropic";
import { createCerebras } from "@ai-sdk/cerebras";
import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { JSONValue, LanguageModel } from "ai";
import type { ResolvedChoice } from "../lib/models.ts";

export function languageModelFor(
  choice: ResolvedChoice,
  apiKey: string | null,
): LanguageModel {
  const id = choice.model.providerModelId;
  if (choice.model.provider === "anthropic") return anthropic(id);
  if (!apiKey) {
    throw new Error(
      `No API key was provided for ${choice.model.provider} (agent bug: the key should have been read first)`,
    );
  }
  switch (choice.model.provider) {
    case "google":
      return createGoogle({ apiKey })(id);
    case "groq":
      return createGroq({ apiKey })(id);
    case "mistral":
      return createMistral({ apiKey })(id);
    case "cerebras":
      return createCerebras({ apiKey })(id);
    case "openrouter":
      return createOpenAICompatible({
        name: "openrouter",
        baseURL: "https://openrouter.ai/api/v1",
        apiKey,
      })(id);
  }
}

export function providerOptionsFor(
  choice: ResolvedChoice,
): Record<string, Record<string, JSONValue>> | undefined {
  const effort = choice.effort
    ? choice.model.efforts[choice.effort]
    : undefined;
  switch (choice.model.provider) {
    case "anthropic":
      return {
        anthropic: {
          // Stream a readable summary of the model's reasoning to the UI.
          thinking: { type: "adaptive", display: "summarized" },
          // Omitted when the model has no effort setting.
          ...(effort
            ? {
                effort: effort as NonNullable<
                  AnthropicLanguageModelOptions["effort"]
                >,
              }
            : {}),
          // If the model declines a request, the API retries it on a
          // fallback model chosen by refusal category.
          fallbacks: "default",
        } satisfies AnthropicLanguageModelOptions,
      };
    case "groq":
      return effort ? { groq: { reasoningEffort: effort } } : undefined;
    case "cerebras":
      return effort ? { cerebras: { reasoningEffort: effort } } : undefined;
    case "google":
      // Gemini takes a thinking budget in tokens (the registry's mapping).
      return effort
        ? {
            google: {
              thinkingConfig: {
                thinkingBudget: Number(effort),
                includeThoughts: true,
              },
            },
          }
        : undefined;
    case "mistral":
    case "openrouter":
      return undefined;
  }
}
