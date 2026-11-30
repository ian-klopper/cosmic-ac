/** Shown while a chat page loads, so switching chats never flashes a blank screen. */
export function ChatSkeleton() {
  return (
    <div className="flex h-dvh" aria-busy="true" aria-label="Loading chat">
      <div className="hidden w-64 shrink-0 border-r border-border bg-surface md:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-border px-4 py-3 md:hidden">
          <span className="font-semibold tracking-tight">Cosmic</span>
        </div>
        <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
          <div className="h-4 w-1/3 animate-pulse rounded bg-surface" />
        </div>
      </div>
    </div>
  );
}
