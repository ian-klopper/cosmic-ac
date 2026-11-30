import { connection } from "next/server";
import { Suspense } from "react";
import { ChatApp } from "@/components/chat";
import { SignIn } from "@/components/sign-in";
import { getCurrentUser } from "@/lib/auth";
import { readSupabaseEnv } from "@/lib/supabase/env";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<div className="h-dvh" />}>
      <AuthGate searchParams={searchParams} />
    </Suspense>
  );
}

/** Reads the session at request time: the chat for signed-in users, else sign-in. */
async function AuthGate({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  // Check config at request time, never during the build's prerender.
  await connection();
  if (!readSupabaseEnv()) return <NotConfigured />;

  const user = await getCurrentUser();
  if (user) return <ChatApp userEmail={user.email} />;

  const { auth_error } = await searchParams;
  return (
    <SignIn
      authError={typeof auth_error === "string" ? auth_error : undefined}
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
