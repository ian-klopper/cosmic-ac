/**
 * Shown when a reply has finished but the chat still has no saved title, which
 * means the agent couldn't store the conversation: it won't appear in the
 * history or reopen later.
 */
export function UnsavedNotice() {
  return (
    <div
      role="status"
      className="mx-4 mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
    >
      <p className="font-medium">This conversation isn&apos;t being saved</p>
      <p className="mt-0.5 text-muted">
        It won&apos;t show up in your history or reopen later. The chat agent
        couldn&apos;t reach the database. If you run this app, check that the
        agent is deployed with the Supabase settings (see the README).
      </p>
    </div>
  );
}
