import { Suspense } from "react";
import { ChatGate } from "@/components/chat-gate";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <ChatGate searchParams={searchParams} />
    </Suspense>
  );
}
