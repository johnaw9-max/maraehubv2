-- Founder Dashboard: "Last seen" = the later of last sign-in and the latest session refresh.
-- A phone that stays signed in refreshes its session while the app is open, but last_sign_in_at
-- only changes on a fresh sign-in. Dates only. No tokens, no passwords.
-- Callable by the service role only (the founder feeds), same as get_trustee_login_activity.
create or replace function public.get_trustee_last_seen()
returns table(id uuid, last_seen_at timestamptz)
language sql
security definer
set search_path to 'public'
as $$
  select u.id,
         greatest(
           u.last_sign_in_at,
           max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) at time zone 'UTC'
         ) as last_seen_at
  from auth.users u
  left join auth.sessions s on s.user_id = u.id
  group by u.id, u.last_sign_in_at;
$$;

revoke all on function public.get_trustee_last_seen() from public, anon, authenticated;
grant execute on function public.get_trustee_last_seen() to service_role;
