import "server-only";

import { z } from "zod";
import { requireUserId } from "@/lib/auth";
import { requireChatOwner } from "@/lib/chat-access";
import { PLAN_MAX_CHARS } from "@/lib/plan";
import { createClient } from "@/lib/supabase/server";

/**
 * A chat's plan (Planning Mode, issue #10), stored on the `chats` row.
 * Every function checks that the signed-in user owns the chat, and queries run
 * as that user, so row-level security is a second check.
 */

/** A chat's saved plan and the agent suggestions the user has finished with. */
export type SavedPlan = {
  markdown: string;
  /** Ids of suggestions already accepted, rejected or dismissed. */
  resolved: string[];
};

const MAX_RESOLVED = 200;

const planSchema = z.object({
  markdown: z
    .string()
    .max(
      PLAN_MAX_CHARS,
      `The plan is longer than the ${PLAN_MAX_CHARS.toLocaleString("en-US")}-character limit`,
    ),
  resolved: z.array(z.string().max(200)).max(MAX_RESOLVED),
});

/** The plan saved for a chat the signed-in user owns. */
export async function loadChatPlan(chatId: string): Promise<SavedPlan> {
  await requireChatOwner(chatId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .select("plan, plan_resolved")
    .eq("id", chatId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Chat not found");
  return {
    markdown: (data.plan as string | null) ?? "",
    resolved: (data.plan_resolved as string[] | null) ?? [],
  };
}

/** Save the plan for a chat the signed-in user owns. Returns when it was saved. */
export async function saveChatPlan(
  chatId: string,
  plan: SavedPlan,
): Promise<{ savedAt: string }> {
  const userId = await requireUserId();
  await requireChatOwner(chatId);
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
  }
  const savedAt = new Date().toISOString();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chats")
    .update({
      plan: parsed.data.markdown,
      plan_resolved: parsed.data.resolved,
      plan_updated_at: savedAt,
    })
    .eq("id", chatId)
    .eq("user_id", userId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Chat not found");
  return { savedAt };
}
