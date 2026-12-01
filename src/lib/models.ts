/**
 * The models a chat can use, and how hard each is asked to work (issue #4).
 *
 * One hand-curated table is the single source of truth for the picker in the
 * browser and for the chat agent, so the browser can never introduce a model
 * id: anything it sends is looked up here, and an id that isn't in the table
 * is rejected (see `resolveModel`).
 *
 * Imported by the Trigger.dev agent, so it must stay free of `@/` imports and
 * `server-only`.
 */

import type { KeyProvider } from "./providers";

/** How much work to put into a turn. Plain names for the UI live in `EFFORT_INFO`. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const EFFORT_INFO: Record<
  Effort,
  { label: string; description: string }
> = {
  low: {
    label: "Low",
    description: "Quick and cheap: short reasoning, few tool calls, terse.",
  },
  medium: {
    label: "Medium",
    description: "Balanced. A good default for most chats.",
  },
  high: {
    label: "High",
    description: "Reasons carefully and checks its work. Slower, more tokens.",
  },
  xhigh: {
    label: "Extra high",
    description: "Very thorough. Much slower and costlier. For hard problems.",
  },
  max: {
    label: "Max",
    description: "The deepest setting. Slowest and costliest. Rarely needed.",
  },
};

export type Provider = "anthropic" | KeyProvider;

/** The provider whose user-supplied key the model needs, or null (Claude uses the shared key). */
export function keyProviderOf(model: ModelDef): KeyProvider | null {
  return model.provider === "anthropic" ? null : model.provider;
}

export type ModelDef = {
  /** Our id. This is what the browser sends and what is saved on a chat. */
  id: string;
  provider: Provider;
  /** The id the provider's API expects. */
  providerModelId: string;
  label: string;
  /** Short name for the chip and the answer label, e.g. "Opus 5.5". */
  shortLabel: string;
  description: string;
  free: boolean;
  /** False: the model runs without web tools (and the picker says so). */
  supportsTools: boolean;
  supportsImages: boolean;
  /**
   * The effort levels this model supports, each mapped to the value the
   * provider's option expects. Empty: the model has no effort setting.
   */
  efforts: Partial<Record<Effort, string>>;
};

const ALL_EFFORTS: Partial<Record<Effort, string>> = {
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

/**
 * Curated by hand, not fetched from providers. Effort support for the Claude
 * models comes from the capability matrix in @ai-sdk/anthropic (every 5-series
 * model lists low, medium, high, xhigh and max).
 */
export const MODELS: readonly ModelDef[] = [
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    providerModelId: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    shortLabel: "Opus 5.5",
    description: "Most capable all-rounder. The default.",
    free: false,
    supportsTools: true,
    supportsImages: true,
    efforts: ALL_EFFORTS,
  },
  {
    id: "claude-sonnet-5-5",
    provider: "anthropic",
    providerModelId: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    shortLabel: "Sonnet 5.5",
    description: "Fast and strong for everyday work.",
    free: false,
    supportsTools: true,
    supportsImages: true,
    efforts: ALL_EFFORTS,
  },
  {
    id: "claude-haiku-5-5",
    provider: "anthropic",
    providerModelId: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    shortLabel: "Haiku 5.5",
    description: "Fastest and cheapest. Best for quick questions.",
    free: false,
    supportsTools: true,
    supportsImages: true,
    efforts: ALL_EFFORTS,
  },
  {
    id: "claude-fable-5-2",
    provider: "anthropic",
    providerModelId: "claude-fable-5-2",
    label: "Claude Fable 5.2",
    shortLabel: "Fable 5.2",
    description: "Newest model, and likely the priciest.",
    free: false,
    supportsTools: true,
    supportsImages: true,
    efforts: ALL_EFFORTS,
  },
  // Free models (the user's own key). These rows were filled from the
  // providers' public docs and have NOT been checked with a live call: free
  // tiers, model ids and tool support change often. Re-check each against its
  // provider before relying on it (see the PR notes).
  {
    id: "groq-gpt-oss-120b",
    provider: "groq",
    providerModelId: "openai/gpt-oss-120b",
    label: "GPT-OSS 120B (Groq)",
    shortLabel: "GPT-OSS 120B",
    description: "Open-weight reasoning model on Groq's fast hardware.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    efforts: { low: "low", medium: "medium", high: "high" },
  },
  {
    id: "groq-llama-3-3-70b",
    provider: "groq",
    providerModelId: "llama-3.3-70b-versatile",
    label: "Llama 3.3 70B (Groq)",
    shortLabel: "Llama 3.3 70B",
    description: "Fast general-purpose open model.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    efforts: {},
  },
  {
    id: "gemini-2-5-flash",
    provider: "google",
    providerModelId: "gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    shortLabel: "Gemini 2.5 Flash",
    description: "Google's fast model. Effort sets its thinking budget.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    // Gemini takes a thinking budget (tokens), not a level.
    efforts: { low: "1024", medium: "8192", high: "24576" },
  },
  {
    id: "openrouter-free",
    provider: "openrouter",
    providerModelId: "openrouter/free",
    label: "OpenRouter free router",
    shortLabel: "OpenRouter free",
    description:
      "OpenRouter picks a free model that can use tools. Which one answers can change.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    efforts: {},
  },
  {
    id: "mistral-small",
    provider: "mistral",
    providerModelId: "mistral-small-latest",
    label: "Mistral Small",
    shortLabel: "Mistral Small",
    description:
      "Mistral's small, quick model. Your key may need a plan with API access.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    efforts: {},
  },
  {
    id: "cerebras-gpt-oss-120b",
    provider: "cerebras",
    providerModelId: "gpt-oss-120b",
    label: "GPT-OSS 120B (Cerebras)",
    shortLabel: "GPT-OSS 120B (Cerebras)",
    description:
      "Very fast open-weight reasoning model. Trial credits, not a permanent free tier.",
    free: true,
    supportsTools: true,
    supportsImages: false,
    efforts: { low: "low", medium: "medium", high: "high" },
  },
];

export const DEFAULT_MODEL_ID = "claude-opus-5-5";
export const DEFAULT_EFFORT: Effort = "medium";

export function getModel(id: string): ModelDef | undefined {
  return MODELS.find((m) => m.id === id);
}

export function isModelId(value: unknown): value is string {
  return typeof value === "string" && getModel(value) !== undefined;
}

export function isEffort(value: unknown): value is Effort {
  return (
    typeof value === "string" && (EFFORTS as readonly string[]).includes(value)
  );
}

export function defaultModel(): ModelDef {
  const model = getModel(DEFAULT_MODEL_ID);
  if (!model) {
    throw new Error(
      `DEFAULT_MODEL_ID "${DEFAULT_MODEL_ID}" is not in the model registry (src/lib/models.ts)`,
    );
  }
  return model;
}

/** The effort levels `model` supports, weakest first. Empty for a model with none. */
export function supportedEfforts(model: ModelDef): Effort[] {
  return EFFORTS.filter((e) => model.efforts[e] !== undefined);
}

/**
 * The supported level closest to `requested` (ties go to the lower level),
 * or null when the model has no effort setting.
 */
export function clampEffort(
  model: ModelDef,
  requested: Effort = DEFAULT_EFFORT,
): Effort | null {
  const supported = supportedEfforts(model);
  if (supported.length === 0) return null;
  if (supported.includes(requested)) return requested;
  const at = EFFORTS.indexOf(requested);
  let best = supported[0];
  for (const level of supported) {
    if (
      Math.abs(EFFORTS.indexOf(level) - at) <
      Math.abs(EFFORTS.indexOf(best) - at)
    ) {
      best = level;
    }
  }
  return best;
}

/** A model or effort choice the server will not accept. Carries a `code` for debug info. */
export class ModelChoiceError extends Error {
  readonly code: "unknown_model" | "unknown_effort";
  constructor(code: ModelChoiceError["code"], message: string) {
    super(message);
    this.name = "ModelChoiceError";
    this.code = code;
  }
}

export type ResolvedChoice = {
  model: ModelDef;
  /** The effort actually used; null for a model with no effort setting. */
  effort: Effort | null;
  /** Set when the requested effort wasn't supported and `effort` is the closest level. */
  clampedFrom?: Effort;
};

/**
 * Turn what a client asked for into what the server will use. Strict: an id
 * that isn't in the registry (a tampered or stale tab) throws a
 * `ModelChoiceError` naming it, rather than falling back silently. An effort
 * the model doesn't support is clamped, and says so in `clampedFrom`. Leaving
 * the id out means the default model.
 */
export function resolveModel(input: {
  modelId?: unknown;
  effort?: unknown;
}): ResolvedChoice {
  const { modelId, effort } = input;
  let model: ModelDef;
  if (modelId === undefined || modelId === null) {
    model = defaultModel();
  } else {
    const found = typeof modelId === "string" ? getModel(modelId) : undefined;
    if (!found) {
      throw new ModelChoiceError(
        "unknown_model",
        `Unknown model id ${JSON.stringify(String(modelId).slice(0, 80))}. Pick a model from the list and try again.`,
      );
    }
    model = found;
  }

  let requested: Effort | undefined;
  if (effort !== undefined && effort !== null) {
    if (!isEffort(effort)) {
      throw new ModelChoiceError(
        "unknown_effort",
        `Unknown effort ${JSON.stringify(String(effort).slice(0, 40))}. Expected one of ${EFFORTS.join(", ")}.`,
      );
    }
    requested = effort;
  }

  const used = clampEffort(model, requested);
  const clamped =
    requested !== undefined && used !== null && used !== requested;
  return {
    model,
    effort: used,
    ...(clamped ? { clampedFrom: requested } : {}),
  };
}

/** A chat's saved choice, made safe to open. */
export type SavedChoice = {
  modelId: string;
  effort: Effort | null;
  /** Set when the saved model is no longer offered and the default was used instead. */
  warning?: string;
};

/**
 * Read a chat's saved choice (columns `chats.model` / `chats.effort`, null
 * when never set). Unlike `resolveModel` this never throws: a saved model that
 * was removed from the registry opens on the default, with a warning that
 * names the old id so the user is told, not surprised.
 */
export function resolveSaved(saved: {
  model?: string | null;
  effort?: string | null;
}): SavedChoice {
  const wanted = saved.model ?? null;
  const model = wanted === null ? undefined : getModel(wanted);
  const fallback = !model;
  const chosen = model ?? defaultModel();
  const requested = isEffort(saved.effort) ? saved.effort : undefined;
  const effort = clampEffort(chosen, requested);
  return {
    modelId: chosen.id,
    effort,
    ...(wanted !== null && fallback
      ? {
          warning: `This chat used "${wanted}", which is no longer available. It now uses ${chosen.shortLabel}.`,
        }
      : {}),
  };
}

/** What the agent stamps on each assistant message, so the label survives a reload. */
export type AnswerInfo = {
  /** Registry id of the model the user chose. */
  model: string;
  /** Effective effort, or null for a model with none. */
  effort: Effort | null;
  /** Set when the chosen effort was clamped to `effort`. */
  requestedEffort?: Effort;
  /** The provider model id that actually answered, when it differs from the chosen one. */
  answeredBy?: string;
};

/** Read `AnswerInfo` from a message's metadata, or null if it has none (older chats). */
export function readAnswerInfo(metadata: unknown): AnswerInfo | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const m = metadata as Record<string, unknown>;
  if (typeof m.model !== "string") return null;
  return {
    model: m.model,
    effort: isEffort(m.effort) ? m.effort : null,
    ...(isEffort(m.requestedEffort)
      ? { requestedEffort: m.requestedEffort }
      : {}),
    ...(typeof m.answeredBy === "string" ? { answeredBy: m.answeredBy } : {}),
  };
}

/** The short text for the answer label, e.g. "Sonnet 5.5 · Low". */
export function describeAnswer(info: AnswerInfo): string {
  const model = getModel(info.model);
  const name = model?.shortLabel ?? info.model;
  const effort = info.effort ? ` · ${EFFORT_INFO[info.effort].label}` : "";
  return `${name}${effort}`;
}

/**
 * "Answered by Sonnet 5.5 after Opus 5.5 declined", when the provider retried
 * a declined request on another model; null when the chosen model answered.
 */
export function describeFallback(info: AnswerInfo): string | null {
  if (!info.answeredBy) return null;
  const chosen = getModel(info.model);
  const by =
    MODELS.find((m) => m.providerModelId === info.answeredBy)?.shortLabel ??
    info.answeredBy;
  return `Answered by ${by} after ${chosen?.shortLabel ?? info.model} declined`;
}
