-- Restore the intended grants on Opeke (matches Tineka and Terere, which pass the daily security check).
-- Found 2 Dec 2026: the check flagged 18 SECURITY DEFINER functions open to signed-out users on Opeke;
-- get_trustee_login_activity returned rows to the anon role. Idempotent and safe to re-run.
-- 15 admin/diagnostic functions: service_role only.
-- 3 functions the app calls while signed in (get_marae_display, get_unavailable_dates, is_trustee): authenticated + service_role, no anon.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname in (
        'check_column_generated','check_cron_job_last_success','close_linked_task',
        'find_never_logged_in_trustees','find_orphaned_auth_users','get_anon_granted_policies',
        'get_public_schema_columns','get_schema_migrations_versions',
        'get_security_definer_function_grants','get_storage_buckets',
        'get_storage_security_posture','get_trustee_login_activity','handle_new_auth_user',
        'issue_action_reminder_token','redeem_action_reminder_token')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and p.proname in ('get_marae_display','get_unavailable_dates','is_trustee')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
