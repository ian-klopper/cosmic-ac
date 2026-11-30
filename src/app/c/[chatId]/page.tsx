import { Suspense } from "react";
import { ChatGate } from "@/components/chat-gate";

export default function ChatPage({
  params,
  searchParams,
}: PageProps<"/c/[chatId]">) {
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <ChatGate
        chatId={params.then((p) => p.chatId)}
        searchParams={searchParams}
      />
    </Suspense>
  );
}
