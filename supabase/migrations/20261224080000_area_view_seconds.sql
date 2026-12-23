-- Time spent on an area: seconds only (never content). Lets us tell a screen that is opened and left straight away
-- from one that is used. Trustees can set only their own row for today; they cannot read anyone's.
alter table public.area_views add column if not exists seconds int not null default 0;

create or replace function public.log_area_seconds(p_area text, p_seconds int)
returns void
language sql
security definer
set search_path = public
as $$
  update public.area_views
     set seconds = greatest(seconds, least(greatest(p_seconds, 0), 3600))
   where user_id = auth.uid()
     and area = p_area
     and viewed_on = ((now() at time zone 'Pacific/Auckland')::date);
$$;
revoke execute on function public.log_area_seconds(text, int) from public, anon;
grant execute on function public.log_area_seconds(text, int) to authenticated;

-- Founder report: per area, people, opens, how many opens were left within 10 seconds, and the longest stay in seconds.
create or replace function public.get_area_depth(p_days int default 30)
returns table(area text, opens bigint, people bigint, quick_leaves bigint, avg_seconds numeric)
language sql
security definer
set search_path = public
as $$
  select v.area, count(*)::bigint, count(distinct v.user_id)::bigint,
         count(*) filter (where v.seconds < 10)::bigint,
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
