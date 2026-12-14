-- Fix: area opens were never recorded. The app inserts with "ignore duplicates" (ON CONFLICT DO NOTHING),
-- and Postgres then needs SELECT permission plus a SELECT policy on the table, so every insert was refused silently.
-- Safe: a trustee can still only see their OWN rows (user_id = auth.uid()); only service_role reads the totals.
grant select on public.area_views to authenticated;
drop policy if exists "authenticated_select_own_area_view" on public.area_views;
create policy "authenticated_select_own_area_view" on public.area_views
  for select to authenticated using (user_id = auth.uid());
