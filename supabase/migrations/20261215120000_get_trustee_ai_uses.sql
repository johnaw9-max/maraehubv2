-- Founder Dashboard: AI uses by trustees only (counts only). The founder is matched on the
-- sign-in email, because the founder's profile email is an internal address.
create or replace function public.get_trustee_ai_uses(p_days integer default 30)
returns bigint
language sql
security definer
set search_path to 'public'
as $$
  select count(*)::bigint
  from public.ai_usage_log a
  join auth.users u on u.id = a.user_id
  where a.status = 'ok'
    and a.created_at >= now() - make_interval(days => greatest(p_days, 1))
    and lower(coalesce(u.email, '')) not in ('johnaw9@gmail.com', 'waj@maraehub.co.nz');
$$;
revoke all on function public.get_trustee_ai_uses(integer) from public, anon, authenticated;
grant execute on function public.get_trustee_ai_uses(integer) to service_role;
