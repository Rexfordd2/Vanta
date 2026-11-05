-- A Clerk token that is past its own exp must not resolve a Vanta profile,
-- including when the data API still accepts the signature inside a leeway window.

create or replace function vanta_identity.profile_id()
returns uuid
language sql
stable
security definer
set search_path = vanta_identity, public
as $$
  select link.profile_id
  from vanta_identity.clerk_links link
  join vanta_identity.allowed_issuers allowed
    on rtrim(allowed.issuer, '/') = rtrim(auth.jwt() ->> 'iss', '/')
  where link.issuer = allowed.issuer
    and link.clerk_sub = nullif(auth.jwt() ->> 'sub', '')
    and link.revoked_at is null
    and coalesce(auth.jwt() ->> 'exp', '') ~ '^[0-9]+$'
    and (auth.jwt() ->> 'exp')::bigint > floor(extract(epoch from now()))::bigint
$$;
