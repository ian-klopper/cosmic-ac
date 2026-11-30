-- Let users rename and delete their own chats (the history sidebar).
--
-- Update is limited to the title column, so a user can't change user_id or the
-- runtime bookkeeping the agent owns. Deleting a chat cascades to its messages.

create policy "chats: owner can rename"
  on public.chats for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "chats: owner can delete"
  on public.chats for delete to authenticated
  using ((select auth.uid()) = user_id);

grant update (title) on public.chats to authenticated;
grant delete on public.chats to authenticated;
