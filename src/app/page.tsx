import { Suspense } from "react";
import { ChatGate } from "@/components/chat-gate";
import { ChatSkeleton } from "@/components/chat-skeleton";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <ChatGate searchParams={searchParams} />
    </Suspense>
  );
}
