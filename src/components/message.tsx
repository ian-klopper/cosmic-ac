import type { UIMessage } from "ai";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { INTERRUPTED_PART_TYPE } from "@/lib/transcript-rows";

function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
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
        if (part.type === INTERRUPTED_PART_TYPE) {
          return (
            <p key={i} className="text-sm text-muted italic">
              Response interrupted
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}
