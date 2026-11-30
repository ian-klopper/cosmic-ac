/**
 * Time awareness for the chat agent (issue #9).
 *
 * The agent stamps every user message with the server's clock when it arrives
 * (`metadata.sentAt`), and before each model call it adds a short "time
 * context" block to the model's copy of every user message: when it was sent
 * and how long after the previous one. The block exists only in the model's
 * input. The UI messages (what is saved, streamed and shown) never get it.
 *
 * Imported by the Trigger.dev agent, so it must stay free of `@/` imports.
 */
import type { ModelMessage, UIMessage } from "ai";

/** What the agent records on a user message. `sentAt` is always set by the server. */
export type MessageTime = {
  /** ISO 8601 UTC time the server received the message. */
  sentAt: string;
  /** IANA zone the user was in when they sent it (reported by their browser). */
  timeZone?: string;
};

/** True for an IANA zone name the runtime knows ("Europe/Lisbon", "UTC"). */
export function isValidTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone.length === 0 || zone.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    // Intl throws RangeError for an unknown zone; that is the answer, not a failure.
    return false;
  }
}

/** The time stored on a message, or null if it has none (older chats) or it is malformed. */
export function readMessageTime(message: UIMessage): MessageTime | null {
  const meta = message.metadata;
  if (typeof meta !== "object" || meta === null) return null;
  const { sentAt, timeZone } = meta as Record<string, unknown>;
  if (typeof sentAt !== "string" || Number.isNaN(Date.parse(sentAt))) {
    return null;
  }
  return {
    sentAt,
    timeZone: isValidTimeZone(timeZone) ? timeZone : undefined,
  };
}

/**
 * Stamp the user messages that just arrived. The clock is the server's, so a
 * client can't spoof or skew it; whatever `sentAt` the client sent is dropped.
 * The browser's time zone is kept only if it is a real zone. Other metadata the
 * client sent is dropped too: nothing else reads it.
 *
 * `known` maps the ids of messages the conversation already holds to their
 * saved metadata. A message that is sent again keeps its original stamp rather
 * than getting a new one.
 */
export function stampIncoming<T extends UIMessage>(
  messages: T[],
  now: Date = new Date(),
  known: ReadonlyMap<string, unknown> = new Map(),
): T[] {
  return messages.map((message) => {
    if (message.role !== "user") return message;
    if (known.has(message.id)) {
      return { ...message, metadata: known.get(message.id) };
    }
    const sent = (message.metadata as { timeZone?: unknown } | undefined)
      ?.timeZone;
    const metadata: MessageTime = {
      sentAt: now.toISOString(),
      ...(isValidTimeZone(sent) ? { timeZone: sent } : {}),
    };
    return { ...message, metadata };
  });
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A rough human duration: the two largest non-zero units ("2 days, 3 hours",
 * "5 minutes"). Under a minute (or a negative gap from clock skew) is
 * "less than a minute".
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < MINUTE) return "less than a minute";
  const units: [string, number][] = [
    ["day", Math.floor(ms / DAY)],
    ["hour", Math.floor((ms % DAY) / HOUR)],
    ["minute", Math.floor((ms % HOUR) / MINUTE)],
  ];
  return units
    .filter(([, n]) => n > 0)
    .slice(0, 2)
    .map(([name, n]) => `${n} ${name}${n === 1 ? "" : "s"}`)
    .join(", ");
}

/** "Monday, November 30, 2026 at 2:05 PM GMT+1" in the given zone. */
function formatLocal(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone,
  }).format(date);
}

/**
 * The text the model reads for one user message. `previous` is the time of the
 * user message before it, or null for the first message of the conversation.
 */
export function describeTimeContext(
  current: MessageTime,
  previous: MessageTime | null,
): string {
  const sent = new Date(current.sentAt);
  const zone = current.timeZone ?? "UTC";
  const lines = [
    `Sent: ${formatLocal(sent, zone)} (${zone}${current.timeZone ? "" : ", the user's time zone is unknown"}); UTC ${sent.toISOString()}`,
    previous
      ? `Since the user's previous message: ${formatDuration(sent.getTime() - new Date(previous.sentAt).getTime())}`
      : "This is the first message in the conversation.",
  ];
  return `<time_context>\n${lines.join("\n")}\n</time_context>`;
}

/**
 * Add each user message's time context to the model's copy of the
 * conversation. `uiMessages` supplies the stamps; `modelMessages` is what the
 * agent is about to send the model. Neither input is changed.
 *
 * The block is a separate text part at the start of the user message, derived
 * only from that message and the user message before it, so earlier messages
 * keep byte-identical text from turn to turn and the prompt cache still hits.
 * User messages with no stamp (chats from before this existed) get nothing.
 *
 * Returns `mismatch: true` (and the messages unchanged but for the last user
 * message) when the two lists don't line up, so the caller can report it.
 */
export function withTimeContext(
  modelMessages: ModelMessage[],
  uiMessages: UIMessage[],
): { messages: ModelMessage[]; mismatch: boolean } {
  const times = uiMessages
    .filter((m) => m.role === "user")
    .map((m) => readMessageTime(m));
  const userIdx = modelMessages.flatMap((m, i) =>
    m.role === "user" ? [i] : [],
  );
  const aligned = userIdx.length === times.length;

  // Pair each model user message with its stamp (and the one before it). If the
  // lists don't line up, fall back to the newest stamp on the newest message.
  const pairs = new Map<
    number,
    { current: MessageTime; previous: MessageTime | null }
  >();
  if (aligned) {
    userIdx.forEach((modelIndex, n) => {
      const current = times[n];
      if (current)
        pairs.set(modelIndex, { current, previous: times[n - 1] ?? null });
    });
  } else {
    const last = userIdx.at(-1);
    const current = times.at(-1);
    if (last !== undefined && current) {
      pairs.set(last, { current, previous: times.at(-2) ?? null });
    }
  }

  const messages = modelMessages.map((message, i) => {
    const pair = pairs.get(i);
    if (!pair || message.role !== "user") return message;
    const block = {
      type: "text" as const,
      text: describeTimeContext(pair.current, pair.previous),
    };
    const content =
      typeof message.content === "string"
        ? [block, { type: "text" as const, text: message.content }]
        : [block, ...message.content];
    return { ...message, content };
  });
  return { messages, mismatch: !aligned };
}
