-- Planning Mode (issue #10): the plan a user writes next to a chat.
--
-- One plan per chat, stored as Markdown on the chat row so it survives
-- refreshes and agent run restarts and is deleted with the chat.
--
-- Access model:
--   * The web app reads and writes the plan as the signed-in user, under RLS
--     (the existing "owner can rename" update policy already limits updates to
--     the owner's rows; the grant below adds only the plan columns).
--   * The Trigger.dev agent never reads this column: the browser sends the
--     plan's current text with each message, so the model sees what is on the
--     canvas even before autosave has caught up.

alter table public.chats
  -- The plan's Markdown. Capped to match PLAN_MAX_CHARS in src/lib/plan.ts.
  add column plan text not null default ''
    check (char_length(plan) <= 30000),
  -- Ids of the agent's suggestions the user has finished with (every change
  -- accepted or rejected, or the whole suggestion dismissed), so a reload
  -- doesn't offer them again. Capped so the row can't grow without bound.
  add column plan_resolved text[] not null default '{}'
    check (cardinality(plan_resolved) <= 200),
  add column plan_updated_at timestamptz;

grant update (plan, plan_resolved, plan_updated_at) on public.chats to authenticated;
