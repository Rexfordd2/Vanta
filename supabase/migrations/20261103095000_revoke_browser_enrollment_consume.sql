-- consume_enrollment_invitation accepts an invitation id, an auth user id, and an
-- email from the caller. The application invokes it with the service-role
-- client. Browser roles must not be able to call it directly.

revoke all on function public.consume_enrollment_invitation(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.consume_enrollment_invitation(uuid, uuid, text)
  to service_role;
