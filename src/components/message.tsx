import { getToolName, isToolUIPart, type UIMessage } from "ai";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ErrorNotice } from "@/components/error-notice";
import { describeAnswer, describeFallback, readAnswerInfo } from "@/lib/models";
import { isToolFailure, type ToolFailure } from "@/lib/tool-failure";
import { INTERRUPTED_PART_TYPE } from "@/lib/transcript-rows";

function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}

type ToolPart = {
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};

function hostOf(url: unknown) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, "");
  } catch {
    // Not a URL: show whatever the model sent, as is.
    return String(url ?? "");
  }
}

/** What a tool call is doing (or did), in plain words. */
function toolLabel(name: string, part: ToolPart) {
  const input = asRecord(part.input);
  const done = part.state === "output-available";
  switch (name) {
    case "webSearch":
      return `${done ? "Searched the web for" : "Searching the web for"} “${String(input.query ?? "…")}”`;
    case "fetchPage": {
      const what = input.focus
        ? ` for “${String(input.focus)}”`
        : Number(input.offset) > 0
          ? " (continued)"
          : "";
      return `${done ? "Read" : "Reading"} ${input.url ? hostOf(input.url) : "page"}${what}`;
    }
    case "callApi":
      return `${done ? "Got" : "Getting"} ${String(input.api ?? "data")} data${
        asRecord(input.params).location
          ? ` for ${String(asRecord(input.params).location)}`
          : ""
      }`;
    default:
      return `${done ? "Used" : "Using"} ${name}`;
  }
}

/** What part of the page the agent read, e.g. "Characters 0–5,980 of 48,210". */
function PageReadSummary({ output }: { output: unknown }) {
  const o = asRecord(output);
  const total = Number(o.totalChars);
  if (!Number.isFinite(total)) return null;
  const fmt = (n: unknown) => Number(n).toLocaleString("en-US");
  const range = asRecord(o.range);
  const focus = asRecord(o.focus);
  const parts: string[] = [];
  if (o.title) parts.push(String(o.title));
  if (focus.query) {
    parts.push(
      focus.matched
        ? `${fmt(focus.sectionsReturned)} matching section${Number(focus.sectionsReturned) === 1 ? "" : "s"} of ${fmt(total)} characters`
        : `Nothing matched, showed the start of ${fmt(total)} characters`,
    );
  } else if (range.end !== undefined) {
    parts.push(
      `Characters ${fmt(range.start)}–${fmt(range.end)} of ${fmt(total)}`,
    );
  }
  if (o.cached) parts.push("from cache");
  return <p className="mt-2 [overflow-wrap:anywhere]">{parts.join(" · ")}</p>;
}

/** Title for a failed call, e.g. "Couldn't read example.com". */
function failureTitle(name: string, part: ToolPart) {
  const input = asRecord(part.input);
  switch (name) {
    case "webSearch":
      return `Couldn't search the web for “${String(input.query ?? "…")}”`;
    case "fetchPage":
      return `Couldn't read ${input.url ? hostOf(input.url) : "the page"}`;
    case "callApi":
      return `Couldn't get ${String(input.api ?? "the")} data`;
    default:
      return `${name} failed`;
  }
}

/**
 * A tool call: "Searching the web for …" while it runs, a quiet one-liner when
 * it's done, and a visible error with debug info when it failed. The model's
 * own explanation of the failure follows in its answer.
 */
function ToolActivity({ name, part }: { name: string; part: ToolPart }) {
  const failure: ToolFailure | null = isToolFailure(part.output)
    ? part.output
    : part.state === "output-error"
      ? {
          error: "tool_error",
          message: part.errorText ?? "The tool call failed.",
          scope: `tool.${name}`,
          errorId: "n/a",
          at: "",
        }
      : null;
  if (failure) {
    return (
      <ErrorNotice
        title={failureTitle(name, part)}
        tone="warning"
        error={{
          scope: failure.scope,
          errorId: failure.errorId,
          message: failure.message,
          code: failure.error,
          at: failure.at,
        }}
        extra={
          failure.retryAfterSec
            ? { "retry after": `${failure.retryAfterSec}s` }
            : undefined
        }
      />
    );
  }

  const running = part.state !== "output-available";
  const results = asRecord(part.output).results;
  return (
    <details className="text-sm text-muted">
      <summary
        className={`cursor-pointer select-none ${running ? "animate-pulse" : ""}`}
      >
        {toolLabel(name, part)}
        {running ? "…" : ""}
      </summary>
      {name === "fetchPage" && !running && (
        <PageReadSummary output={part.output} />
      )}
      {name === "webSearch" && Array.isArray(results) && (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {results.map((r, i) => {
            const hit = asRecord(r);
            return (
              <li key={i} className="[overflow-wrap:anywhere]">
                <a
                  href={String(hit.url)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="underline"
                >
                  {String(hit.title)}
                </a>{" "}
                <span className="text-xs">({hostOf(hit.url)})</span>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}

export function Message({
  message,
  isStreaming,
}: {
  message: UIMessage;
  isStreaming: boolean;
}) {
  if (message.role === "user") {
    const text = message.parts
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-3xl bg-surface px-5 py-3 whitespace-pre-wrap">
          {text}
        </div>
      </div>
    );
  }

  const answer = readAnswerInfo(message.metadata);
  const fallback = answer ? describeFallback(answer) : null;
  return (
    <div className="flex flex-col gap-3">
      {message.parts.map((part, i) => {
        if (part.type === "reasoning" && part.text.trim()) {
          const thinking = isStreaming && part.state !== "done";
          return (
            <details
              key={i}
              className="group text-sm text-muted"
              open={thinking}
            >
              <summary className="cursor-pointer select-none">
                {thinking ? "Thinking…" : "Thought process"}
              </summary>
              <div className="mt-2 border-l-2 border-border pl-4 whitespace-pre-wrap">
                {part.text}
              </div>
            </details>
          );
        }
        if (part.type === "text" && part.text) {
          return <Markdown key={i}>{part.text}</Markdown>;
        }
        if (isToolUIPart(part)) {
          return (
            <ToolActivity
              key={i}
              name={getToolName(part)}
              part={part as unknown as ToolPart}
            />
          );
        }
        if (part.type === INTERRUPTED_PART_TYPE) {
          return (
            <p key={i} className="text-sm text-muted italic">
              Response interrupted
            </p>
          );
        }
        return null;
      })}
      {answer && (
        <p
          className="text-xs text-muted"
          data-testid="answer-label"
          title="The model and effort that produced this answer"
        >
          {describeAnswer(answer)}
          {fallback ? ` — ${fallback}` : ""}
        </p>
      )}
    </div>
  );
}
