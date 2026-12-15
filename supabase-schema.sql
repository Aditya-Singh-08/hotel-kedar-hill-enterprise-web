-- Hotel Kedar Hill shared workspace: Supabase PostgreSQL + Auth
-- Run once in Supabase SQL Editor. Keep the `private` schema out of the Data API's exposed schemas.
-- Expose only `public`; the browser may call the authenticated public wrappers below.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.hkh_user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'staff')),
  created_at timestamptz not null default now()
);
alter table public.hkh_user_roles enable row level security;
revoke all on table public.hkh_user_roles from anon, authenticated;
grant select on table public.hkh_user_roles to authenticated;
drop policy if exists hkh_user_roles_read_own on public.hkh_user_roles;
create policy hkh_user_roles_read_own on public.hkh_user_roles
  for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.hkh_workspace (
  id text primary key check (id = 'main'),
  payload jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.hkh_workspace enable row level security;
revoke all on table public.hkh_workspace from anon, authenticated;

create table if not exists public.hkh_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text not null check (actor_role in ('admin', 'staff')),
  action text not null,
  before_payload jsonb,
  after_payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists hkh_audit_log_created_at_idx on public.hkh_audit_log (created_at desc);
create index if not exists hkh_audit_log_actor_idx on public.hkh_audit_log (actor_id, created_at desc);
alter table public.hkh_audit_log enable row level security;
revoke all on table public.hkh_audit_log from anon, authenticated;

-- Privileged functions live outside the exposed API schema. Each checks auth.uid().
create or replace function private.hkh_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.role from public.hkh_user_roles as r
  where r.user_id = (select auth.uid()) limit 1;
$$;
revoke all on function private.hkh_my_role() from public, anon;
grant execute on function private.hkh_my_role() to authenticated;

create or replace function private.hkh_load_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  v_role := private.hkh_my_role();
  if v_role is null then raise exception 'No Hotel Kedar Hill role is assigned to this account'; end if;
  select jsonb_build_object('payload', w.payload, 'updated_at', w.updated_at)
    into v_result from public.hkh_workspace as w where w.id = 'main';
  return v_result;
end;
$$;
revoke all on function private.hkh_load_workspace() from public, anon;
grant execute on function private.hkh_load_workspace() to authenticated;

create or replace function private.hkh_save_workspace(p_payload jsonb, p_action text default 'Updated workspace')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_before jsonb;
  v_after jsonb;
  v_event jsonb;
  v_new_event jsonb;
begin
  if v_user is null then raise exception 'Sign in required'; end if;
  v_role := private.hkh_my_role();
  if v_role is null then raise exception 'No Hotel Kedar Hill role is assigned to this account'; end if;
  if jsonb_typeof(p_payload) <> 'object' then raise exception 'Invalid workspace data'; end if;

  select w.payload into v_before from public.hkh_workspace as w where w.id = 'main';
  if v_before is null and v_role <> 'admin' then
    raise exception 'An admin must initialize the shared workspace first';
  end if;

  if v_role = 'staff' and v_before is not null then
    if (p_payload #> '{data,menu}') is distinct from (v_before #> '{data,menu}') then
      raise exception 'Only admins can change menu items or prices';
    end if;
    if (p_payload #> '{data,sales}') is distinct from (v_before #> '{data,sales}')
       or (p_payload #> '{data,cost}') is distinct from (v_before #> '{data,cost}')
       or (p_payload #> '{data,dailySales}') is distinct from (v_before #> '{data,dailySales}') then
      raise exception 'Only admins can change financial records';
    end if;
    if (p_payload -> 'rooms') is distinct from (v_before -> 'rooms') then
      raise exception 'Only admins can change room rates';
    end if;
    if (p_payload -> 'deliveryApps') is distinct from (v_before -> 'deliveryApps') then
      raise exception 'Only admins can change delivery totals';
    end if;
    for v_event in select value from jsonb_array_elements(coalesce(v_before -> 'events', '[]'::jsonb)) loop
      select value into v_new_event
        from jsonb_array_elements(coalesce(p_payload -> 'events', '[]'::jsonb))
        where value ->> 'id' = v_event ->> 'id' limit 1;
      if v_new_event is null then raise exception 'Staff cannot delete banquet events'; end if;
      if coalesce(v_new_event -> 'bookingAmount', '0'::jsonb) is distinct from coalesce(v_event -> 'bookingAmount', '0'::jsonb) then
        raise exception 'Only admins can change event booking amounts';
      end if;
      v_new_event := null;
    end loop;
    for v_new_event in select value from jsonb_array_elements(coalesce(p_payload -> 'events', '[]'::jsonb)) loop
      if not exists (
        select 1 from jsonb_array_elements(coalesce(v_before -> 'events', '[]'::jsonb)) as old_event(value)
        where old_event.value ->> 'id' = v_new_event ->> 'id'
      ) and coalesce(v_new_event -> 'bookingAmount', '0'::jsonb) <> '0'::jsonb then
        raise exception 'Staff cannot set event booking amounts';
      end if;
    end loop;
  end if;

  insert into public.hkh_workspace (id, payload, updated_by, updated_at)
  values ('main', p_payload, v_user, now())
  on conflict (id) do update
    set payload = excluded.payload, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning jsonb_build_object('payload', payload, 'updated_at', updated_at) into v_after;

  insert into public.hkh_audit_log (actor_id, actor_role, action, before_payload, after_payload)
  values (v_user, v_role, left(coalesce(nullif(trim(p_action), ''), 'Updated workspace'), 240), v_before, p_payload);

  return v_after;
end;
$$;
revoke all on function private.hkh_save_workspace(jsonb, text) from public, anon;
grant execute on function private.hkh_save_workspace(jsonb, text) to authenticated;

-- Public API wrappers are invoker functions; only authenticated users may execute them.
create or replace function public.hkh_my_role()
returns text language sql stable security invoker set search_path = ''
as $$ select private.hkh_my_role(); $$;
revoke all on function public.hkh_my_role() from public, anon;
grant execute on function public.hkh_my_role() to authenticated;

create or replace function public.hkh_load_workspace()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hkh_load_workspace(); $$;
revoke all on function public.hkh_load_workspace() from public, anon;
grant execute on function public.hkh_load_workspace() to authenticated;

create or replace function public.hkh_save_workspace(p_payload jsonb, p_action text default 'Updated workspace')
returns jsonb language sql security invoker set search_path = ''
as $$ select private.hkh_save_workspace(p_payload, p_action); $$;
revoke all on function public.hkh_save_workspace(jsonb, text) from public, anon;
grant execute on function public.hkh_save_workspace(jsonb, text) to authenticated;
