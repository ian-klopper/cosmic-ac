import { Suspense } from "react";
import { ChatGate } from "@/components/chat-gate";
import { ChatSkeleton } from "@/components/chat-skeleton";

export default function ChatPage({
  params,
  searchParams,
}: PageProps<"/c/[chatId]">) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <ChatGate
        chatId={params.then((p) => p.chatId)}
        searchParams={searchParams}
      />
    </Suspense>
  );
}
