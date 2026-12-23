-- "Is it helping?" counts for the founder page. Counts only: no names, no content.
-- weekly_counts keeps one row per week so a trend can be shown. Founder functions only (service_role).
create table if not exists public.weekly_counts (
  week_start    date primary key,
  taken_at      timestamptz not null default now(),
  items_total   int not null,
  with_owner    int not null,
  with_date     int not null,
  overdue       int not null,
  max_owned     int not null
);
alter table public.weekly_counts enable row level security;
revoke all on public.weekly_counts from public, anon, authenticated;
grant all on public.weekly_counts to service_role;

-- Open items from the five lists, as (owner, date). Done or closed items are left out.
create or replace view public.open_items_for_counts as
  select responsible_name::text as owner, due_date as due from public.compliance_items
  union all
  select owner::text, review_date from public.risk_register where coalesce(status,'') <> 'Closed'
  union all
  select owner::text, deadline from public.grants where coalesce(status,'') not in ('approved','declined')
  union all
  select responsible_name::text, target_date from public.goals where coalesce(status,'') <> 'completed'
  union all
  select lead::text, due_date from public.projects where coalesce(status,'') <> 'completed';
revoke all on public.open_items_for_counts from public, anon, authenticated;
grant select on public.open_items_for_counts to service_role;

create or replace function public.current_is_it_helping()
returns table(items_total int, with_owner int, with_date int, overdue int, max_owned int)
language sql
security definer
set search_path = public
as $$
  with o as (select nullif(btrim(owner), '') as owner, due from public.open_items_for_counts),
       per as (select owner, count(*) n from o where owner is not null group by owner)
  select (select count(*) from o)::int,
         (select count(*) from o where owner is not null)::int,
         (select count(*) from o where due is not null)::int,
         (select count(*) from o where due < ((now() at time zone 'Pacific/Auckland')::date))::int,
         coalesce((select max(n) from per), 0)::int;
$$;
revoke execute on function public.current_is_it_helping() from public, anon, authenticated;
grant execute on function public.current_is_it_helping() to service_role;

-- Saves this week's row (week starts Monday, Auckland). Safe to run twice in a week: it overwrites that week.
create or replace function public.take_weekly_counts()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare w date := date_trunc('week', (now() at time zone 'Pacific/Auckland'))::date;
begin
  insert into public.weekly_counts(week_start, taken_at, items_total, with_owner, with_date, overdue, max_owned)
  select w, now(), c.items_total, c.with_owner, c.with_date, c.overdue, c.max_owned from public.current_is_it_helping() c
  on conflict (week_start) do update
    set taken_at = excluded.taken_at, items_total = excluded.items_total, with_owner = excluded.with_owner,
        with_date = excluded.with_date, overdue = excluded.overdue, max_owned = excluded.max_owned;
end;
$$;
revoke execute on function public.take_weekly_counts() from public, anon, authenticated;
grant execute on function public.take_weekly_counts() to service_role;

-- What the founder card reads: live figures, the first saved week (baseline), last week's row, and when we last counted.
create or replace function public.get_is_it_helping()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'now',       (select row_to_json(c) from public.current_is_it_helping() c),
    'baseline',  (select row_to_json(w) from (select week_start, items_total, with_owner, with_date, overdue from public.weekly_counts order by week_start asc limit 1) w),
    'previous',  (select row_to_json(w) from (select week_start, overdue from public.weekly_counts
                    where week_start < date_trunc('week', (now() at time zone 'Pacific/Auckland'))::date
                    order by week_start desc limit 1) w),
    'last_counted', (select max(taken_at) from public.weekly_counts)
  );
$$;
revoke execute on function public.get_is_it_helping() from public, anon, authenticated;
grant execute on function public.get_is_it_helping() to service_role;
