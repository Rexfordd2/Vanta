-- Isolated from the Clerk identity migration.
-- Do not apply to production without explicit founder authorization.
--
-- 20260731212901 revoked execute from public and granted service_role.
-- Hosted Supabase default privileges also grant execute to anon and
-- authenticated when the function is created. Revoking public does not
-- remove those role grants.
--
-- consume_enrollment_invitation is security definer. It does not read
-- auth.uid(). A caller who knows a pending invitation id and its email
-- can mark that invitation accepted and store any auth_user_id. The
-- function does not write profiles, roles, or team membership.
-- The application calls it only with the service-role client.
-- Signed-in invite completion uses finalize_enrollment_invitation_acceptance,
-- which stays executable by authenticated.

revoke all on function public.consume_enrollment_invitation(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.consume_enrollment_invitation(uuid, uuid, text)
  to service_role;

comment on function public.consume_enrollment_invitation(uuid, uuid, text) is
  'Service-role invitation consumption. Browser roles cannot execute it. Returns null when the id, pending status, email, or expiry does not match.';
