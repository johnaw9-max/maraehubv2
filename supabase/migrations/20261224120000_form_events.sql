-- Forms opened, saved, and closed after typing without saving. Counts only: area, person, day and three numbers.
-- Never what was typed. Trustees can only write their own row; only the founder functions read.
create table if not exists public.form_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  area    text not null check (area ~ '^[a-z0-9_]{1,40}$'),
  day     date not null default ((now() at time zone 'Pacific/Auckland')::date),
  opened  int not null default 0,
  saved   int not null default 0,
  lost    int not null default 0,
  primary key (user_id, area, day)
);
alter table public.form_events enable row level security;
revoke all on public.form_events from public, anon, authenticated;
grant all on public.form_events to service_role;

create or replace function public.log_form_event(p_area text, p_kind text)
returns void language sql security definer set search_path = public as $$
  insert into public.form_events(user_id, area, opened, saved, lost)
  select auth.uid(), p_area, (p_kind='opened')::int, (p_kind='saved')::int, (p_kind='lost')::int
   where auth.uid() is not null and p_area ~ '^[a-z0-9_]{1,40}$' and p_kind in ('opened','saved','lost')
  on conflict (user_id, area, day) do update set
    opened = least(public.form_events.opened + (p_kind='opened')::int, 200),
    saved  = least(public.form_events.saved  + (p_kind='saved')::int, 200),
    lost   = least(public.form_events.lost   + (p_kind='lost')::int, 200);
$$;
revoke execute on function public.log_form_event(text, text) from public, anon;
grant execute on function public.log_form_event(text, text) to authenticated;

create or replace function public.get_device_and_errors(p_days int default 30)
returns json language sql security definer set search_path = public as $$
  with d as (select v.device, count(*) opens, count(distinct v.user_id) people from public.area_views v
         where v.viewed_on >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days,1))
           and v.device is not null and v.user_id not in (select user_id from public.founder_excluded_accounts) group by v.device),
  e as (select a.area, sum(a.n)::int errors, count(distinct a.user_id) people from public.app_errors a
         where a.day >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days,1))
           and a.user_id not in (select user_id from public.founder_excluded_accounts) group by a.area),
  f as (select a.area, sum(a.opened)::int opened, sum(a.saved)::int saved, sum(a.lost)::int lost, count(distinct a.user_id) people from public.form_events a
         where a.day >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days,1))
           and a.user_id not in (select user_id from public.founder_excluded_accounts) group by a.area)
  select json_build_object(
    'devices', coalesce((select json_agg(row_to_json(d)) from d), '[]'::json),
    'errors',  coalesce((select json_agg(row_to_json(e) order by e.errors desc) from e), '[]'::json),
    'forms',   coalesce((select json_agg(row_to_json(f) order by f.lost desc) from f), '[]'::json),
    'excluded_accounts', (select count(*) from public.founder_excluded_accounts));
$$;
revoke execute on function public.get_device_and_errors(int) from public, anon, authenticated;
grant execute on function public.get_device_and_errors(int) to service_role;
