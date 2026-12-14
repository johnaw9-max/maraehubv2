-- Founder Dashboard: what each trustee actually did (from audit_log), last N days.
-- Counts only. No notes, names of records or content. Founder/support accounts excluded.
-- Callable by the service role only (the get-founder-kpis edge function), same as get_area_usage.
create or replace function public.get_trustee_activity(p_days integer default 30)
returns table(email text, action text, resource_type text, n bigint, last_at timestamptz)
language sql
security definer
set search_path to 'public'
as $$
  select lower(a.user_email) as email,
         a.action,
         coalesce(a.resource_type, '') as resource_type,
         count(*)::bigint as n,
         max(a.created_at) as last_at
  from public.audit_log a
  where a.created_at >= now() - make_interval(days => greatest(p_days, 1))
    and a.user_email is not null
    and lower(a.user_email) not in ('johnaw9@gmail.com', 'waj@maraehub.co.nz')
  group by 1, 2, 3
  order by n desc, 1;
$$;

revoke all on function public.get_trustee_activity(integer) from public, anon, authenticated;
grant execute on function public.get_trustee_activity(integer) to service_role;
