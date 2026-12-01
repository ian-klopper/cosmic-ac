-- Per-user API keys for other model providers (issue #4, step 2).
--
-- A key is encrypted by the app (AES-256-GCM, PROVIDER_KEY_ENCRYPTION_KEY)
-- before it reaches the database, so this table only ever holds ciphertext.
--
-- Access model:
--   * The browser (the `authenticated` role) can read only provider, last4 and
--     the timestamps, via column grants. `ciphertext` is never selectable by it,
--     so always list columns by name; `select *` is refused on purpose.
--   * Saving goes through save_provider_key(), which stores the caller's own
--     row (user_id comes from auth.uid(), never from an argument). It lets the
--     web app save without holding the secret key.
--   * The Trigger.dev agent reads and decrypts with the secret key
--     (service_role) for the chat's owner.

create table public.provider_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null
    check (provider in ('google', 'groq', 'openrouter', 'mistral', 'cerebras')),
  -- "v1:<iv>:<tag>:<ciphertext>", see src/lib/provider-key-crypto.ts.
  ciphertext text not null,
  -- Last four characters of the key, the only part ever shown again.
  last4 text not null check (char_length(last4) between 1 and 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.provider_keys enable row level security;

create policy "provider_keys: owner can read"
  on public.provider_keys for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "provider_keys: owner can delete"
  on public.provider_keys for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.provider_keys from anon, authenticated;
grant select (provider, last4, created_at, updated_at)
  on public.provider_keys to authenticated;
grant delete on public.provider_keys to authenticated;
grant all on public.provider_keys to service_role;

create or replace function public.save_provider_key(
  p_provider text,
  p_ciphertext text,
  p_last4 text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'save_provider_key: not signed in';
  end if;

  insert into public.provider_keys (user_id, provider, ciphertext, last4)
  values ((select auth.uid()), p_provider, p_ciphertext, p_last4)
  on conflict (user_id, provider) do update
    set ciphertext = excluded.ciphertext,
        last4 = excluded.last4,
        updated_at = now();
end;
$$;

revoke execute on function public.save_provider_key(text, text, text)
  from public, anon;
grant execute on function public.save_provider_key(text, text, text)
  to authenticated;
