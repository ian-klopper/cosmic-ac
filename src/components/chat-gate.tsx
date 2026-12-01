import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ChatApp } from "@/components/chat";
import { SignIn } from "@/components/sign-in";
import { getCurrentUser } from "@/lib/auth";
import { getLatestChat, isChatId, ownsChat } from "@/lib/chat-access";
import { getChatChoice, listChats, loadChatMessages } from "@/lib/chat-store";
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL_ID,
  type SavedChoice,
} from "@/lib/models";
import { logError, toAppError, type AppError } from "@/lib/errors";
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
  const [messages, chats, choice] = await Promise.all([
    id ? loadChatMessages(id) : [],
    listChats(),
    id ? loadChoice(id) : ({ saved: DEFAULT_CHOICE } as ChoiceResult),
  ]);
  return (
    <ChatApp
      key={id ?? "new"}
      userEmail={user.email}
      chatId={id}
      initialMessages={messages}
      initialChats={chats}
      initialChoice={{
        modelId: choice.saved.modelId,
        effort: choice.saved.effort,
      }}
      choiceWarning={choice.saved.warning}
      choiceError={choice.error}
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

const DEFAULT_CHOICE: SavedChoice = {
  modelId: DEFAULT_MODEL_ID,
  effort: DEFAULT_EFFORT,
};

/**
 * A chat's saved model and effort. If they can't be read, the chat still
 * opens, on the default, and the error is passed on to be shown in the
 * composer with Debug info (never a blank menu).
 */
type ChoiceResult = { saved: SavedChoice; error?: AppError };

async function loadChoice(chatId: string): Promise<ChoiceResult> {
  try {
    return { saved: await getChatChoice(chatId) };
  } catch (err) {
    const error = toAppError("server.getChatChoice", err);
    logError(error, err);
    return { saved: DEFAULT_CHOICE, error };
  }
}
