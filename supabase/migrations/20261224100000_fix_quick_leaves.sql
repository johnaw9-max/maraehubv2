-- Fix: visits before time-on-screen existed have seconds = 0 and were counted as "left fast".
-- Quick leaves now counts only visits where seconds were recorded and under 10.
create or replace function public.get_area_depth(p_days int default 30)
returns table(area text, opens bigint, people bigint, quick_leaves bigint, avg_seconds numeric)
language sql
security definer
set search_path = public
as $$
  select v.area, count(*)::bigint, count(distinct v.user_id)::bigint,
         count(*) filter (where v.seconds between 1 and 9)::bigint,
         round(avg(v.seconds) filter (where v.seconds > 0), 0)
  from public.area_views v
  join auth.users u on u.id = v.user_id
  where v.viewed_on >= ((now() at time zone 'Pacific/Auckland')::date - greatest(p_days, 1))
    and lower(coalesce(u.email, '')) not in ('johnaw9@gmail.com', 'waj@maraehub.co.nz')
  group by v.area
  order by 2 desc, v.area;
$$;
revoke execute on function public.get_area_depth(int) from public, anon, authenticated;
grant execute on function public.get_area_depth(int) to service_role;
