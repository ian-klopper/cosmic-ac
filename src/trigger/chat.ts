import { chat } from "@trigger.dev/sdk/ai";
import { anthropic } from "@ai-sdk/anthropic";
import { stepCountIs } from "ai";
import { AGENT_PROBLEM_PART, CHAT_AGENT_ID } from "../lib/chat-config";
import { takeProblems } from "./problems";
import { supabaseTranscriptStorage } from "./transcript-storage";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5";

const SYSTEM_PROMPT = `You are Cosmic, a helpful, knowledgeable assistant.
Answer clearly and directly. Use Markdown for structure when it helps (lists, tables, code blocks with a language tag), and keep casual replies short.`;

/**
 * The chat agent. Each conversation runs as one long-lived Trigger.dev task:
 * it wakes when a message arrives and survives refreshes, deploys and crashes.
 * The conversation is saved to Postgres by `supabaseTranscriptStorage`, so it
 * can be reopened and continued later, even by a fresh run.
 */
export const cosmicChat = chat.agent({
  id: CHAT_AGENT_ID,
  storage: supabaseTranscriptStorage,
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
  run: async ({ messages, signal, streamText }) => {
    return streamText({
      model: anthropic(MODEL),
      system: SYSTEM_PROMPT,
      messages,
      abortSignal: signal,
      stopWhen: stepCountIs(15),
      providerOptions: {
        anthropic: {
          // Stream a readable summary of the model's reasoning to the UI.
          thinking: { type: "adaptive", display: "summarized" },
          effort: "medium",
          // If the model declines a request, the API retries it on a
          // fallback model chosen by refusal category.
          fallbacks: "default",
        },
      },
    });
  },
});
