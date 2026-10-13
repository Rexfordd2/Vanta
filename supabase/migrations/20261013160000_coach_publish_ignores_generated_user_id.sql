-- Coach publish updates status and published_to_athlete only.
-- rep_analyses.user_id is a stored generated copy of athlete_id. In a BEFORE
-- trigger NEW.user_id is still null, so the score guard treated an honest
-- publish as a score change. Ignore that generated column. Clients still
-- cannot set it, and every other column remains server-owned.

create or replace function public.tg_rep_analyses_score_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_allowed text[] := array['status', 'published_to_athlete', 'updated_at', 'user_id'];
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op <> 'UPDATE' then
      raise exception 'analysis results are written by the server'
        using errcode = '42501';
    end if;
    if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
      raise exception 'analysis scores are written by the server'
        using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
