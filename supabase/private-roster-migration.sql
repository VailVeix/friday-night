-- Run once on existing installations after admin-migration.sql.
-- Keep the helper for code-gated watch_api and password-gated watch_admin calls,
-- but disallow direct roster requests by browser roles.
revoke all on function public.watch_people() from public, anon, authenticated;
