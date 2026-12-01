import { chat } from "@trigger.dev/sdk/ai";
import { logger, tags } from "@trigger.dev/sdk";
import { z } from "zod";
import { AGENT_PROBLEM_PART, CHAT_AGENT_ID } from "../lib/chat-config";
import {
  keyProviderOf,
  resolveModel,
  type AnswerInfo,
  type ResolvedChoice,
} from "../lib/models";
import { stampIncoming, withTimeContext } from "../lib/time-context";
import { withToolBudget, type ToolUsage } from "../lib/tool-quota";
import { toAppError, logError } from "../lib/errors";
import type { KeyProvider } from "../lib/providers";
import { describeModelError, encodeAgentError } from "../lib/provider-errors";
import { agentStopConditions, stepTokens } from "./guards";
import { languageModelFor, providerOptionsFor } from "./model-options";
import { takeProblems } from "./problems";
import { ProviderKeyMissingError, readProviderKey } from "./provider-keys";
import { systemPromptFor } from "./system-prompt";
import { readWebSearchUsage } from "./tools/quota";
import { postgresQuotaStore } from "./tools/quota-store";
import { chatTools } from "./tools/tools";
import { supabaseTranscriptStorage } from "./transcript-storage";

/**
 * The chat agent. Each conversation runs as one long-lived Trigger.dev task:
 * it wakes when a message arrives and survives refreshes, deploys and crashes.
 * The conversation is saved to Postgres by `supabaseTranscriptStorage`, so it
 * can be reopened and continued later, even by a fresh run.
 */
export const cosmicChat = chat.agent({
  id: CHAT_AGENT_ID,
  // What the browser sends with every turn: the model and effort the user
  // picked. Kept loose on purpose: the registry check below rejects a bad id
  // with an error that names it, instead of a generic schema failure. It is
  // never trusted: the model and effort are looked up in the registry.
  clientDataSchema: z.object({
    model: z.string().optional(),
    effort: z.string().optional(),
  }),
  storage: supabaseTranscriptStorage,
  // Declared here too so the runtime can re-run each tool's output mapping when
  // it rebuilds earlier turns from saved history.
  tools: chatTools,
  // Stamp each incoming user message with the server's clock. This runs before
  // the message is accumulated and saved, so `metadata.sentAt` is part of the
  // history that is stored and reloaded (time-context.ts).
  onValidateMessages: ({ messages }) =>
    stampIncoming(
      messages,
      new Date(),
      // A message the conversation already holds keeps its original stamp.
      new Map(chat.history.all().map((m) => [m.id, m.metadata])),
    ),
  // Saving and loading can't reach the browser themselves, and the runtime only
  // logs their failures. Tell the user here, while the stream is still open:
  // a transient part the UI shows as debug info (it isn't stored in the chat).
  onBeforeTurnComplete: async ({ chatId, writer }) => {
    for (const problem of takeProblems(chatId)) {
      writer.write({
        type: AGENT_PROBLEM_PART,
        data: problem,
        transient: true,
      });
    }
  },
  run: async ({ messages, signal, streamText, tools, chatId, clientData }) => {
    const choice = chooseModel(chatId, clientData);
    const keyProvider = keyProviderOf(choice.model);
    const apiKey = keyProvider ? await loadKey(chatId, keyProvider) : null;
    stampAnswer(chatId, choice, apiKey ?? undefined);

    // The model's copy of the conversation gets a hidden time-context block on
    // each user message. The UI messages (saved, streamed, shown) are untouched.
    const withTime = withTimeContext(messages, chat.history.all());
    if (withTime.mismatch) {
      logger.warn(
        "Time context: user messages and model messages didn't line up; only the newest message got a time",
        { chatId },
      );
    }

    // How many free web searches are left, for the model's eyes only. If it
    // can't be read, say so in the log and to the model (webSearch also
    // refuses, visibly, until it can be counted).
    let usage: ToolUsage | null = null;
    try {
      usage = await readWebSearchUsage(postgresQuotaStore);
    } catch (err) {
      const error = toAppError("agent.quota", err);
      logError(error, err);
      logger.error("Couldn't read the free web-search count", {
        ...error,
        chatId,
      });
    }

    return streamText({
      model: languageModelFor(choice, apiKey),
      system: systemPromptFor(choice.model.supportsTools),
      // A model without tools runs with no tools and no search-budget block.
      messages: choice.model.supportsTools
        ? withToolBudget(withTime.messages, usage)
        : withTime.messages,
      tools: choice.model.supportsTools ? tools : undefined,
      abortSignal: signal,
      // Free providers: surface a rate limit or rejected key at once instead
      // of retrying (Claude keeps the SDK's default retries).
      ...(keyProvider ? { maxRetries: 0 } : {}),
      onStepFinish: (step) => {
        // Some providers omit token usage, which leaves the token budget
        // blind: only the step cap bounds the turn then. Say so.
        if (keyProvider && stepTokens(step.usage) === 0) {
          logger.warn(
            "Provider reported no token usage; the token budget can't apply, only the step cap does",
            { chatId, model: choice.model.id },
          );
        }
      },
      // A step cap and a token budget bound a runaway search/fetch loop.
      stopWhen: agentStopConditions(),
      providerOptions: providerOptionsFor(choice),
    });
  },
});

/**
 * The model and effort for this turn, from what the browser sent. An id that
 * isn't in the registry (a tampered or stale tab) fails the turn with an error
 * that names it, logged with an id; nothing falls back silently.
 */
function chooseModel(
  chatId: string,
  clientData: { model?: string; effort?: string } | undefined,
): ResolvedChoice {
  try {
    const choice = resolveModel({
      modelId: clientData?.model,
      effort: clientData?.effort,
    });
    if (choice.clampedFrom) {
      logger.warn(
        "Effort not supported by the model; using the closest level",
        {
          chatId,
          model: choice.model.id,
          requested: choice.clampedFrom,
          effort: choice.effort,
        },
      );
    }
    return choice;
  } catch (err) {
    const error = toAppError("agent.model", err);
    logError(error, err);
    logger.error("Rejected the model choice for this turn", {
      ...error,
      chatId,
    });
    throw err;
  }
}

/**
 * Record which model answers: in the run trace, as run tags, and (through the
 * stream) on the assistant message so the label survives a reload. If the API
 * retried a declined request on a fallback model, `answeredBy` names the one
 * that really answered.
 */
function stampAnswer(chatId: string, choice: ResolvedChoice, apiKey?: string) {
  const base: AnswerInfo = {
    model: choice.model.id,
    effort: choice.effort,
    ...(choice.clampedFrom ? { requestedEffort: choice.clampedFrom } : {}),
  };
  logger.info("Model for this turn", { chatId, ...base });
  try {
    void tags.add([
      `model:${choice.model.id}`,
      ...(choice.effort ? [`effort:${choice.effort}`] : []),
    ]);
  } catch (err) {
    const error = toAppError("agent.tags", err);
    logError(error, err);
    logger.warn("Couldn't tag the run with the model", { ...error, chatId });
  }

  let answeredBy: string | undefined;
  const provider = keyProviderOf(choice.model);
  chat.setUIMessageStreamOptions({
    // A failed model call becomes plain-language text the browser can show
    // (and tag-parse to offer "Update your key"). It never contains the key.
    onError: (err) => {
      if (!provider) {
        const error = toAppError("agent.model", err);
        logError(error, err);
        logger.error("Model call failed", { ...error, chatId });
        return error.message;
      }
      const described = describeModelError(provider, err, apiKey);
      logger.error("Model call failed", {
        chatId,
        model: choice.model.id,
        code: described.code,
        message: described.message,
      });
      console.error(
        `[agent.model] ${described.code} ${choice.model.id}: ${described.message}`,
      );
      return encodeAgentError(described);
    },
    messageMetadata: ({ part }) => {
      if (part.type === "finish-step") {
        const used = part.response.modelId;
        if (used && used !== choice.model.providerModelId) answeredBy = used;
        return undefined;
      }
      if (part.type === "start" || part.type === "finish") {
        return { ...base, ...(answeredBy ? { answeredBy } : {}) };
      }
      return undefined;
    },
  });
}

/**
 * The user's key for a free provider, read and decrypted here, held in memory
 * for this turn. A missing key fails the turn with a tagged message (the
 * browser turns it into "Add your key"); any other failure is logged with an
 * error id and rethrown. Nothing falls back to another provider.
 */
async function loadKey(chatId: string, provider: KeyProvider): Promise<string> {
  try {
    return await readProviderKey(chatId, provider);
  } catch (err) {
    const error = toAppError("agent.providerKey", err);
    logError(error, err);
    logger.error("Couldn't read the provider key for this turn", {
      ...error,
      chatId,
      provider,
    });
    if (err instanceof ProviderKeyMissingError) {
      throw new Error(
        encodeAgentError({
          code: "provider_key_missing",
          provider,
          message: err.message,
        }),
      );
    }
    throw err;
  }
}
