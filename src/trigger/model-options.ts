/**
 * How a resolved model choice (src/lib/models.ts) becomes an AI SDK model and
 * its provider options. The registry says which providers and effort levels
 * exist; this is the one place that knows each provider's option shape.
 */
import {
  anthropic,
  type AnthropicLanguageModelOptions,
} from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";
import type { ResolvedChoice } from "../lib/models";

export function languageModelFor(choice: ResolvedChoice): LanguageModel {
  switch (choice.model.provider) {
    case "anthropic":
      return anthropic(choice.model.providerModelId);
  }
}

export function providerOptionsFor(choice: ResolvedChoice) {
  switch (choice.model.provider) {
    case "anthropic": {
      const effort = choice.effort
        ? choice.model.efforts[choice.effort]
        : undefined;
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
    }
  }
}
