-- Area usage counts: which area (tab) of the app a signed-in trustee opened, once per person per area per day.
-- Records only the area name, the person's id and the day. Never the content of anything.
-- Trustees can add their own row and cannot read anyone's. Only service_role (the founder functions) reads totals.
create table if not exists public.area_views (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  area       text not null check (area ~ '^[a-z0-9_]{1,40}$'),
  viewed_on  date not null default ((now() at time zone 'Pacific/Auckland')::date),
  created_at timestamptz not null default now(),
  unique (user_id, area, viewed_on)
);

alter table public.area_views enable row level security;

drop policy if exists "authenticated_insert_own_area_view" on public.area_views;
create policy "authenticated_insert_own_area_view" on public.area_views
  for insert to authenticated with check (user_id = auth.uid());

revoke all on public.area_views from public, anon, authenticated;
grant insert on public.area_views to authenticated;
grant all on public.area_views to service_role;

-- Totals for the founder page. Founder and support-admin accounts are left out so support visits do not count as use.
create or replace function public.get_area_usage(p_days int default 30)
returns table(area text, opens bigint, people bigint)
language sql
security definer
set search_path = public
as $$
  select v.area, count(*)::bigint as opens, count(distinct v.user_id)::bigint as people
  from public.area_views v
  join auth.users u on u.id = v.user_id
  where v.viewed_on >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days, 1))
    and lower(coalesce(u.email, '')) not in ('johnaw9@gmail.com', 'waj@maraehub.co.nz')
  group by v.area
  order by opens desc, v.area;
$$;

revoke execute on function public.get_area_usage(int) from public, anon, authenticated;
grant execute on function public.get_area_usage(int) to service_role;
