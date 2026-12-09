-- Optional schema for persistent Supabase deployments.
-- The public read-only demo does not require or access this database.

create table if not exists public.skyvault_app_users (
  user_id text primary key,
  email text not null,
  full_name text not null default '',
  password_salt text not null,
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  plan_id text not null default 'free',
  theme_preference text not null default 'system'
    check (theme_preference in ('light', 'dark', 'system')),
  account_status text not null default 'active'
    check (account_status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

create unique index if not exists skyvault_app_users_email_lower_idx
  on public.skyvault_app_users (lower(email));

create table if not exists public.skyvault_app_sessions (
  token_hash text primary key,
  user_id text not null references public.skyvault_app_users(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists skyvault_app_sessions_user_id_idx
  on public.skyvault_app_sessions (user_id);

create index if not exists skyvault_app_sessions_expires_at_idx
  on public.skyvault_app_sessions (expires_at);

create table if not exists public.skyvault_app_state (
  state_key text primary key,
  payload jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);

create or replace function public.skyvault_write_app_state(
  p_state_key text,
  p_payload jsonb,
  p_expected_revision bigint
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  next_revision bigint;
begin
  if p_expected_revision = 0 then
    insert into public.skyvault_app_state (state_key, payload)
    values (p_state_key, p_payload)
    on conflict (state_key) do nothing
    returning revision into next_revision;
  else
    update public.skyvault_app_state
    set payload = p_payload,
        revision = revision + 1,
        updated_at = now()
    where state_key = p_state_key
      and revision = p_expected_revision
    returning revision into next_revision;
  end if;

  if next_revision is null then
    raise exception 'Application state revision conflict for key %', p_state_key
      using errcode = '40001';
  end if;

  return next_revision;
end;
$$;

alter table public.skyvault_app_users enable row level security;
alter table public.skyvault_app_sessions enable row level security;
alter table public.skyvault_app_state enable row level security;

revoke all on public.skyvault_app_users from anon, authenticated;
revoke all on public.skyvault_app_sessions from anon, authenticated;
revoke all on public.skyvault_app_state from anon, authenticated;

grant all on public.skyvault_app_users to service_role;
grant all on public.skyvault_app_sessions to service_role;
grant all on public.skyvault_app_state to service_role;

revoke all on function public.skyvault_write_app_state(text, jsonb, bigint)
  from public, anon, authenticated;
grant execute on function public.skyvault_write_app_state(text, jsonb, bigint)
  to service_role;

insert into storage.buckets (id, name, public)
values ('skyvault-app-data', 'skyvault-app-data', false)
on conflict (id) do update set public = false;
