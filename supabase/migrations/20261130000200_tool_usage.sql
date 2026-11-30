-- Free-tier usage counters for paid-by-the-call agent tools (today: Tavily web
-- search, 1,000 free searches a month for the whole account).
--
-- One row per tool per calendar month (UTC). The count is global, not per user,
-- because the vendor's allowance is per account.
--
-- Access model:
--   * The Trigger.dev agent (secret key / service_role) claims a use through
--     claim_tool_use(), which counts it atomically and refuses past the limit.
--   * The web app reads the count as the signed-in user, only to show how many
--     uses are left. Users can't write it.

create table public.tool_usage (
  tool text not null,
  -- Calendar month, UTC, as 'YYYY-MM'.
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (tool, period)
);

alter table public.tool_usage enable row level security;

create policy "tool_usage: signed-in users can read"
  on public.tool_usage for select to authenticated
  using (true);

revoke all on public.tool_usage from anon, authenticated;
grant select on public.tool_usage to authenticated;
grant all on public.tool_usage to service_role;

-- Count one use of p_tool for p_period if it is under p_limit.
-- Returns { allowed, used, limit }. When not allowed, `used` is the current
-- count and nothing was counted. Atomic: two concurrent calls can't both take
-- the last use.
create function public.claim_tool_use(
  p_tool text,
  p_period text,
  p_limit integer
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_used integer;
begin
  if p_limit < 0 then
    raise exception 'claim_tool_use: p_limit must be >= 0, got %', p_limit;
  end if;

  insert into public.tool_usage (tool, period, used)
  values (p_tool, p_period, 0)
  on conflict (tool, period) do nothing;

  update public.tool_usage
     set used = used + 1, updated_at = now()
   where tool = p_tool and period = p_period and used < p_limit
  returning used into v_used;

  if v_used is null then
    select used into v_used
      from public.tool_usage
     where tool = p_tool and period = p_period;
    return jsonb_build_object('allowed', false, 'used', v_used, 'limit', p_limit);
  end if;

  return jsonb_build_object('allowed', true, 'used', v_used, 'limit', p_limit);
end;
$$;

-- Only the agent may count uses.
revoke execute on function public.claim_tool_use(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_tool_use(text, text, integer)
  to service_role;
