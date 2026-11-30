import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ChatApp } from "@/components/chat";
import { SignIn } from "@/components/sign-in";
import { getCurrentUser } from "@/lib/auth";
import { getLatestChat, isChatId, ownsChat } from "@/lib/chat-access";
import { loadChatPlan } from "@/lib/chat-plan";
import { guarded } from "@/lib/guarded";
import { listChats, loadChatMessages } from "@/lib/chat-store";
import { readSupabaseEnv } from "@/lib/supabase/env";

/**
 * Reads the session at request time: the chat for signed-in users, else
 * sign-in. With `chatId` it opens that chat (404 unless the user owns it);
 * without, it opens the user's most recent used chat, or a new one if they
 * have none.
 */
export async function ChatGate({
  chatId,
  searchParams,
}: {
  chatId?: Promise<string>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Check config at request time, never during the build's prerender.
  await connection();
  if (!readSupabaseEnv()) return <NotConfigured />;

  const user = await getCurrentUser();
  if (!user) {
    const { auth_error } = await searchParams;
    return (
      <SignIn
        authError={typeof auth_error === "string" ? auth_error : undefined}
      />
    );
  }

  const requestedId = chatId ? await chatId : undefined;
  if (requestedId !== undefined) {
    if (!isChatId(requestedId) || !(await ownsChat(requestedId))) notFound();
  }

  const id = requestedId ?? (await getLatestChat())?.id ?? null;
  // The plan loads on its own: if it can't (say the plan migration hasn't been
  // applied), the chat still opens and the plan canvas shows the error.
  const [messages, chats, plan] = await Promise.all([
    id ? loadChatMessages(id) : [],
    listChats(),
    id ? guarded("server.loadPlan", () => loadChatPlan(id)) : null,
  ]);
  return (
    <ChatApp
      key={id ?? "new"}
      userEmail={user.email}
      chatId={id}
      initialMessages={messages}
      initialPlan={plan}
      initialChats={chats}
    />
  );
}

function NotConfigured() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          Sign-in isn&apos;t configured
        </h1>
        <p className="mt-3 text-sm text-muted">
          Set <code>SUPABASE_URL</code> and{" "}
          <code>SUPABASE_PUBLISHABLE_KEY</code> for this environment, then
          redeploy. See <code>.env.example</code>.
        </p>
      </div>
    </main>
  );
}
