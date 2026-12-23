-- Follow-through on actions and tasks, reminder results, and whether trustees come back within a week.
-- Counts only, from data already kept. Never names or what was written. Founder and support accounts are left out of visit counts.
create or replace function public.get_follow_return(p_days int default 30)
returns json language sql security definer set search_path = public as $$
  with w as (select ((now() at time zone 'Pacific/Auckland')::date) today),
  ma as (select count(*) filter (where created_at >= (select today from w) - greatest(p_days,1)) created,
                count(*) filter (where status = 'Completed') done_all,
                count(*) filter (where status <> 'Completed') open_now,
                count(*) filter (where status <> 'Completed' and due_date < (select today from w)) overdue_now,
                count(*) filter (where status <> 'Completed' and due_date is null) no_date
           from public.meeting_actions),
  tk as (select count(*) filter (where created_at >= now() - make_interval(days => greatest(p_days,1))) created,
                count(*) filter (where status = 'completed' and completed_at >= now() - make_interval(days => greatest(p_days,1))) done_in_window,
                round((avg(extract(epoch from (completed_at - created_at)) / 86400)
                  filter (where status = 'completed' and completed_at >= now() - make_interval(days => greatest(p_days,1))))::numeric, 1) avg_days
           from public.tasks),
  rm as (select count(*) sent, count(distinct n.entity_id) actions,
                count(distinct n.entity_id) filter (where a.status = 'Completed') done_now
           from public.notification_log n left join public.meeting_actions a on a.id::text = n.entity_id
          where n.notification_type = 'action_overdue' and n.sent_at >= now() - make_interval(days => greatest(p_days,1))),
  f as (select user_id, min(viewed_on) first_day from public.area_views
         where user_id not in (select user_id from public.founder_excluded_accounts) group by user_id),
  cb as (select count(*) newcomers,
                count(*) filter (where exists (select 1 from public.area_views v where v.user_id = f.user_id
                                                and v.viewed_on > f.first_day and v.viewed_on <= f.first_day + 7)) came_back
           from f where f.first_day <= (select today from w) - 7 and f.first_day >= (select today from w) - 60)
  select json_build_object('actions', (select row_to_json(ma) from ma), 'tasks', (select row_to_json(tk) from tk),
                           'reminders', (select row_to_json(rm) from rm), 'coming_back', (select row_to_json(cb) from cb));
$$;
revoke execute on function public.get_follow_return(int) from public, anon, authenticated;
grant execute on function public.get_follow_return(int) to service_role;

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
    'more',    public.get_follow_return(p_days),
    'excluded_accounts', (select count(*) from public.founder_excluded_accounts));
$$;
revoke execute on function public.get_device_and_errors(int) from public, anon, authenticated;
grant execute on function public.get_device_and_errors(int) to service_role;
