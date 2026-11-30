-- Saved chats: one row per conversation, one row per message.
--
-- Access model:
--   * The web app reads and creates chats as the signed-in user (publishable
--     key + user JWT), so row-level security applies.
--   * The Trigger.dev chat agent writes messages with the secret key
--     (service_role, bypasses RLS) through apply_transcript_changes(). It
--     never learns who the user is: it can only write to a chat row that the
--     web app already created for its owner.

create table public.chats (
  -- The chat id the browser and Trigger.dev use (the session's externalId).
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- First user message, trimmed. Null until the first message is saved.
  title text,
  -- Opaque bookkeeping the Trigger.dev runtime needs to resume a chat
  -- (compaction summary, stream cursors). Never shown to users.
  runtime_state jsonb,
  cursors jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index chats_user_id_updated_at_idx
  on public.chats (user_id, updated_at desc);

create table public.messages (
  -- AI SDK UIMessage ids are client-generated strings, so they are only
  -- unique within a chat.
  id text not null,
  chat_id uuid not null references public.chats (id) on delete cascade,
  -- Order within the chat. Set once when a message is first inserted, so a
  -- message that is replaced in place keeps its place.
  position bigint not null,
  role text not null check (role in ('user', 'assistant', 'system')),
  -- UIMessage.parts (text, reasoning, tool calls, ...).
  parts jsonb not null,
  metadata jsonb,
  -- 'interrupted' marks a partial assistant answer from a turn that failed
  -- or was stopped, so the UI can say so instead of showing it as complete.
  status text not null default 'complete'
    check (status in ('complete', 'interrupted')),
  created_at timestamptz not null default now(),
  primary key (chat_id, id),
  unique (chat_id, position)
);

alter table public.chats enable row level security;
alter table public.messages enable row level security;

-- Signed-in users see and create only their own chats. There are no
-- update/delete policies yet: rename and delete come with the history UI.
create policy "chats: owner can read"
  on public.chats for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "chats: owner can create"
  on public.chats for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Messages are read-only for users; only the agent (service_role) writes them.
create policy "messages: owner can read"
  on public.messages for select to authenticated
  using (
    exists (
      select 1 from public.chats c
      where c.id = messages.chat_id
        and c.user_id = (select auth.uid())
    )
  );

revoke all on public.chats, public.messages from anon, authenticated;
grant select, insert on public.chats to authenticated;
grant select on public.messages to authenticated;
grant all on public.chats, public.messages to service_role;

-- Apply one Trigger.dev transcript changeset to a chat, atomically.
--
-- p_changes is the changeset's ordered change list:
--   {"op":"put","message":<UIMessage>,"final":bool}  upsert by message id
--   {"op":"remove","id":"..."}                       delete by id
--   {"op":"truncateAfter","afterId":"..."}           drop everything after id
--   {"op":"state","value":<json|null>}               replace runtime_state
-- Every op is idempotent, so a retried changeset converges.
create function public.apply_transcript_changes(
  p_chat_id uuid,
  p_changes jsonb,
  p_cursors jsonb default null,
  p_title text default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  c jsonb;
  v_pos bigint;
begin
  -- Lock the chat row: serializes concurrent changesets for one chat so
  -- positions are assigned without gaps or collisions.
  perform 1 from public.chats where id = p_chat_id for update;
  if not found then
    raise exception 'chat % does not exist', p_chat_id;
  end if;

  for c in select * from jsonb_array_elements(p_changes) loop
    case c ->> 'op'
      when 'put' then
        insert into public.messages
          (chat_id, id, position, role, parts, metadata, status)
        values (
          p_chat_id,
          c -> 'message' ->> 'id',
          (select coalesce(max(m.position), 0) + 1
             from public.messages m where m.chat_id = p_chat_id),
          c -> 'message' ->> 'role',
          coalesce(c -> 'message' -> 'parts', '[]'::jsonb),
          nullif(c -> 'message' -> 'metadata', 'null'::jsonb),
          case when coalesce((c ->> 'final')::boolean, true)
               then 'complete' else 'interrupted' end
        )
        on conflict (chat_id, id) do update set
          role = excluded.role,
          parts = excluded.parts,
          metadata = excluded.metadata,
          status = excluded.status;
      when 'remove' then
        delete from public.messages
        where chat_id = p_chat_id and id = c ->> 'id';
      when 'truncateAfter' then
        select m.position into v_pos
        from public.messages m
        where m.chat_id = p_chat_id and m.id = c ->> 'afterId';
        if found then
          delete from public.messages
          where chat_id = p_chat_id and position > v_pos;
        end if;
      when 'state' then
        update public.chats
        set runtime_state = nullif(c -> 'value', 'null'::jsonb)
        where id = p_chat_id;
      else
        raise exception 'unknown transcript op %', c ->> 'op';
    end case;
  end loop;

  update public.chats
  set title = coalesce(title, p_title),
      cursors = coalesce(p_cursors, cursors),
      updated_at = now()
  where id = p_chat_id;
end;
$$;

revoke execute on function public.apply_transcript_changes(uuid, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.apply_transcript_changes(uuid, jsonb, jsonb, text)
  to service_role;
