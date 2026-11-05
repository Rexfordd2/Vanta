-- Local Development only. `supabase db push` does not apply this file.
-- Production must not trust the shared Clerk Development issuer.

do $$
begin
  if coalesce(current_setting('request.jwt.claim.iss', true), '') <> '' then
    raise exception 'refusing to seed the Clerk Development issuer inside a request';
  end if;

  insert into vanta_identity.allowed_issuers (issuer, environment)
  values ('https://outgoing-mite-62.clerk.accounts.dev', 'development')
  on conflict (issuer) do nothing;
end
$$;
