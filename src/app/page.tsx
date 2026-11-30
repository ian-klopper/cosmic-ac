import { Suspense } from "react";
import { ChatApp } from "@/components/chat";
import { SignIn } from "@/components/sign-in";
import { getCurrentUser } from "@/lib/auth";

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
  const user = await getCurrentUser();
  if (user) return <ChatApp userEmail={user.email} />;

  const { auth_error } = await searchParams;
  return (
    <SignIn
      authError={typeof auth_error === "string" ? auth_error : undefined}
    />
  );
}
