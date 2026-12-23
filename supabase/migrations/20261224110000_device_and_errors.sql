-- Accounts left out of the founder counts (the founder and the support login), kept as data, not written into code.
create table if not exists public.founder_excluded_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note    text
);
alter table public.founder_excluded_accounts enable row level security;
revoke all on public.founder_excluded_accounts from public, anon, authenticated;
grant all on public.founder_excluded_accounts to service_role;

-- Phone or computer, and errors trustees hit. Counts only: a coarse device label and an error count per area per day.
-- Never the error text and never anything typed or shown. Trustees can only write their own row; only the founder functions read.
alter table public.area_views add column if not exists device text check (device in ('phone','computer'));

create or replace function public.log_area_device(p_area text, p_device text)
returns void language sql security definer set search_path = public as $$
  update public.area_views set device = p_device
   where user_id = auth.uid() and area = p_area
     and viewed_on = ((now() at time zone 'Pacific/Auckland')::date)
     and device is null and p_device in ('phone','computer');
$$;
revoke execute on function public.log_area_device(text, text) from public, anon;
grant execute on function public.log_area_device(text, text) to authenticated;

create table if not exists public.app_errors (
  user_id uuid not null references auth.users(id) on delete cascade,
  area    text not null check (area ~ '^[a-z0-9_]{1,40}$'),
  day     date not null default ((now() at time zone 'Pacific/Auckland')::date),
  n       int  not null default 1,
  primary key (user_id, area, day)
);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from public, anon, authenticated;
grant all on public.app_errors to service_role;

create or replace function public.log_app_error(p_area text)
returns void language sql security definer set search_path = public as $$
  insert into public.app_errors(user_id, area) select auth.uid(), p_area
   where auth.uid() is not null and p_area ~ '^[a-z0-9_]{1,40}$'
  on conflict (user_id, area, day) do update set n = least(public.app_errors.n + 1, 50);
$$;
revoke execute on function public.log_app_error(text) from public, anon;
grant execute on function public.log_app_error(text) to authenticated;

create or replace function public.get_device_and_errors(p_days int default 30)
returns json language sql security definer set search_path = public as $$
  with d as (select v.device, count(*) opens, count(distinct v.user_id) people from public.area_views v
         where v.viewed_on >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days,1))
           and v.device is not null and v.user_id not in (select user_id from public.founder_excluded_accounts) group by v.device),
  e as (select a.area, sum(a.n)::int errors, count(distinct a.user_id) people from public.app_errors a
         where a.day >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days,1))
           and a.user_id not in (select user_id from public.founder_excluded_accounts) group by a.area)
  select json_build_object(
    'devices', coalesce((select json_agg(row_to_json(d)) from d), '[]'::json),
    'errors',  coalesce((select json_agg(row_to_json(e) order by e.errors desc) from e), '[]'::json),
    'excluded_accounts', (select count(*) from public.founder_excluded_accounts));
$$;
revoke execute on function public.get_device_and_errors(int) from public, anon, authenticated;
grant execute on function public.get_device_and_errors(int) to service_role;
