import { Suspense } from "react";
import { ChatSkeleton } from "@/components/chat-skeleton";
import { KeysGate } from "@/components/keys-gate";

export const metadata = { title: "API keys · Cosmic" };

export default function KeysPage() {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <KeysGate />
    </Suspense>
  );
}
