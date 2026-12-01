"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  EFFORT_INFO,
  MODELS,
  getModel,
  supportedEfforts,
  type Effort,
  type ModelDef,
} from "@/lib/models";

export type Choice = { modelId: string; effort: Effort | null };

const GROUPS: { title: string; free: boolean }[] = [
  { title: "Anthropic", free: false },
  { title: "Free models", free: true },
];

/**
 * The chip left of Send ("Opus 5.5 · Medium") and the menu it opens: a popover
 * on wide screens, a bottom sheet on phones (the same markup, positioned by
 * breakpoint). Pick a model, then how hard it should work. A change applies
 * from the next message, even while a reply is streaming.
 */
export function ModelPicker({
  choice,
  onChange,
  streaming,
  saving,
  badges,
}: {
  choice: Choice;
  /** Called with the new choice; the caller saves it and reports a failure. */
  onChange: (next: Choice) => void;
  /** A reply is streaming: say that the change applies to the next message. */
  streaming: boolean;
  saving: boolean;
  /** Extra badges for a model's row (for example "Needs key"). */
  badges?: (model: ModelDef) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const model = getModel(choice.modelId) ?? MODELS[0];
  const efforts = supportedEfforts(model);

  function close() {
    setOpen(false);
    chipRef.current?.focus();
  }

  // Focus the selected model when the menu opens; Escape closes it.
  useEffect(() => {
    if (!open) return;
    panelRef.current
      ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      ?.focus();
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        chipRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function pickModel(next: ModelDef) {
    if (next.id === model.id) return;
    // Keep the effort if the new model supports it, else the closest level.
    onChange({ modelId: next.id, effort: nearestEffort(next, choice.effort) });
  }

  const chipLabel = `${model.shortLabel}${choice.effort ? ` · ${EFFORT_INFO[choice.effort].label}` : ""}`;

  return (
    <div className="relative">
      <button
        ref={chipRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Model and effort: ${chipLabel}. Change`}
        data-testid="model-chip"
        className="flex h-11 items-center gap-1.5 rounded-full border border-border px-3 text-sm whitespace-nowrap hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground md:h-10"
      >
        <span className="truncate">{chipLabel}</span>
        <Chevron />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 md:static md:inset-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close model menu"
            onClick={close}
            className="absolute inset-0 bg-black/50 md:fixed md:bg-transparent"
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl border border-border bg-background p-4 shadow-xl md:absolute md:inset-x-auto md:bottom-full md:left-0 md:mb-2 md:max-h-[70dvh] md:w-[26rem] md:rounded-2xl"
          >
            <h2 id={titleId} className="sr-only">
              Choose a model and effort
            </h2>

            <div
              role="radiogroup"
              aria-label="Model"
              onKeyDown={arrowNavigation}
              className="flex flex-col gap-4"
            >
              {GROUPS.map((group) => {
                const models = MODELS.filter((m) => m.free === group.free);
                if (models.length === 0) return null;
                return (
                  <div key={group.title}>
                    <p className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">
                      {group.title}
                    </p>
                    <div className="flex flex-col gap-1">
                      {models.map((m) => (
                        <ModelRow
                          key={m.id}
                          model={m}
                          selected={m.id === model.id}
                          onSelect={() => pickModel(m)}
                          badges={badges?.(m)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 border-t border-border pt-4">
              <p className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">
                Effort
              </p>
              {efforts.length === 0 ? (
                <p
                  className="px-2 py-2 text-sm text-muted"
                  data-testid="no-effort-note"
                >
                  This model has no effort setting.
                </p>
              ) : (
                <>
                  <div
                    role="radiogroup"
                    aria-label="Effort"
                    onKeyDown={arrowNavigation}
                    className="flex gap-1 rounded-xl bg-surface p-1"
                  >
                    {efforts.map((level) => (
                      <button
                        key={level}
                        type="button"
                        role="radio"
                        aria-checked={level === choice.effort}
                        tabIndex={level === choice.effort ? 0 : -1}
                        onClick={() =>
                          onChange({ modelId: model.id, effort: level })
                        }
                        className={`min-h-11 flex-1 rounded-lg px-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foreground md:min-h-9 ${
                          level === choice.effort
                            ? "bg-background font-medium shadow-sm"
                            : "text-muted hover:text-foreground"
                        }`}
                      >
                        {EFFORT_INFO[level].label}
                      </button>
                    ))}
                  </div>
                  <p className="px-2 pt-2 text-sm text-muted">
                    {choice.effort
                      ? EFFORT_INFO[choice.effort].description
                      : null}
                  </p>
                  <p className="px-2 pt-1 text-xs text-muted">
                    Effort sets how hard the model works, not how good it is. A
                    small model on Max is still a small model.
                  </p>
                </>
              )}
            </div>

            <p
              className="mt-3 px-2 text-xs text-muted"
              role="status"
              data-testid="picker-status"
            >
              {saving
                ? "Saving…"
                : streaming
                  ? "Applies to your next message."
                  : "Saved for this chat."}
            </p>

            <button
              type="button"
              onClick={close}
              className="mt-3 h-11 w-full rounded-xl border border-border text-sm hover:bg-surface md:hidden"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ModelRow({
  model,
  selected,
  onSelect,
  badges,
}: {
  model: ModelDef;
  selected: boolean;
  onSelect: () => void;
  badges?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      data-testid={`model-${model.id}`}
      className={`flex min-h-11 w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foreground ${
        selected ? "bg-surface" : "hover:bg-surface"
      }`}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium">{model.label}</span>
        <span className="block text-xs text-muted">{model.description}</span>
        <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
          {model.free && <Badge>Free</Badge>}
          {!model.supportsTools && <Badge>No web tools</Badge>}
          {badges}
        </span>
      </span>
      {selected && <Check />}
    </button>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] leading-4 text-muted">
      {children}
    </span>
  );
}

/** The closest level `model` supports to `effort` (medium when none was set). */
function nearestEffort(model: ModelDef, effort: Effort | null): Effort | null {
  const supported = supportedEfforts(model);
  if (supported.length === 0) return null;
  if (effort && supported.includes(effort)) return effort;
  return supported.includes("medium") ? "medium" : supported[0];
}

/** Arrow keys move focus between the radios of a group; Enter/Space select (native click). */
function arrowNavigation(e: KeyboardEvent<HTMLElement>) {
  const forward = e.key === "ArrowDown" || e.key === "ArrowRight";
  const backward = e.key === "ArrowUp" || e.key === "ArrowLeft";
  if (!forward && !backward) return;
  const radios = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'),
  );
  const at = radios.indexOf(document.activeElement as HTMLElement);
  if (at === -1) return;
  e.preventDefault();
  const next = (at + (forward ? 1 : -1) + radios.length) % radios.length;
  radios[next].focus();
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 12 5-5 5 5" />
    </svg>
  );
}

function Check() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="mt-0.5 shrink-0"
    >
      <path d="m4 10 4 4 8-8" />
    </svg>
  );
}
