import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const preamble = `
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to authenticated;
insert into auth.users values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');
`;

const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const enrollment = await readFile(
  new URL("../supabase/migrations/20261022140000_athlete_houze_enrollments.sql", import.meta.url),
  "utf8",
);
const outbox = await readFile(
  new URL("../supabase/migrations/20261022180000_athlete_houze_delivery_outbox.sql", import.meta.url),
  "utf8",
);
const rollback = await readFile(
  new URL("../supabase/rollbacks/athlete_houze_delivery_rollback.sql", import.meta.url),
  "utf8",
);

const db = new PGlite();
await db.exec(preamble);
await db.exec(enrollment);
await db.exec(outbox);
await db.exec(enrollment);
await db.exec(outbox);

await db.exec(`set role service_role;
insert into public.athlete_houze_enrollments(vanta_user_id, status, houze_identity_id)
values ('${owner}','linked','athlete-owner'), ('${other}','linked','athlete-other');
insert into public.athlete_houze_delivery_outbox(
  vanta_user_id, event_id, idempotency_key, occurred_at, report, status, attempt_count
) values
  ('${owner}','event-owner','idem-owner', now(), '{"schemaVersion":"1.0.0"}'::jsonb, 'pending', 0),
  ('${other}','event-other','idem-other', now(), '{"schemaVersion":"1.0.0"}'::jsonb, 'accepted', 1);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','${owner}', false);`);

for (const table of ["athlete_houze_enrollments", "athlete_houze_delivery_outbox"]) {
  const { rows } = await db.query(`select vanta_user_id from public.${table}`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].vanta_user_id, owner);
  await assert.rejects(db.exec(`update public.${table} set updated_at = now()`), /permission denied/);
  await assert.rejects(db.exec(`delete from public.${table}`), /permission denied/);
}
await assert.rejects(
  db.exec(`insert into public.athlete_houze_enrollments(vanta_user_id, status) values ('${owner}','linked')`),
  /permission denied/,
);
await assert.rejects(
  db.exec(`insert into public.athlete_houze_delivery_outbox(vanta_user_id, event_id, idempotency_key, occurred_at, report)
    values ('${owner}','forged','forged', now(), '{"cameraMediaUrl":"https://example.invalid/raw"}'::jsonb)`),
  /permission denied/,
);

await db.exec("reset role; set role anon");
await assert.rejects(db.exec("select * from public.athlete_houze_delivery_outbox"), /permission denied/);

await db.exec("reset role; set role service_role");
await assert.rejects(
  db.exec(`update public.athlete_houze_delivery_outbox set attempt_count = 9 where event_id = 'event-owner'`),
  /check constraint/,
);
await assert.rejects(
  db.exec(`update public.athlete_houze_delivery_outbox set status = 'connected' where event_id = 'event-owner'`),
  /check constraint/,
);
await assert.rejects(
  db.exec(`update public.athlete_houze_delivery_outbox set next_attempt_at = null where event_id = 'event-owner'`),
  /null value/,
);
await db.exec(`update public.athlete_houze_delivery_outbox set status = 'failed', attempt_count = 1, next_attempt_at = now() where event_id = 'event-owner'`);
const leased = await db.query(`update public.athlete_houze_delivery_outbox
  set status = 'sending', attempt_count = 2, next_attempt_at = now() + interval '2 minutes'
  where event_id = 'event-owner' and status = 'failed' and attempt_count = 1
  returning status, attempt_count`);
assert.equal(leased.rows[0].status, "sending");
assert.equal(leased.rows[0].attempt_count, 2);
const held = await db.query(`update public.athlete_houze_delivery_outbox
  set status = 'held', attempt_count = 5
  where event_id = 'event-owner' and status = 'sending'
  returning status`);
assert.equal(held.rows[0].status, "held");
await assert.rejects(
  db.exec(`insert into public.athlete_houze_delivery_outbox(
    vanta_user_id, event_id, idempotency_key, occurred_at, report, status
  ) values ('${owner}','event-owner','again', now(), '{}'::jsonb, 'pending')`),
  /duplicate key/,
);

await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${owner}', false)`);
await assert.rejects(
  db.exec(`update public.athlete_houze_delivery_outbox set attempt_count = 3 where event_id = 'event-owner'`),
  /permission denied/,
);
await db.exec(`select set_config('request.jwt.claim.sub','${other}', false)`);
const hidden = await db.query(`select event_id from public.athlete_houze_delivery_outbox where event_id = 'event-owner'`);
assert.equal(hidden.rows.length, 0);

await db.exec("reset role; set role service_role");
await assert.rejects(db.exec(rollback), /REFUSE: Houze integration rows exist/);
await db.close();

const empty = new PGlite();
await empty.exec(preamble);
await empty.exec(enrollment);
await empty.exec(outbox);
await empty.exec(rollback);
const gone = await empty.query(`select to_regclass('public.athlete_houze_enrollments') as enrollments, to_regclass('public.athlete_houze_delivery_outbox') as deliveries`);
assert.equal(gone.rows[0].enrollments, null);
assert.equal(gone.rows[0].deliveries, null);
await empty.exec(enrollment);
await empty.exec(outbox);
await empty.exec(`set role service_role; insert into public.athlete_houze_enrollments(vanta_user_id, status) values ('${owner}','pending')`);
await empty.close();
console.log("PASS: migration rerun; server writes; owner-only reads; client forgery denied; retry bounds; duplicate event; rollback refusal and empty rollback.");
