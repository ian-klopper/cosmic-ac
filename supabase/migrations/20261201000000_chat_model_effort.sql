-- Per-chat model and effort (issue #4).
--
-- Both are nullable: null means "use the default". They hold our registry ids
-- (src/lib/models.ts), which the web app validates before saving; a saved id
-- that is later removed from the registry opens on the default with a warning.
--
-- Update stays column-limited: besides the title, users may now change these
-- two columns, and still can't touch user_id or the runtime bookkeeping. The
-- existing "chats: owner can rename" policy already limits the rows.

alter table public.chats
  add column model text,
  add column effort text;

grant update (model, effort) on public.chats to authenticated;
