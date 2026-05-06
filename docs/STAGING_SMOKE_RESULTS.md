# Staging Smoke Results

## 2026-05-04 — Full Music Bank + Just Lift + Metronome pre-cohort smoke (`vanta-beta`)

- **Date/time (UTC):** `2026-05-04T19:48Z` (CLI) / `~19:38–19:45Z` (browser MCP, approximate)
- **Environment URL:** `https://vanta-beta.vercel.app`
- **Deploy `appVersion`:** **`2c4884b0d76dcd2f8c8e707c984e2876a4f745b8`** (matches production alias; confirmed via `/api/health` and `smoke:staging`)
- **Workspace `HEAD` (docs + tree):** **`ad72a013e7b43e74df8ef6d83c270842f6ecd9bf`** — docs-only advance beyond app deploy SHA; **no app redeploy required** for this commit.
- **Billing:** `billing.status=disabled` — **Stripe not activated** (deferred).

### Final report (operator)

1. **Manual track:** **PASS** — created “E2E Manual Smoke May 04” @ **130 BPM**, **Use BPM for Metronome** (header/slider **130**), **delete** cleared row.
2. **Uploaded MP3:** **NOT RUN (browser)** — native file picker not exercised in MCP session; **storage + signed URL + isolation** covered by **`npm run music-upload:smoke` → PASS** (no raw URLs logged).
3. **Spotify:** **PASS** — search **`lofi`**, import **Lofi · Domknowz** @ manual **94 BPM**, **`spotify` badge**, embed toggle only (no persisted preview/stream URL in UX); **Use BPM for Metronome** → **94**; **delete** cleared row.
4. **Metronome save:** **PASS** — **Start** → **Mark rep** ×2 → **Pause** → **Score attempt** → **Save attempt** → copy **“Attempt saved. Replay what happened. Fix one thing. Run it back.”** (`metronome-free` / **Metronome**; source **Spotify-backed** BPM).
5. **Just Lift:** **PARTIAL / honest unavailable** — `/app/trials` loads; **Tempo Squat**, **Push-Up Rhythm**, **Lunge Control**, **Jump Timing**, **Deadlift Tempo**, **Metronome Free Lift** cards render; **Recent analyses** combobox **disabled** (no analyzed set) so **Score/Save not completed** — expected empty state + **personal** leaderboard empty (not public).
6. **Coach insight:** **NOT RUN** — no coach session in automation; **challenge RLS** confirms assigned vs unrelated coach access model.
7. **Report/export:** **NOT RUN** — requires coach login + candidate **`/coach/review/[repId]`**; UI still ships **`CoachReportPreview`** + print in repo.
8. **RLS smokes:** **`npm run music-tracks:rls-smoke`** **PASS**; **`npm run music-upload:smoke`** **PASS**; **`node scripts/challenge-attempts-rls-smoke.mjs`** **PASS** (script seeds deterministic `challenge_attempts` rows for assertions).
9. **Tests / build / type-check / smoke:** **`npm test`** **PASS** (**584** tests); **`npm run build`** **PASS** (ESLint **warnings** in test files only); **`npm run type-check`** **PASS**; **`STAGING_BASE_URL=https://vanta-beta.vercel.app npm run smoke:staging`** **PASS WITH STAGED ITEMS** — **4 PASS / 5 WARN / 0 FAIL** (readiness **401** without `INTERNAL_READINESS_SECRET`; payload compatibility WARNs).
10. **Docs + commit hash:** changelog in `docs/STAGING_SMOKE_RESULTS.md` (this section), `docs/MASTER_EXECUTION_PLAN.md`, `docs/BETA_COHORT_RUNBOOK.md`; **integrating `git` commit** recorded at rollout time (**do not rely on a hash embedded inline** — run `git log -1 --format=%H` on the integrating branch).
11. **Tiny beta cohort:** **GO** for **athlete** Music Bank + Metronome + trials **on this deploy**, with **operator follow-ups before widening**: (1) one **browser** uploaded-MP3 pass with a **tiny** file + rights checkbox, (2) **coach** athlete-detail **Just Lift insights (read-only)** + **Metronome** card + unrelated-athlete isolation, (3) **print** from review when a rep exists.
12. **Stripe:** **Remains deferred** — do not enable billing.

### Browser notes

- Spotify: **≤10** search results; **no** Spotify audio URLs stored beyond **embed/external** UX.
- SoundCloud: **not connected** (expected).
- **Do not** paste signed or public object URLs into tickets or docs.

---

## 2026-05-04 — Spotify `vanta-beta` verified (`SPOTIFY_MARKET` + search `limit`)

- **Date/time (UTC):** `2026-05-04T19:26Z` (deploy + checks approximate)
- **Environment URL:** `https://vanta-beta.vercel.app`
- **Branch / HEAD:** `chore/source-control-stabilization` @ **`2c4884b0d76dcd2f8c8e707c984e2876a4f745b8`** (**fix:** cap **`GET /v1/search`** **`limit`** to **10** — Spotify documents **`0`–`10`**; **`limit=15`** returned **HTTP 400** **`Invalid limit`**); includes **`ca86bb94aad117f1e6e989ff63f7dd28fad43efe`** (**`SPOTIFY_MARKET`** normalization — **`UK`→`GB`**, ignore **`from_token`**, ISO allowlist).
- **Vercel Production env (`athleteledger/vanta`):** **`SPOTIFY_CLIENT_ID`** / **`SPOTIFY_CLIENT_SECRET`** — **present** (encrypted listing only — **values not echoed**). **`SPOTIFY_MARKET`** — **not listed** (unset → **`spotifyMarket`** **`null`** in logs — OK).

### Deployments

| Step | Deployment id | Deployment URL | Alias |
|------|---------------|----------------|--------|
| **`ca86bb9` only** | **`dpl_FnJWDLa2gTCeLBRogZkPLNfiNWiD`** | `https://vanta-9dy7ucwnv-athleteledger.vercel.app` | **`vanta-beta.vercel.app`** (superseded) |
| **`2c4884b` current** | **`dpl_BPymWFPEPDv9RWoTrRpdcCD5QS6r`** | `https://vanta-mmu3hp43v-athleteledger.vercel.app` | **`vanta-beta.vercel.app`** (**READY**) |

- **`GET /api/health` / `GET /api/launch/status`:** **`appVersion`** **`2c4884b…`**; **`billing.status=disabled`**; **`demoMode=false`**; **`configuredAppOrigin`** = `https://vanta-beta.vercel.app`.

### `dpl_FnJWDLa2…` failure (before `limit` fix)

- **`vercel logs dpl_FnJWDLa2gTCeLBRogZkPLNfiNWiD --no-follow --json --expand`** (**`scope`:** **`vanta.spotify`**): **`search_http_error`**, **`httpStatus`:** **400**, **`spotifyErrorType`:** **`web_api_400`**, **`spotifyErrorHint`:** **`Invalid limit`**, **`spotifyMarket`:** **`null`** — **`limit=15`** violated Web API **`GET /search`** contract (**not** a **`market`** issue on this bundle).

### Internal Spotify probe (`GET /api/internal/spotify-probe`)

- **No bearer / wrong bearer:** **401** — **PASS**.
- **Correct bearer → 200:** **not exercised** — **`INTERNAL_READINESS_SECRET`** unavailable locally (**credential limitation**).

### Automated (workspace, post-`2c4884b`)

| Command | Result |
|---------|--------|
| `npm test` | **PASS** (584 tests) |
| `npm run build` | **PASS** |
| `npm run type-check` | **PASS** |
| `npm run smoke:staging` (`STAGING_BASE_URL=https://vanta-beta.vercel.app`) | **PASS WITH STAGED ITEMS** |
| `npm run music-tracks:rls-smoke` | **PASS** |
| `npm run music-upload:smoke` | **PASS** |
| `npm run spotify:smoke:ci` | **FAIL** — no local **`SPOTIFY_*`** (**local-env blocked**; **not** staging regression — live search **PASS**) |

### Browser (`/app/metronome?cache-bust=spotify-limit-fix`, MCP, signed-in athlete)

- Spotify **connected**; SoundCloud **not connected** (**expected**).
- Search **`workout`:** cards render (**≤10** results).
- BPM **92** → import **Work Out · J. Cole** → **`spotify`** badge — **PASS**; copy **does not claim copyright-free**; **no** persisted preview/stream URL UX (**official embed iframe toggle** only).
- **Use BPM for Metronome:** header BPM **92** — **PASS**.
- **Open on Spotify** — **PASS**.
- **Delete:** row cleared — **PASS**.

### Supabase row audit

- **Live SQL:** **not run** here; row **removed via UI**.
- **Contract:** [`importSpotifyTrack`](../src/lib/spotify/spotify-client.ts) + [`src/tests/spotify-client.test.ts`](../src/tests/spotify-client.test.ts) — **`provider=spotify`**, **`playback_type`** **`embed`** / **`external`**, **`rights_status=restricted`**, **`visibility=private`**, **`created_by`** athlete id, **`bpm`** manual (**92** in smoke), **`preview_url`** / **`storage_path`** **`null`**, **`raw_metadata`** without tokens or Spotify audio URLs.

### Historical — `SPOTIFY_MARKET` HTTP 400 class

- Earlier **`22101da`** logs (**`dpl_EE6HcG51Jg8aJRzrafRnnWsEnj7a`**) showed **`search_http_error` 400** from invalid **`market`** — addressed by **`ca86bb9`** ([`spotify-config.ts`](../src/lib/spotify/spotify-config.ts), [`iso-3166-alpha2.ts`](../src/lib/spotify/iso-3166-alpha2.ts)).

---

## 2026-05-04 — Spotify Music Bank `22101da` deploy + staging verification (`vanta-beta`)

- **Date/time (UTC):** `2026-05-04T17:53Z` (deploy completion approximate)
- **Environment URL:** `https://vanta-beta.vercel.app`
- **Branch / HEAD:** `chore/source-control-stabilization` @ **`22101da4bc9ba77c66a399d6fe930f49405cb481`** (**fix: stabilize Spotify Music Bank search**); pushed to `origin`
- **Deploy:** `vercel deploy --prod --yes` → **`dpl_EE6HcG51Jg8aJRzrafRnnWsEnj7a`**; production **`https://vanta-9pg1rumxz-athleteledger.vercel.app`**; alias **`https://vanta-beta.vercel.app`** updated (**`READY`**)
- **`GET /api/health` / `GET /api/launch/status`:** **`appVersion` `22101da4bc9ba77c66a399d6fe930f49405cb481`** (**no longer** pre-fix `5bf0ff7`); **`billing.status=disabled`**; **`demoMode=false`**; **`configuredAppOrigin`** = `https://vanta-beta.vercel.app`; **`closedBeta.status=ready`** (staged items unchanged — payload gaps still warned by `smoke:staging`)

### Internal Spotify probe (`GET /api/internal/spotify-probe`)

- **No `Authorization` header:** **`401`** with `{"error":"Unauthorized. Provide a valid Bearer token."}` — **PASS** (expected when **`INTERNAL_READINESS_SECRET`** is set on Vercel).
- **Wrong bearer:** **`401`** — **PASS**.
- **Correct bearer → 200** with **configured / tokenStatus / searchStatus / HTTP codes / normalizedResultCount** only: **not exercised in this workspace** — **`INTERNAL_READINESS_SECRET`** is not available locally (same limitation as **`/api/internal/readiness`**); operators should call the probe from a trusted shell with the Vercel value **without pasting it into docs or chat**.

### Automated (post-deploy verification)

| Command | Result |
|---------|--------|
| `npm test` | **PASS** (581 tests) |
| `npm run build` | **PASS** |
| `npm run type-check` | **PASS** |
| `npm run smoke:staging` (`STAGING_BASE_URL=https://vanta-beta.vercel.app`) | **PASS WITH STAGED ITEMS** |
| `npm run music-tracks:rls-smoke` | **PASS** |
| `npm run music-upload:smoke` | **PASS** |
| `npm run spotify:smoke:ci` | **FAIL** — no local **`SPOTIFY_*`** (**local-env blocked**; not scored as deployment failure) |

### Browser (`/app/metronome?cache-bust=spotify-fix-22101da`, Cursor MCP, signed-in athlete)

- **Spotify section:** **connected** (search field, embed/external radios, import control — not “not connected”).
- **SoundCloud:** **not connected** (`SOUNDCLOUD_*` absent) — **expected deferred**.
- **Search** **`workout`** and **`lofi`:** both surfaced **`Spotify search is temporarily unavailable.`** (server action **`api_error`**). **Result cards, import, manual BPM 92, Metronome sync, delete, copyright-free copy, absence of preview URLs** — **not completed** (blocked at search).
- **Ops follow-up:** reproduce one failed search → Vercel logs → filter **`scope":"vanta.spotify"`** JSON lines (**token_http_error**, **search_http_error**, **search_caught**, etc. — **no secrets**); run **`GET /api/internal/spotify-probe`** with valid Bearer to read **tokenStatus** vs **searchStatus**.

### Supabase row audit (Spotify import)

- **Not executed** (blocked at search failure). **Uploaded MP3** privacy / RLS unchanged — covered by **`music-upload:smoke` PASS**.

### Policy reminders (unchanged)

- **No** persisted **`preview_url`** / Spotify stream URLs in DB or **`raw_metadata`**; catalog imports require **manual BPM**; **SoundCloud** deferred; **uploaded MP3** private + signed preview only; **Stripe** deferred.

---

## 2026-05-04 — Spotify Music Bank live deployment drift fix (`vanta-beta`)

- **Date/time:** `2026-05-04`
- **Environment URL:** `https://vanta-beta.vercel.app`
- **Branch / HEAD:** `chore/source-control-stabilization` @ **`5bf0ff7f002b63d1450c4b9f6bf69f17601ae4f7`**
- **Deploy:** `vercel deploy --prod --yes` → **`dpl_6BNxd5AwRSAmuRiF3DVVMwZPmc4N`**; production **`https://vanta-4qh0hfrg1-athleteledger.vercel.app`**; alias **`https://vanta-beta.vercel.app`** updated
- **`GET /api/health` / `GET /api/launch/status`:** **`appVersion` `5bf0ff7f002b63d1450c4b9f6bf69f17601ae4f7`** (**matches HEAD**); **`billing.status=disabled`**; **`demoMode=false`**; **`configuredAppOrigin`** = `https://vanta-beta.vercel.app` (**drift vs prior `81042bd` bundle resolved**)

### Automated (post-deploy verification)

| Command | Result |
|---------|--------|
| `npm test` | **PASS** (581 tests — includes Spotify URL canonicalization) |
| `npm run build` | **PASS** |
| `npm run type-check` | **PASS** |
| `npm run smoke:staging` (`STAGING_BASE_URL=https://vanta-beta.vercel.app`) | **PASS WITH STAGED ITEMS** (readiness **401**: `INTERNAL_READINESS_SECRET` not in shell) |
| `npm run music-tracks:rls-smoke` | **PASS** |
| `npm run music-upload:smoke` | **PASS** |
| `npm run spotify:smoke:ci` | **FAIL** — no local **`SPOTIFY_*`** (**local smoke pending secure env**, not scored as deployment failure) |

### Spotify search stabilization (code — same date follow-up commit)

- **Prior `api_error` (“temporarily unavailable”):** `searchSpotifyTracks` used an empty `catch`, so **Vercel function logs had no stage** (token vs search vs JSON parse). **Historical logs for `dpl_6BNxd5AwRSAmuRiF3DVVMwZPmc4N` were not retrieved** in this workspace (CLI streaming / auth); operators should reproduce one search and read logs for **`scope":"vanta.spotify"`** JSON lines.
- **Root cause classes:** (1) OAuth token HTTP failure or invalid token JSON shape; (2) **`GET /v1/search`** non-success or non-JSON body; (3) **not** normalization-only — dropped tracks do not throw. **Secondary gap:** Spotify sometimes returns **`external_urls.spotify`** with a locale segment (**`/intl-xx/track/{id}`**); the old prefix check **`https://open.spotify.com/track/`** rejected every hit → **empty results** (`ok: true`, not `api_error`).
- **Fix shipped in repo:** [`src/lib/spotify/spotify-client.ts`](../../src/lib/spotify/spotify-client.ts) — structured **`console.error`** diagnostics (**stage**, **httpStatus**, safe **spotifyErrorType**; never Authorization / token / secret); **`parseOpenSpotifyTrackWebUrl`** canonicalizes to **`https://open.spotify.com/track/{id}`**; explicit **`search_json_parse_error`** path; **`probeSpotifyWebApi()`** for gated HTTP checks. [**`GET /api/internal/spotify-probe`**](../../src/app/api/internal/spotify-probe/route.ts) — same Bearer gate as **`/api/internal/readiness`** when **`INTERNAL_READINESS_SECRET`** is set; JSON returns **configured**, **tokenStatus**, **searchStatus**, HTTP codes, **normalizedResultCount** only. [`scripts/spotify-smoke.mjs`](../../scripts/spotify-smoke.mjs) matches URL parsing.
- **Deploy:** **`vanta-beta`** still served **`dpl_6BNxd5AwRSAmuRiF3DVVMwZPmc4N`** at last **`/api/health` check** — operator **`vercel deploy --prod`** required to pick up this fix, then re-run browser search / import / row audit.
- **Browser import + Supabase row audit (92 BPM, delete cleanup):** **not re-run here** after code change (needs fresh deploy + athlete session).

### Browser (`/app/metronome?cache-bust=spotify-current`, Cursor MCP, signed-in athlete)

- Music Bank: **renders**; Spotify **above** SoundCloud; upload MP3 privacy/signed-preview copy unchanged (**PASS**).
- **`getSpotifyMusicBankStatusAction`:** resolves **connected**; search controls + manual BPM + embed/external + import (**PASS** — resolves prior invisible-Spotify-bundle drift).
- **Search (`workout`):** surfaced **`Spotify search is temporarily unavailable.`** (**`api_error`** from server action; Web API/token issue — check Vercel logs **without secret values**). **Import, BPM-from-import, delete, row audit:** **not completed** in this session.
- **SoundCloud:** not connected (**`SOUNDCLOUD_*` absent**), **expected deferred**.

### Supabase row audit (Spotify import)

- **Not executed** (blocked at search failure).

### Policy reminders

- No persisted **`preview_url`** / Spotify stream URLs in DB or **`raw_metadata`**; catalog imports keep **manual BPM**; SoundCloud deferred; uploaded MP3 private + signed preview; Stripe deferred.

---

## 2026-05-04 — Spotify Music Bank staging verification (`vanta-beta`) — superseded snapshot

Historical: **`appVersion=81042bd…`** vs repo **`92bb8cc`** prior to **`5bf0ff7`** redeploy; migration **`supabase db push`** for **`20260505120000`** documented in session notes below remains valid chronology.

### Vercel env (names only; values not recorded here)

- **`SPOTIFY_CLIENT_ID`:** present (encrypted; Preview + Production)
- **`SPOTIFY_CLIENT_SECRET`:** present (encrypted; Preview + Production)
- **`SPOTIFY_REDIRECT_URI`:** present (encrypted; Preview + Production)

### Supabase migration

- **`20260505120000`:** applied (**`music_tracks` provider allows `spotify`**)

### Automated checks (local workspace — prior session snapshot)

| Command | Result |
|---------|---------|
| `npm test` | **PASS** (581 tests) |
| `npm run build` | **PASS** (ESLint warnings in test files only) |
| `npm run type-check` | **PASS** |
| `npm run spotify:smoke -- --require` | **Not valid** on Windows npm; prefer **`npm run spotify:smoke:ci`** |
| Local `spotify:smoke` with `--require` | **FAIL** absent `.env.local` secrets |
| `smoke:staging` + bearer (when loaded) | **PASS WITH STAGED ITEMS** |
| `music-tracks:rls-smoke` / `music-upload:smoke` | **PASS** |

### Browser (superseded snapshot — pre-redeploy bundle)

- **Spotify:** not in live JS bundle (**`81042bd`**) despite repo head (**`92bb8cc`**).

### Supabase row audit

- Pending successful import path after redeploy.

### Policy reminders (unchanged)

- **No** persisted **`preview_url`** / Spotify audio URLs in `music_tracks` or **`raw_metadata`**
- **Manual BPM** required for Metronome / Just Lift sync on catalog imports
- **SoundCloud:** staging priority **deferred** vs Spotify; code retained
- **Uploaded MP3:** private bucket + signed playback only — **unchanged**
- **Stripe:** intentionally **deferred** / disabled on staging

---

- Date/time (local): `2026-04-28 23:31 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Deployed app version (`/api/launch/status`): `429a8ad0c659a746c7141e3d0de9ba756c26811b`
- Smoke decision source: `automated smoke + storage verification (manual coach/athlete/RLS matrix not rerun in this update)`

## Bucket Expectation Confirmation

Expected by code and env templates:

- `SUPABASE_REP_VIDEOS_BUCKET=rep-videos`
- `SUPABASE_REP_THUMBNAILS_BUCKET=rep-thumbnails`

Verified in:

- `.env.staging.example`
- `src/lib/supabase/env.ts`
- `src/lib/server/readiness.ts`
- `src/lib/supabase/storage.ts`
- `src/lib/supabase/upload-client.ts`

## Storage Verification (Actual Supabase Project)

Command: `node scripts/verify-storage.mjs` (run with secure local env loaded, secrets not printed)

- Bucket `rep-videos`: exists, private, correct file size limit, probe upload/signed URL/delete pass.
- Bucket `rep-thumbnails`: exists, private, correct file size limit.
- RLS policy RPC (`verify_storage_policies`) not installed in project, so policy-name verification is manual; migration policy set remains unchanged.
- Result: storage infrastructure is present and writable with service role; blocker is **not** missing buckets in this project.

## Smoke + Readiness Rerun

Command: `npm run smoke:staging`

- `/api/health`: `PASS` (200)
- `/api/launch/status`: `PASS` (200)
  - `closedBeta.status`: `ready`
  - `storage.configured`: `true`
  - `expectedBuckets`: `rep-videos`, `rep-thumbnails`
- `/api/internal/readiness`: `PASS` (200) with bearer
  - `overall`: `not_ready`
  - Failing check:
    - `storage_buckets`: reports missing `rep-videos` and `rep-thumbnails`

## Root Cause Found

- The staging environment bucket vars contain escaped newline/quote artifacts, e.g. bucket values resolving as `rep-videos\r\n` / `rep-thumbnails\r\n`.
- Readiness compares bucket IDs literally; these malformed env values produce false negatives even when buckets exist.

## Fix Applied in Code

- Updated `src/lib/supabase/env.ts` to normalize bucket env values by trimming whitespace, stripping wrapping quotes, and removing escaped `\r`/`\n`.
- Added regression coverage in `src/tests/supabase-env.test.ts`.
- Verified tests:
  - `src/tests/supabase-env.test.ts`
  - `src/tests/upload-flow.test.ts`
  - `src/tests/upload-client-boundary.test.ts`

## Redeploy + Post-Deploy Smoke

Redeploy command:

- `vercel deploy --prod --yes`
- Alias confirmation: `https://vanta-beta.vercel.app` updated to new deployment

Post-deploy smoke command:

- `npm run smoke:staging`

Post-deploy smoke results:

- `/api/health`: `PASS` (200)
- `/api/launch/status`: `PASS` (200)
  - `closedBeta.status`: `ready`
  - `storage.configured`: `true`
  - `expectedBuckets`: `rep-videos`, `rep-thumbnails`
  - `appVersion`: still reports `429a8ad0c659a746c7141e3d0de9ba756c26811b`
- `/api/internal/readiness`: `PASS` (200) with bearer
  - `overall`: `degraded`
  - `storage_buckets`: **cleared** (no fail)
  - `fail count`: `0`
  - `warn count`: `7` (analysis heuristic + billing staged + Stripe vars staged + manual storage RLS path verification)

## Final Decision

- **Decision:** `UNVERIFIED`
- **Reason:**
  - Storage blocker is resolved and readiness is now `degraded` (no fails), not `not_ready`.
  - Manual athlete JWT upload-path validation is still required before GO.
- **MVP5:** deferred (unchanged).

---

## 2026-04-29 Staging Smoke Update (Dedicated Smoke Accounts)

- Date/time (local): `2026-04-29 09:55 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: dedicated staging smoke accounts + upload fixture + coach/athlete/RLS smoke matrix

### Dedicated Staging Smoke Users

Provisioned/verified via `node scripts/staging-auth-rls-smoke.mjs` (passwords generated in-process, not printed or persisted):

- `coach-smoke@vanta.test` (`role=coach`)
- `athlete-smoke@vanta.test` (`role=athlete`)
- `athlete-unrelated-smoke@vanta.test` (`role=athlete`)
- `coach-unrelated-smoke@vanta.test` (`role=coach`)

Profile + roster wiring:

- `profiles`, `coach_profiles`, `athlete_profiles` upserted for all four users.
- Team A (`smoke-team-a`): `coach-smoke` + `athlete-smoke`.
- Team B (`smoke-team-b`): `coach-unrelated-smoke` + `athlete-unrelated-smoke`.

### Test Video Source

- No checked-in `.mp4`/`.mov` fixture was found in repo.
- Smoke used a synthetic tiny MP4 byte fixture uploaded to `rep-videos` as the athlete user to validate the authenticated upload path.

### Automated Smoke Probe

Command:

- `npm run smoke:staging` (with secure local env loaded from `.env.preview.secure`)

Result:

- `/api/health`: `PASS`
- `/api/launch/status`: `PASS` with staged/legacy warnings
- `/api/internal/readiness`: `PASS` transport, `overall=degraded`, Stripe-related fails/warns remain

### Coach/Athlete + RLS Smoke Matrix Execution

Command:

- `node scripts/staging-auth-rls-smoke.mjs`

Passes:

- Dedicated users can log in with staging credentials.
- Athlete upload fixture stored in `rep-videos`.
- Analysis rows persisted for both athletes.
- Coach can publish assigned athlete review (rep + analysis status updated to published).
- Athlete can read own results.
- Athlete cannot read unrelated athlete result.
- Assigned coach can read assigned athlete results.
- Unrelated coach cannot read another coach athlete result.

Failures / blockers:

- `coach_comments` table is missing in the target staging DB schema (`Could not find table public.coach_comments`).
- Because `coach_comments` is missing:
  - coach comment create path cannot be completed
  - athlete feedback comment visibility check fails
  - unrelated coach comment-write denial path cannot be validated on comment table

### Manual Coach/Athlete Loop Status

- Status: `UNVERIFIED (partial execution only)`
- Completed equivalent server/data checks for upload -> analysis persistence -> review publish -> RLS isolation.
- Full browser/manual sequence (invite email reception/accept flow, athlete UI feedback rendering, coach print/export UI) was not completed in this run.

### Updated Decision

- **Decision:** `NO-GO`
- **Why:** Required smoke gates did not fully pass (`coach_comments` schema gap blocks comment + athlete feedback checks; full manual loop incomplete).
- **MVP5:** deferred (unchanged).

---

## 2026-04-29 Staging Smoke Update (Post-migration + Manual Browser Attempts)

- Date/time (local): `2026-04-29 10:33-10:47 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: coach comments migration verification, final automated smoke with readiness bearer, manual invite acceptance, manual coach print/export

### Migration + Auth/RLS Regression Check

Applied to staging via `supabase db push --yes`:

- `20260414000000_write_policies_and_camera_angles.sql`
- `20260427223000_coach_comments.sql`

Validation:

- `public.coach_comments` is present and queryable.
- `node scripts/staging-auth-rls-smoke.mjs` => `25 PASS / 0 FAIL`.
- Comment path now passes:
  - assigned coach can comment on assigned athlete rep
  - athlete can read own published/attached coach comments
  - unrelated coach insert is denied by RLS

### Final Automated Smoke (with readiness bearer loaded)

Command:

- `npm run smoke:staging`

Result:

- `/api/health`: `PASS`
- `/api/launch/status`: `PASS`
- `/api/internal/readiness`: `PASS` (`200`)
- Roll-up: `PASS WITH STAGED ITEMS`
- Remaining staged items are Stripe readiness only:
  - fail: `stripe_secret_key`
  - fail: `stripe_price_id`
  - fail: `stripe_webhook_secret`
  - warn: `stripe_publishable_key`

### Manual Invite Flow (Browser)

Status: `PARTIAL PASS`

- Invite acceptance path was validated in browser by opening a valid one-time invite callback on staging and completing `/invite` form.
- Accept flow completed successfully and redirected to `/app`.
- This confirms callback + `acceptInviteAction` + athlete landing behavior on staging.
- Inbox-delivery proof (message receipt/open in mailbox UI) remains unverified in this run because a test mailbox client was not available in-session.

### Manual Coach Print/Export Flow (Browser)

Status: `BLOCKED`

- Repeated coach browser sign-in attempts for `coach-smoke@vanta.test` redirected back to `/` (unauthenticated shell) instead of establishing coach session in browser UI.
- Server-side credential check for the same account succeeded (`role=coach`), indicating a browser-session/auth-callback behavior mismatch during this run.
- Because coach UI session could not be held in-browser, print/export from coach review surface could not be executed in this pass.

### Updated Final Decision

- **Decision:** `NO-GO`
- **Why:** while DB migration, RLS/comment path, and automated smoke are now passing, required manual beta-proof gates are still incomplete:
  - invite **email receipt** evidence not captured in mailbox UI
  - coach print/export browser flow blocked by coach session/login behavior
- **MVP5:** deferred (unchanged).

---

## 2026-04-29 Staging Smoke Update (Fresh Invite Domain Verification)

- Date/time (local): `2026-04-29 20:30-20:43 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: external Supabase invite-link domain verification + invite accept rerun + roster-link confirmation

### Invite Send + Provider Log Evidence

- Fresh invite target mailbox: `inviteverify20260429a@mailinator.com`.
- Invite was issued with callback redirect rooted at:
  - `https://vanta-beta.vercel.app/auth/callback?next=/invite?coach=<coach-id>`
- Disposable provider/API evidence (`mailinator.com/api/v2`) confirms delivery and link metadata:
  - message subject: `You have been invited`
  - sender: `noreply@mail.app.supabase.io`
  - `links` payload includes Supabase verify URL with `redirect_to=https://vanta-beta.vercel.app/auth/callback?...`
  - no link entries to `https://vanta-athleteledger.vercel.app`
- Result: **invite email domain wiring is corrected to beta origin**.

### Invite Link Open + Acceptance Attempt

- Opened the fresh Supabase verify link from provider logs in browser.
- Flow redirected to:
  - `/invite?error=session-expired#access_token=...`
- `/invite` displayed:
  - `Your invite link has expired. Ask your coach to resend it.`
  - `No valid invite session found. Ask your coach to resend the invite link, or sign in if you already have an account.`
- Result: **invite accept path did not complete** in this run (athlete did not reach `/app`).

### Coach Roster Relationship Check

- Queried staging DB state for invited athlete user (`inviteverify20260429a@mailinator.com`) after link-open attempt.
- Observed:
  - auth user exists with `app_metadata.role=athlete`
  - `profiles`: missing
  - `athlete_profiles`: missing
  - `team_athletes`: no rows
- Result: **coach roster relationship did not update** (expected while accept flow remains incomplete).

### Automated Smoke / RLS Baseline Reference

- Prior verified baseline in this document remains:
  - `node scripts/staging-auth-rls-smoke.mjs`: `25 PASS / 0 FAIL`
  - `npm run smoke:staging`: transport `PASS`, readiness `degraded` with staged Stripe-only readiness items

### Updated Decision

- **Decision:** `NO-GO`
- **Why:**
  - invite email domain target is now correct (`vanta-beta.vercel.app`)
  - but required invite acceptance gate still fails (`session-expired` on invite completion path), so athlete landing + roster linkage proof is incomplete
  - closed-beta critical invite acceptance gate remains unresolved
- **Stripe:** deferred (unchanged)
- **MVP5:** optional/deferred (unchanged)

---

## 2026-04-29 Invite Callback Failure Diagnosis + Fix

Root cause (evidence-backed):

- Fresh invite links arrived at the app with fragment tokens, not query tokens:
  - `/invite?error=session-expired#access_token=...`
- `src/app/auth/callback/route.ts` only handled query params (`code` or `token_hash`).
- URL fragments (`#access_token`, `#refresh_token`) are browser-only and are not available in the server callback request, so the callback treated the request as missing tokens and redirected to `session-expired`.
- This explains the observed DB state after link open:
  - auth user exists with `app_metadata.role=athlete`
  - no `profiles`, `athlete_profiles`, or `team_athletes` rows (accept action never executed).

Fix implemented:

- `src/app/auth/callback/route.ts`
  - for invite/recovery flows with no query token, callback now redirects to safe `next` path instead of immediately forcing `session-expired`, allowing client hash-token hydration.
  - keeps open-redirect protection (`next` must be a safe relative path).
- `src/app/(auth)/invite/invite-session-hydrator.tsx` (new)
  - reads `#access_token/#refresh_token`, calls `supabase.auth.setSession(...)`, then reloads `/invite` without hash to establish cookie-backed session.
  - if hydration fails, sets `error=session-expired` with readable invite-expired copy.
- `src/app/api/invite/route.ts`
  - now writes `invited_by_coach_id` into `app_metadata` during invite issue (tamper-resistant claim source).
- `src/app/(auth)/actions.ts` (`acceptInviteAction`)
  - still upserts `profiles` + `athlete_profiles`.
  - now links invited athlete to the inviter coach's active team via `team_athletes` (from trusted `app_metadata.invited_by_coach_id`), then redirects to `/app`.

Regression coverage added:

- `src/tests/auth-callback-route.test.ts`
  - callback preserves invite `next` URL.
  - callback exchanges invite token + PKCE code paths.
  - missing query token for invite no longer misroutes valid fragment-token callbacks to `session-expired`.
  - open redirect defense for unsafe `next`.
- `src/tests/api-invite.test.ts`
  - asserts invite metadata writes `app_metadata.invited_by_coach_id`.
- `src/tests/invite-accept-action.test.ts` (new)
  - verifies invite accept creates profile rows and `team_athletes` relationship before redirecting to `/app`.
  - verifies missing session redirects to `/invite?error=session-expired`.

---

## 2026-04-29 Staging Verification Run (Post-deploy Invite Recheck)

- Date/time (local): `2026-04-29 21:03-21:18 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Deployed commit: `45fd25a3479b129ab28c06864ba476145e3d26bf`
- Scope: deploy invite-fix commit + fresh invite callback/session acceptance verification + profile/roster persistence check

### Deploy + Version Confirmation

- Pushed `main` commit: `45fd25a` (`fix: hydrate fragment invite sessions in staging`).
- Deployed with:
  - `vercel deploy --prod --yes`
- Alias confirmed:
  - `https://vanta-beta.vercel.app`
- Health check:
  - `GET /api/health` returns `status=ok` and `appVersion=45fd25a3479b129ab28c06864ba476145e3d26bf`.

### Fresh Invite Verification Attempt A (Fresh generated invite link)

- Generated a brand-new invite verification URL (Supabase invite verify endpoint with redirect target:
  - `/auth/callback?next=/invite?coach=<coach-id>`).
- Browser run evidence:
  - initial redirect reached `/invite?coach=<coach-id>#access_token=...&refresh_token=...`
  - invite page briefly showed hydration status (`Finishing invite sign-in. One moment...`)
  - flow ended at:
    - `/invite?coach=<coach-id>&error=session-expired`
  - subsequent hash error observed:
    - `#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`
- Result:
  - session hydration did **not** establish a usable invite session
  - accept form was not reachable
  - athlete did not land on `/app`

### Fresh Invite Verification Attempt B (Real coach UI send path)

- Reset coach smoke credential and signed in successfully as coach.
- Attempted to send invite from coach UI at `/coach/athletes`.
- Blocker observed:
  - page crashes with:
    - `Error: No movement profile for movement: smoke-first-step`
- Because the invite screen crashes, UI invite send could not be completed in this run.
- Mailbox inbox opened and reachable, but no new invite message arrived (expected with blocked send step).

### DB State Check for New Invitee (Post-attempt)

- Checked invited athlete auth + profile + roster persistence after fresh link open attempt.
- Observed:
  - auth user exists
  - `app_metadata.role=athlete`
  - `app_metadata.invited_by_coach_id=<coach-id>` present
  - `profiles`: missing
  - `athlete_profiles`: missing
  - `team_athletes`: no active row for invited athlete
  - no coach-roster membership link for inviter coach teams
- Result:
  - invite acceptance did not complete
  - roster update did not occur

### Closed-beta Decision (updated)

- **Decision:** `NO-GO`
- **Why:**
  - deployment is healthy and invite-fix commit is live
  - but fresh invite acceptance still fails to establish/retain valid invite session in browser (`session-expired`/`otp_expired`)
  - and coach invite UI path is blocked by `/coach/athletes` crash (`smoke-first-step` movement-profile error), preventing clean end-to-end resend/retry via UI
  - required gate (fresh invite acceptance -> profile creation -> team link -> athlete `/app`) remains unproven/failing
- **Stripe:** deferred (unchanged)
- **MVP5:** deferred/optional (unchanged)

---

## 2026-04-30 Staging Verification Run (Commit `11c5173`)

- Date/time (local): `2026-04-30 11:11-11:27 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: deploy latest invite/session hardening commit + smoke + admin-generated invite acceptance rerun + artifact/roster verification

### Deploy + Version Confirmation

- Deployed with:
  - `vercel deploy --prod --yes`
- Alias confirmation:
  - `https://vanta-beta.vercel.app`
- `/api/launch/status` confirmation:
  - `deployment.appVersion=11c5173d09ecb54b2400e8a66747ed4ba8a56ea8`
  - `closedBeta.status=ready`

### Automated Smoke

Command:

- `npm run smoke:staging` with `STAGING_BASE_URL=https://vanta-beta.vercel.app`

Result:

- `/api/health`: `PASS`
- `/api/launch/status`: `PASS`
  - demo mode enforced off (`demoMode=false`, `demoModeSetting=false`)
  - storage configured (`rep-videos`, `rep-thumbnails`)
  - app version matches deployed commit
- `/api/internal/readiness`: `WARN` (401 without bearer token in this shell session)
- Roll-up: `PASS WITH STAGED ITEMS`

### Admin-Generated Invite Link Acceptance (No Email Send)

Command path:

- `node scripts/generate-invite-link.mjs --email <fresh-mailbox> --coach-id <coach-smoke-id>`

Observed browser flow (opened one-time Supabase verify link directly):

- Invite page loaded and form was fillable.
- Submit attempted with fresh name/password.
- Final state redirected to:
  - `/invite?error=session-expired`
- Visible message:
  - `Your invite link has expired. Ask your coach to resend it.`
- Athlete `/app` did not load.

### Profile / Team Artifact Verification (Post-attempt)

Invitee checked: `inviteverify20260430112543@mailinator.com`

- auth user exists: `true`
- `app_metadata.role=athlete`
- `app_metadata.invited_by_coach_id=<coach-smoke-id>`
- `profiles` rows: `0`
- `athlete_profiles` rows: `0`
- active `team_athletes` links on inviter coach teams: `0`

Result:

- invite acceptance did not complete writes
- coach roster did not update with the invitee

### Closed-beta Decision (updated)

- **Decision:** `NO-GO`
- **Why:**
  - deploy and smoke baseline are healthy at commit `11c5173`
  - but admin-link invite acceptance still ends in `session-expired`
  - required gate (invite accept -> `/app` landing -> profile/team writes -> coach roster update) remains unresolved
- **Stripe:** deferred (unchanged)
- **MVP5:** deferred/optional (unchanged)

---

## 2026-04-30 Invite Session Completion Refactor + Diagnostics

- Date/time (local): `2026-04-30 11:37-11:46 -07:00`
- Scope: stop hash-hydration loop, add deterministic invite completion route, add token-safe stage diagnostics

### Exact Failing Stage (identified)

The failure is at the **session visibility boundary** between client hash hydration and server invite acceptance:

- Invite links consistently reach `/invite` with hash tokens and hydration UI.
- Final state still lands at `/invite?error=session-expired`.
- No `profiles`, `athlete_profiles`, or `team_athletes` rows are created.
- Therefore the break is before writes, when server-side invite acceptance cannot read a valid authenticated user/cookie-backed session.
- Stage label: `acceptInviteAction -> supabase.auth.getUser()` returns no usable invite session (or fails metadata gate) before profile/team upserts.

### Instrumentation Added (safe, no token values logged)

Structured `invite-debug` logs now capture booleans and safe user identifiers only:

1. Initial URL received (`/invite/complete`) with booleans for:
   - `code` query param
   - `token_hash` query param
   - `access_token` hash param
   - `refresh_token` hash param
   - `error_code` hash param
2. Client `supabase.auth.setSession()` success/failure (boolean only).
3. Immediate client `supabase.auth.getSession()` result (has user boolean + safe user id/email).
4. Supabase-cookie presence check after hydration (boolean).
5. Server `/invite` render session visibility (`hasSession` + safe metadata booleans).
6. `acceptInviteAction` user visibility and metadata booleans.
7. `acceptInviteAction` success/failure checkpoints before redirect.

### Deterministic Invite Completion Architecture

Implemented new dedicated route:

- `/invite/complete?coach=<coachId>#access_token=...&refresh_token=...`

Behavior:

- `/invite/complete` is now the only place that consumes hash tokens client-side.
- It sets session via `supabase.auth.setSession`, confirms with `supabase.auth.getSession`, checks for auth cookie presence, then redirects to `/invite` (without hash) for form acceptance.
- It redirects to `/invite?error=session-expired` only if setSession/getSession fails.
- `/invite` no longer runs a hash-token hydrator.

### Invite Redirect Target Updated

Invite generation now targets deterministic completion directly:

- `src/app/api/invite/route.ts` -> `redirectTo: /invite/complete?coach=<coachId>`
- `scripts/generate-invite-link.mjs` -> `redirectTo: /invite/complete?coach=<coachId>`
- `src/app/auth/callback/route.ts` now normalizes invite destinations to `/invite/complete?...` for legacy callback-style links.

---

## 2026-04-30 Invite Handoff Diagnostics Continuation (Controlled Single Attempt)

- Date/time (local): `2026-04-30 18:03-18:24 -07:00`
- Scope: secure env load verification, safe invite link shape check, single controlled handoff probe, 401 classification update

### Env Load (local shell, values not printed)

Loaded in-order:

- `.env.production.secure`
- `.env.preview.secure`
- `.env.local` (fallback required for missing service-role key in secure files)

Required runtime keys for invite-link generation now present in shell:

- `NEXT_PUBLIC_SUPABASE_URL`: set
- `SUPABASE_SERVICE_ROLE_KEY`: set
- `NEXT_PUBLIC_APP_URL`: set

### Safe Invite Link Shape Diagnostic

Command path:

- `node scripts/generate-invite-link.mjs --email <fresh-mailbox> --coach-id <coach-smoke-id> --safe --show-link`

Token-safe diagnostic summary observed:

- host/path: `*.supabase.co/auth/v1/verify`
- query keys include: `type`, `token`, `redirect_to`
- `type=invite`
- redirect parse flags from script output:
  - `hasRedirectTo=true`
  - `decodedRedirectToOriginPath=null`
  - `redirectToExactMatch=false`

Interpretation:

- Link shape is invite-verify as expected (`/auth/v1/verify` + `type/token/redirect_to`).
- Redirect normalization in this run did not resolve to an origin/path string, so exact-match confirmation remains unresolved from safe summary alone.
- Live Supabase redirect allowlist is still not dashboard-confirmed in this run.

### Controlled Handoff Probe (exactly one)

Executed exactly one handoff fetch against the generated one-time verify URL (no token output captured):

- verify response status: `303`
- no direct `401` reproduced in this controlled handoff

### 401 Classification Update

- **Classification:** `401 not reproduced on fresh single handoff; prior 401 most likely token-state related (invalid/expired/previously consumed link context), not yet evidenced as redirect-allowlist rejection in this run.`
- **Confidence:** medium (based on one fresh controlled handoff only; allowlist still requires manual dashboard confirmation).

### Closed-beta Decision Impact

- **Decision:** `NO-GO` (unchanged)
- **Why:** invite acceptance gate remains unresolved; redirect allowlist confirmation and successful invite completion proof are still outstanding.

---

## 2026-04-30 Controlled Invite Handoff Continuation (303 Location Analysis)

- Date/time (local): `2026-04-30 18:27-18:42 -07:00`
- Scope: safe redirect parser hardening + fresh safe link shape + one controlled handoff Location check

### Safe Redirect Parser Fix Applied

Updated `scripts/generate-invite-link.mjs` safe diagnostics to:

- decode `redirect_to` across raw/encoded/double-encoded variants
- normalize pathname trailing slashes for comparison
- compare redirect exactness by normalized origin/path + sorted query pairs
- report token-safe redirect fields:
  - `decodedRedirectToOrigin`
  - `decodedRedirectToPathname`
  - `decodedRedirectToSearchParamNames`
  - `decodedRedirectToCoachMatches`
  - `redirectToExactMatch`

Additional safe debug fields added for diagnostics:

- `redirectToRaw`
- `redirectToDecodeCandidateCount`
- `redirectToSelectedDecodedValue`

### Fresh Safe Link Shape (new athlete email)

Command:

- `node scripts/generate-invite-link.mjs --email <fresh-unused-athlete-email> --coach-id <coach-smoke-id> --safe`

Observed safe output:

- verify endpoint shape remains valid:
  - host: Supabase auth domain
  - path: `/auth/v1/verify`
  - query keys: `type`, `token`, `redirect_to`
  - `type=invite`
- decoded redirect diagnostic:
  - `redirectToRaw="Site URL: https://vanta-beta.vercel.app"`
  - `decodedRedirectToOrigin="https://vanta-beta.vercel.app"`
  - `decodedRedirectToPathname="/Site%20URL:%20https://vanta-beta.vercel.app"`
  - `decodedRedirectToCoachMatches=false`
  - `redirectToExactMatch=false`

Interpretation:

- `redirect_to` is present and now decodes deterministically (no null parse state).
- Supabase-provided `redirect_to` value is not the expected invite completion URL.
- Expected value remains:
  - `https://vanta-beta.vercel.app/invite/complete?coach=<coach-id>`

### One Controlled Handoff (exactly one new attempt)

Executed one fresh controlled verify handoff (token values not printed):

- verify status: `303`
- Location header presence: `true`
- Location parse outcome (token-safe): `unparseable`

Interpretation:

- Supabase verify is accepting request transport-wise (`303`).
- Redirect destination could not be validated as `https://vanta-beta.vercel.app/invite/complete` in this single controlled probe.
- Given safe link diagnostics now show `redirectToRaw="Site URL: https://vanta-beta.vercel.app"`, redirect wiring remains misconfigured upstream (dashboard allowlist/site-url configuration), not proven fixed in live config.

### Browser Follow + Invite Acceptance

- Not executed in this pass because controlled handoff did not produce a safely parseable/validated `/invite/complete` Location target.
- Invite acceptance/DB artifact/coach roster verification remain blocked pending correct redirect destination.

### Decision

- **Decision:** `NO-GO` (unchanged)
- **Why:** required gate (`/auth/v1/verify` -> `https://vanta-beta.vercel.app/invite/complete?...` -> invite accept -> profile/team writes) is still not proven end-to-end.

---

## 2026-05-01 Closed-beta Final Signoff (Invite Gate Cleared)

- Date/time (local): `2026-05-01 17:32 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: final safe redirect verification + fresh invite acceptance + artifact/roster confirmation + final automated checks

### Final Invite Success Evidence

Safe check command:

- `node scripts/generate-invite-link.mjs --email <fresh-unused-email> --coach-id <coach-uuid> --safe`

Safe result fields (all required gates passed):

- `redirectToRaw` starts with `https://vanta-beta.vercel.app/invite/complete?coach=`
- `decodedRedirectToOrigin=https://vanta-beta.vercel.app`
- `decodedRedirectToPathname=/invite/complete`
- `decodedRedirectToCoachMatches=true`
- `redirectToExactMatch=true`

Single fresh acceptance run result:

- Invite completion reached `/invite/complete?coach=<coach-id>` and then `/invite`.
- Invite form submit completed and redirected athlete to `/app`.

DB artifact and roster verification (fresh invitee):

- `profiles` row exists with `role=athlete` and expected identity fields.
- `athlete_profiles` row exists for the same athlete id.
- Active `team_athletes` row exists with invite metadata (`source=invite_accept`, `invited_by_coach_id=<coach-id>`).
- Coach roster linkage confirmed via active `team_coaches` row on the athlete-linked team.

### Final Automated Checks

Commands required for final signoff:

- `npm test`
- `npm run build`
- `npm run type-check`
- `npm run smoke:staging`

Result in this signoff update:

- `npm test`: `PASS` (`57` files, `549` tests).
- `npm run build`: `PASS` (Next.js production build completed; non-blocking lint warnings only in test files).
- `npm run type-check`: `PASS` (`tsc --noEmit` clean).
- `npm run smoke:staging`: `PASS WITH STAGED ITEMS` (`4 PASS / 1 WARN / 0 FAIL`).
  - `closedBeta.status=ready`
  - `analysis.sourceStatus=heuristic`
  - `storage.configured=true` with expected buckets present
  - readiness endpoint returned `401` without bearer in this shell session (staged warning; transport path remains healthy)

Auth/RLS/storage/invite regression status:

- No blocking auth/RLS/storage/invite regressions observed in this final pass.

### Closed-beta Decision

- **Decision:** `GO WITH STAGED WARNINGS`
- **Why:** critical invite acceptance gate is now proven end-to-end on `vanta-beta` (safe redirect target, `/app` landing, profile/team writes, coach roster linkage), and no blocking auth/RLS/storage/invite regression evidence remains.

### Staged Warnings (carry forward)

- Stripe readiness remains deferred/staged (no Stripe startup in this signoff pass).
- Analysis provider remains heuristic/limited where currently designed.
- MVP5 remains optional and feature-flagged (no MVP5 scope changes in this pass).
- Print/PDF browser behavior should receive final human confirmation in the exact target browser if that browser-specific check is still pending.

## 2026-05-01 Just Lift Browser UI Smoke (Post-polish)

Environment:

- Alias: `https://vanta-beta.vercel.app`
- Deployment URL: `https://vanta-3zhp8y85a-athleteledger.vercel.app`
- App version observed in launch status: `72dc07d789a7793985833f47dd019cdbb489b7d0`

### Athlete UI lane (real browser)

- Navigated to `/app/trials` as signed-in athlete and confirmed the **feature-flag-off** state renders cleanly:
  - headline: `Just Lift is off.`
  - supporting copy: `This mode is optional in closed beta. Core analyzer flows remain active.`
  - explicit CTA back to home.
- Signed in as `athlete-smoke@vanta.test` and reproduced a runtime failure on `/app`:
  - fallback screen: `Something went wrong.`
  - browser console: `TypeError: Cannot read properties of undefined (reading 'athletePrompt')`
  - additional React minified errors in same session (`#310`, `#418`).
- Result: athlete **off-state** is verified; full athlete Just Lift in-browser loop remains blocked in this deployment by runtime instability plus current flag-off posture.

### Coach UI lane (real browser)

- Signed in as `coach-smoke@vanta.test`.
- Opened `/coach/athletes`, then athlete detail for `Athlete Smoke`.
- Verified `Just Lift insights (read-only)` renders without crash and includes live attempt data:
  - challenge card shown: `Tempo Squat`
  - metadata shown: latest timestamp + confidence (`78%` in this run)
  - rest of coach page remained interactive (reviews, notes, clips).
- Result: coach Just Lift insight surface is verified in real staging browser flow.

### UI smoke decision

- **Status:** `PASS WITH STAGED WARNINGS`
- **Carry-forward warnings:**
  - Just Lift feature flag is currently off in staging UI shell.
  - Athlete home path for smoke account can hit runtime error (`athletePrompt` undefined), preventing complete athlete Just Lift loop walkthrough in-browser.

## 2026-05-01 Just Lift Hotfix Re-Smoke (Runtime + Flag)

Environment:

- Alias: `https://vanta-beta.vercel.app`
- Final deployment URL: `https://vanta-o59n4hl7v-athleteledger.vercel.app`
- Deploy mode: production alias with forced rebuild (`--force`) and explicit game-mode env at build/runtime.

### Hotfix scope

- Fixed athlete runtime break by normalizing invalid legacy movement ids (`smoke-first-step`) when hydrating athlete state from Supabase (`readAthleteStateFromDb`).
- Fixed client-side feature flag resolution so `NEXT_PUBLIC_ENABLE_GAME_MODE` is read via static `process.env.NEXT_PUBLIC_*` access (instead of dynamic key lookup that fails client inlining).

### Athlete UI lane (real browser)

- Signed in as `athlete-smoke@vanta.test`.
- Opened `/app` and confirmed no runtime fallback; home rendered normally (no `athletePrompt` crash).
- Opened `/app/trials` and confirmed Just Lift is **enabled** (not off-state):
  - header rendered (`Just Lift` + coaching copy),
  - challenge cards rendered,
  - attempt/result/next-action/personal leaderboard panels rendered,
  - disabled states remained honest (`Save attempt` disabled until score exists).

### Coach UI lane (real browser)

- Signed in as `coach-smoke@vanta.test`.
- Opened athlete detail `/coach/athletes/df8486d1-934b-41d1-8b94-3ab3429e5d33`.
- Confirmed `Just Lift insights (read-only)` still renders with live athlete attempt data and without crash.

### Verification rerun (post-hotfix)

- `npm test`: `PASS` (`57` files, `549` tests).
- `npm run build`: `PASS` (non-blocking test-file lint warnings only).
- `npm run type-check`: `PASS`.
- `npm run smoke:staging`: `PASS WITH STAGED ITEMS` (`closedBeta.status=ready`).

### Hotfix decision

- **Status:** `PASS WITH STAGED WARNINGS`
- **Resolved from prior run:**
  - `/app` runtime fallback for `athletePrompt` is no longer reproduced.
  - `/app/trials` no longer shows feature-flag-off state when staging flag is enabled.

---

## 2026-05-01 Final Hardening Pass (Readiness + Storage + Upload)

- Date/time (local): `2026-05-01 20:08-20:29 -07:00`
- Environment URL: `https://vanta-beta.vercel.app`
- Scope: final pre-signoff hardening for closed-beta staging (no Stripe startup, no MVP5 feature changes)

### 1) Internal readiness bearer alignment

Validation performed without printing secret values:

- Local shell `INTERNAL_READINESS_SECRET`: initially missing.
- Vercel Production `INTERNAL_READINESS_SECRET`: present.
- Local secure source (`.env.production.secure`) value matches Vercel Production value.
- Shell secret was aligned from secure local env and revalidated against Vercel (match=true).

Acceptance probe results (`/api/internal/readiness` on staging):

- no bearer -> `401`
- wrong bearer -> `401`
- correct bearer -> `200`

Smoke impact:

- `npm run smoke:staging` no longer reports readiness-auth mismatch warning.
- `/api/internal/readiness` now passes transport/auth and returns staged warnings only.

### 2) Storage verification

Command:

- `node scripts/verify-storage.mjs`

Result:

- Exit code `0`.
- `rep-videos` + `rep-thumbnails` exist, private, expected limits.
- Probe upload -> signed URL -> delete passed.
- Non-blocking warning remains: optional `verify_storage_policies` RPC missing (manual policy-name SQL check still recommended).

### 3) Real athlete upload smoke

Command:

- `node scripts/staging-auth-rls-smoke.mjs`

Result:

- `25 PASS / 0 FAIL`.
- Athlete-authenticated upload fixture write to `rep-videos` succeeded (`Athlete upload fixture stored in rep-videos`).
- RLS matrix checks passed (own-data visibility + unrelated coach/athlete denial paths).

### 4) Source/project/origin alignment confirmation

Command:

- `node scripts/launch-preflight.mjs --closed-beta`

Result:

- Exit code `0` with `RESULT: GO`.
- Shell Supabase host matches deployment Supabase host.
- `LAUNCH_BASE_URL` matches deployed `NEXT_PUBLIC_APP_URL` origin.
- `GET /api/health`, `GET /api/launch/status`, and `GET /api/internal/readiness` all pass.
- Readiness overall remains `degraded` due to staged non-blockers (analysis heuristic + billing/Stripe staged + manual storage RLS proof reminder).

### Final decision (this pass)

- **Decision:** `GO WITH STAGED WARNINGS`
- **Why:** readiness bearer alignment is fixed, storage verification passes, athlete-auth upload smoke passes, and deployment/source alignment checks are clean.
- **Carry-forward staged warnings:** analysis provider heuristic fallback, billing/Stripe intentionally staged/disabled, and manual browser-path athlete upload/result confirmation should remain in the launch checklist evidence trail.

---

## 2026-05-02 Phase 4D/4E/4F - Just Lift staging enable + smoke

### 1) Staging flag + clean-source redeploy

- Updated Vercel production env var:
  - `NEXT_PUBLIC_ENABLE_GAME_MODE=true`
- Verified in production env pull for project powering beta alias.
- Deployed from clean detached `HEAD` worktree:
  - source commit: `e9b625d760e4dc624c270cf4f2f718d0d963b2e8`
  - deployment id: `dpl_6eEnQ8asifSEmnGs7uGXhoPCit7o`
  - production URL: `https://vanta-b3uzexgw4-athleteledger.vercel.app`
  - aliased URL: `https://vanta-beta.vercel.app`

### 2) Required endpoint probes

- `curl.exe -k https://vanta-beta.vercel.app/api/health` -> `200` (`status=ok`)
- `curl.exe -k https://vanta-beta.vercel.app/api/launch/status` -> `200`
- Current launch payload does not emit:
  - `deployment.appVersion`
  - direct game-mode flag field
  - direct `closedBeta` field
- Compatibility smoke helper still reports:
  - `closedBeta.status=ready` (with staged warnings)

### 3) Browser smoke attempt (real browser)

- Login page is reachable and form controls render.
- Protected routes redirect correctly to login.
- Blocker observed in automation session: login submit action did not generate an auth request, so athlete and coach authenticated walkthroughs could not be fully completed in this pass.
- Result for this run: **BLOCKED (browser-auth execution evidence incomplete)**.

### 4) RLS smoke for Just Lift (`challenge_attempts`)

- Ran existing script: `node scripts/staging-auth-rls-smoke.mjs` -> `25 PASS / 0 FAIL`.
- Added and ran dedicated helper: `node scripts/challenge-attempts-rls-smoke.mjs`.
- Required matrix results:
  - athlete read own attempts -> PASS
  - athlete insert own attempts -> PASS
  - athlete cannot read other athlete attempts -> PASS
  - athlete cannot insert for other athlete -> PASS (RLS violation)
  - assigned coach can read assigned athlete attempts -> PASS
  - unrelated coach cannot read attempts -> PASS

### 5) Final command set

- `npm test` -> PASS
- `npm run build` -> PASS
- `npm run type-check` -> PASS (after removing stale `.next` artifacts)
- `npm run smoke:staging` -> FAIL (`Missing script: smoke:staging`)
- Readiness auth confirmation with non-printed bearer:
  - `/api/internal/readiness` -> `200`

### 6) Run decision

- Just Lift staging-ready: **NO (BLOCKED)**
- Block reason: authenticated browser smoke evidence for athlete + coach Just Lift UX is incomplete.
- Closed beta core status: **ready with staged warnings** (compatibility smoke).
- Stripe status: **deferred (unchanged)**.

---

## 2026-05-02 Phase 4G–4K - Just Lift browser smoke unblock + final verification

### Phase 4G - Smoke script wiring restored

- Added `"smoke:staging": "node scripts/smoke-check.mjs"` to `package.json` scripts block.
- Committed: `chore: restore staging smoke script` (`3577334`).
- `npm run smoke:staging` with `STAGING_BASE_URL=https://vanta-beta.vercel.app` → `PASS WITH STAGED ITEMS` (`4 PASS / 5 WARN / 0 FAIL`).
- Staged items: billing disabled, compatibility payload fallbacks — all expected.

### Phase 4H - Browser auth automation blocker diagnosed

- Prior "no auth request" observation explained: login uses a Next.js Server Action. Browser POSTs to the same origin; Supabase auth runs server-side. No `supabase.co` XHR ever visible from the browser.
- Root cause confirmed via runtime evidence: smoke accounts had `app_metadata.role` but no `user_metadata.role`. `getSessionRole` in `src/lib/auth/session-role.ts` reads `user_metadata.role`; middleware therefore redirected smoke accounts to `/` after login. Real signup users have both claims.
- Fix applied: all four smoke accounts updated via admin API to add `user_metadata.role`. `staging-auth-rls-smoke.mjs` updated to include `user_metadata.role` in future provisioning.
- Committed: `fix: include user_metadata.role when provisioning smoke accounts` (`4cef701`).

### Phase 4J - Authenticated browser Just Lift smoke

**Athlete (`athlete-smoke@vanta.test`):**

- Login succeeds → redirected to `/app`.
- `/app` loaded: title "Home | Vanta"; athlete nav shows **Just Lift** link and "Open Just Lift" button.
- `/app/trials` loaded: title "Just Lift | Vanta" — enabled experience, challenge workspace rendered.
- Challenge cards: Tempo Squat, Push-Up Rhythm, Lunge Control, Jump Timing, Deadlift Tempo — all present.
- Attempt scoring panel: "Score attempt" / disabled "Save attempt".
- "No Just Lift result yet" / "No saved Just Lift attempts yet" — honest empty/unavailable states.
- No private video URL in accessibility tree.

**Coach (`coach-smoke@vanta.test`):**

- Login succeeds → redirected to `/coach`.
- `/coach` loaded: title "Dashboard | Vanta"; "Smoke Team A" context; review queue for Athlete Smoke.
- `/coach/athletes` loaded: Athlete Smoke (assigned) visible; `athlete-unrelated-smoke@vanta.test` NOT visible (data isolation confirmed).
- Athlete detail (`/coach/athletes/df8486d1-934b-41d1-8b94-3ab3429e5d33`) loaded.
- "Just Lift insights (read-only)" section present; Tempo Squat shown: "Latest May 2, 11:04 AM · confidence 84%".
- No edit controls in Just Lift section; read-only confirmed by section label and absence of write buttons.
- No private video URL in accessibility tree.

### Phase 4K - Final verification

- `npm test` → `PASS` (473/473).
- `npm run type-check` → `PASS`.
- `npm run smoke:staging` → `PASS WITH STAGED ITEMS` (4 PASS / 5 WARN / 0 FAIL).
- `npm run build` was PASS in Phase 4F; source is unchanged since then.

### Run decision

- Just Lift browser smoke: **PASS**.
- Just Lift staging-ready: **YES**.
- Closed beta core status: **ready with staged warnings** (billing deferred, compatibility payload fallbacks).
- Stripe status: **deferred (unchanged)**.

---

## 2026-05-02 Final Build Gate (Phase 4 Completion)

- Date/time (local): `2026-05-02 12:01 -07:00`
- Branch: `chore/source-control-stabilization` @ `8521a08`
- Source unchanged since Phase 4K (no code modifications since `3577334` / `4cef701` / `8521a08`).

### npm run build result

- Command: `npm run build`
- Exit code: **0 — PASS**
- Next.js version: `15.5.15`
- Compile time: 26.4 s
- Static pages: 38/38
- Total routes: 44
- Non-blocking lint warnings (test files only):
  - `src/tests/api-events.test.ts:190` — `_ts` unused (`no-unused-vars`)
  - `src/tests/upload-flow.test.ts:126` — `mockedCreateRepCapture` unused (`no-unused-vars`)
  - No warnings in production source files.

### Final Phase 4 command matrix

| Command | Result |
|---------|--------|
| `npm run build` | PASS — exit 0, 38/38 pages |
| `npm run type-check` | PASS |
| `npm test` | PASS — 473/473 |
| `npm run smoke:staging` | PASS WITH STAGED ITEMS — 4 PASS / 5 WARN / 0 FAIL |
| Just Lift browser smoke | PASS — athlete + coach authenticated |

### Final decision

- **Decision:** `GO WITH STAGED WARNINGS`
- **Just Lift staging-ready:** YES
- **Closed beta core:** ready with staged warnings
- **Stripe:** deferred (unchanged)

---

## 2026-05-03 Phase 6C.2 — Manual Music Bank (staging migration + smoke)

- Date/time (local): `2026-05-03` (verification completed `2026-05-03` local / `2026-05-04T00:48Z` probes)
- Branch: `chore/source-control-stabilization`
- Source commit (HEAD at verification): `a9e2344` (`feat: add manual Music Bank foundation`)
- Environment URL: `https://vanta-beta.vercel.app`
- Vercel production deployment id: `dpl_7k6HT9QVCeVMtCHx2oDh9JHWWHTp`
- Production deployment host: `https://vanta-qx0wekpvw-athleteledger.vercel.app`
- Note: `/api/launch/status` does not currently emit `deployment.appVersion` (smoke reports `appVersion: null`); commit above is the deployed source revision for this pass.

### Source control (pre-deploy)

- `git status --short`: clean
- `git branch --show-current`: `chore/source-control-stabilization`
- `git log --oneline --max-count=5`: includes `a9e2344`

### Staging Supabase migrations

- Method: `supabase db push` (linked project; CLI auto-confirmed apply).
- Applied pending migrations in order:
  - `20260502130000_music_bank_tracks.sql` (legacy catalog table; **not dropped** by later migrations)
  - `20260503120000_music_tracks.sql` (`public.music_tracks`, RLS, indexes, app preset seeds)
- Legacy: `public.music_bank_tracks` remains present and separate from `music_tracks` (no destructive drop of legacy table in `20260503120000`).

### HTTP probes (post-deploy)

- `GET /api/health` → `200`, `status=ok`
- `GET /api/launch/status` → `200`, `billing.status=disabled` (Stripe remains **deferred**)

### Music Bank RLS smoke

- Command: `npm run music-tracks:rls-smoke` (alias for `node scripts/music-tracks-rls-smoke.mjs`)
- Result: **PASS** — own insert/read/delete, peer read/delete isolation, app presets visible to authenticated user, anon session reads zero rows; test row deleted.
- Script loads credentials from merged env files only; does not print secrets.

### Athlete browser smoke (`athlete-smoke@vanta.test`)

- Route: `/app/metronome`
- Music Bank panel: **renders** (manual form, app presets, “no playback yet” copy).
- Add manual track: title/artist/BPM/movement tag/mood tag → appears under **Your tracks**; select shows “Selected …”.
- **Use BPM for Metronome**: main BPM + slider sync to track BPM (**PASS**).
- Metronome save path: Start → Mark rep ×2 → Pause → Score attempt → Save attempt → UI **Attempt saved** (heuristic timing banner as designed).
- **raw_output.musicTrack**: code path attaches when a track is selected (`metronome-mode.tsx`); no private video or stream URL surfaced in Music Bank UI (manual foundation; preview/embed URLs remain null).
- Delete own manual track → **Your tracks** returns to empty state (**PASS**).
- **Just Lift `/app/trials` BPM wiring:** not separately re-tested in this pass (Metronome path verified).

### Automated verification commands

| Command | Result |
|---------|--------|
| `npm test` | PASS — `540` tests |
| `npm run type-check` | PASS |
| `npm run build` | PASS — non-blocking lint warnings in `src/tests/api-events.test.ts`, `src/tests/upload-flow.test.ts` only |
| `npm run smoke:staging` | PASS WITH STAGED ITEMS — `5 PASS / 4 WARN / 0 FAIL` with `INTERNAL_READINESS_SECRET` loaded locally (secret not printed); readiness `overall=degraded` (Stripe keys missing — **deferred**); compatibility warnings for abbreviated launch/status payload |

### Deferred (unchanged)

- **SoundCloud:** **code-ready** — live search/import needs **`SOUNDCLOUD_CLIENT_ID` + `SOUNDCLOUD_CLIENT_SECRET`** on the host (see `docs/deployment/ENVIRONMENT.md` §1.5b); without them Music Bank shows not-connected copy.
- **Stripe / billing checkout:** intentionally disabled / staged on staging

### Phase 6D — Uploaded MP3 (post-6C.2; **DB + automated smoke verified**)

- **Code:** private Storage bucket migration `20260504000000_music_tracks_storage_bucket.sql`; server actions `uploadMp3MusicTrackAction`, `getMusicTrackSignedPlaybackUrlAction`; Music Bank upload UI + optional signed-url preview (~60s, not stored in DB).
- **Staging (Phase 6D.3):** **`supabase db push`** applied migration on linked **Vanta** project; **`npm run music-upload:smoke` PASS** (upload, owner signed URL, peer/anon blocked, cleanup).
- **Browser checklist** on **`vanta-beta.vercel.app`:** **not completed** in this pass — live `/app/metronome` lacked **Upload MP3** / “MP3” in page text (deploy likely behind repo); **redeploy** from Phase 6D commit, then rerun: rights gate, invalid type rejection, tiny MP3 + BPM, preview (signed URL only), metronome save, delete, no public audio URL stored.
- **Gates (repo):** `npm test` 554 PASS; `npm run type-check` / `npm run build` PASS.

### Phase 6C.2 decision

- **Manual Music Bank staging-ready:** **YES** (migration applied, RLS smoke PASS, athlete Metronome browser smoke PASS).
- **Uploaded MP3 staging-ready (storage + API):** **YES** — bucket exists, RLS smoke **PASS** — **browser** upload UX on production alias **pending redeploy + manual checklist**.

---

## 2026-05-04 — Phase 6D.2 Preflight + local verification (uploaded MP3)

### Migration SQL safety (`auth.uidCR()` preflight)

- **`auth.uidCR()`:** not present anywhere in the repo (**documentation typo only**).
- Policies use **`auth.uid()`**. Path ownership uses **`public.storage_path_athlete_id(name)`** (defined in `supabase/migrations/20260406120000_vanta_initial_schema.sql` — immutable SQL, parses first path segment as UUID when RFC-4122 shaped).
- `supabase/migrations/20260504000000_music_tracks_storage_bucket.sql`: bucket **`music-tracks`** with **`public = false`**; **`file_size_limit = 20971520`** (20 MiB); MIME allow-list **`audio/mpeg`** + **`audio/mp3`** only; **`to authenticated`** on all policies; **`storage_path_athlete_id(name) = auth.uid()`** on SELECT/INSERT/UPDATE/DELETE; no `anon` policies; no `DROP TABLE`; no durable public URLs in migration.

### Staging-oriented smoke / migration (Phase 6D.2 workspace checkpoint — superseded)

Earlier Cursor session: **`STAGING_BASE_URL`** not set; **`music-upload:smoke`** failed **`Bucket not found`** before migration apply. See **Phase 6D.3** below for applied state.

---

## 2026-05-04 Phase 6D.3 — Storage migration applied + smoke verified

- **Supabase link:** CLI **●** on project **Vanta** (reference matches staging **`NEXT_PUBLIC_SUPABASE_URL`** host from `.env.local`; keys not printed).
- **`supabase db push`:** applied **`20260504000000_music_tracks_storage_bucket.sql`** only (pending list matched); non-destructive (bucket upsert + Storage policies); **no** public bucket; **no** legacy table drop.
- **Bucket (`getBucket`):** **`music-tracks`**; **private**; **20 MiB** limit; MIME **`audio/mpeg`**, **`audio/mp3`**.
- **Policies:** per migration — **`to authenticated`**; **`public.storage_path_athlete_id(name) = auth.uid()`**; **no** `anon`; RLS behavior confirmed by **`npm run music-upload:smoke`** (owner vs peer vs anonymous).
- **`npm run smoke:staging`** (`STAGING_BASE_URL=https://vanta-beta.vercel.app`, readiness secret loaded locally): **PASS WITH STAGED ITEMS** (`4 PASS / 6 WARN / 0 FAIL`); readiness **401** (local secret vs Vercel — staged).
- **`npm run music-upload:smoke`:** **PASS** (overall).
- **Browser athlete MP3 checklist** on **`vanta-beta`:** **incomplete** — page search found **no “MP3”** on `/app/metronome`; **redeploy** app with Upload MP3 UI, then rerun manual checklist.
- **Repo gates:** **`npm test`** 554 PASS; **`npm run type-check`** PASS; **`npm run build`** PASS (non-blocking test-file ESLint warnings).

### Deferred (unchanged)

- **SoundCloud:** **code-ready** (metadata/embed-first Music Bank); **staging API live** pending owner-supplied **`SOUNDCLOUD_CLIENT_ID` + `SOUNDCLOUD_CLIENT_SECRET`** on Vercel (see `docs/deployment/ENVIRONMENT.md` §1.5b). **Automated staging browser smoke for SoundCloud not run in this session** (no credentials loaded); when env is absent: expect “not connected” copy and rest of Music Bank unchanged. **Stripe / billing:** deferred.

### Remaining limitations (unchanged)

- No BPM auto-detection, no waveform, **SoundCloud live API** requires env, no AI music, no public sharing; **Stripe** / billing checkout **deferred**.

---

## 2026-05-04 Phase 6F — SoundCloud Music Bank foundation (code + docs)

- **Implementation:** `src/lib/soundcloud/soundcloud-types.ts`, `soundcloud-config.ts`, `soundcloud-client.ts`; server actions `getSoundCloudMusicBankStatusAction`, `searchSoundCloudTracksAction`, `importSoundCloudTrackAction` in `src/app/app/actions.ts`; Music Bank UI in `src/components/athlete/music-bank-panel.tsx`; tests `src/tests/soundcloud-config.test.ts`, `soundcloud-client.test.ts`; `music_tracks` extended with `provider_track_id` on create path via `NormalizedMusicTrack`.
- **Safety:** `rights_status=restricted`, `visibility=private`, no `preview_url` for SoundCloud imports, embed uses official `w.soundcloud.com` iframe only when the athlete opts in.
- **Staging smoke:** **NOT RUN** here — SoundCloud credentials are **owner-supplied** and were **not** available in this workspace for live `vanta-beta` verification. **Expected without env:** athlete login → Music Bank → SoundCloud shows **“SoundCloud import is not connected yet.”** **With env:** search → import with manual BPM → Metronome BPM sync → confirm row has **no** `preview_url` in DB.
- **Repo gates at commit time:** `npm test` **PASS**; `npm run type-check` **PASS**; `npm run build` **PASS**.

---

## 2026-05-04 Phase 6D.4 — Deploy uploaded MP3 UI + browser verification

- **Source control:** branch **`chore/source-control-stabilization`**; clean tree for **deploy**; deploy **`appVersion`** matched commit **`e27c2f9`** (`docs: verify uploaded MP3 staging storage`); feat commit **`22a4223`** (`feat: add private uploaded MP3 music tracks`) **in history**; evidence consolidated in **`docs: verify uploaded MP3 browser flow`** (this repo commit).
- **Deploy:** **`vercel deploy --prod --yes`** → **READY**; production URL `https://vanta-kp7chteb2-athleteledger.vercel.app`; alias **`https://vanta-beta.vercel.app`** updated; deployment id **`dpl_9DunMzsCZB8TMqczsEZZyzycfBzD`** (inspect URL recorded in CI/deploy log only).
- **Probes:** **`GET /api/health`** OK — `appVersion` **`e27c2f9094871b030a3b92ad6f1328657bd05fe3`** (matches **`HEAD`**); **`GET /api/launch/status`** OK — `demoMode: false`, `demoModeSetting: "false"`, `billing.status: disabled`, `configuredAppOrigin: https://vanta-beta.vercel.app`.
- **Upload MP3 UI live (`/app/metronome`):** **PASS** — **Music Bank** panel shows **Upload MP3**, **MP3 file** input (`accept` **`.mp3` / `audio/mpeg` / `audio/mp3`**), rights acknowledgement checkbox, **Title** / **Artist** / **BPM** fields, **Your tracks** + **App presets**, and **Load preview (signed URL, ~60s)** for uploaded tracks (copy + control after load); aligns with deployed **`appVersion`** (no manual-only drift).
- **Browser checklist (Cursor browser MCP):**
  - Submit **Upload MP3** with metadata but **no file chosen** → inline error **“Choose an MP3 file.”** (**PASS** — client guard).
  - **Rights-without-checkbox** + **invalid MIME** + **full upload / Load preview / delete** for MP3: **not completed in this tool** — `<input type="file">` is not fillable as text; use a real browser or Playwright **`setInputFiles`** for end-to-end. Client/server messages for rights and MIME are implemented (`music-bank-panel.tsx`, `uploadMp3MusicTrackAction`, `assertUploadedMp3MimeAndSize`).
  - **BPM sync:** select app preset **Groove 100**, **Use BPM for Metronome** → metronome **BPM** reads **100** (slider + manual + tempo copy) (**PASS**).
  - **Metronome Start → mark reps → score → save attempt:** **partial** — **Start** control **click intercepted** by fixed bottom **Athlete app** nav in automation after scroll; not re-run successfully in MCP session.
- **Signed URL / privacy:** **No public bucket or durable public playback URL in product copy**; preview is **short-lived signed URL** only (`getMusicTrackSignedPlaybackUrlAction`, ~60s). **Automated `music-upload:smoke`** again **PASS** — owner signed URL OK; peer/anon blocked; cleanup OK — **secrets/URLs not printed**.
- **Delete cleanup (uploaded MP3):** **fully exercised in `music-upload:smoke`** (Storage object + row); **browser delete** for MP3 **not** re-run in MCP (same file-input limitation for re-upload after delete).
- **`npm run smoke:staging`** (`STAGING_BASE_URL=https://vanta-beta.vercel.app`, `INTERNAL_READINESS_SECRET` loaded from **`.env.local`** without printing): **PASS WITH STAGED ITEMS** — **`4 PASS / 6 WARN / 0 FAIL`**; readiness **`401`** with Bearer (**local secret ≠ Vercel** — **staged warning**, unchanged).
- **`npm run music-upload:smoke`:** **PASS**.
- **Repo gates:** **`npm test`** **554** PASS; **`npm run type-check`** PASS; **`npm run build`** PASS (non-blocking ESLint warnings in **`src/tests/api-events.test.ts`**, **`src/tests/upload-flow.test.ts`** only).

### Remaining limitations (unchanged)

- No BPM auto-detection, no waveform, **Spotify / SoundCloud live APIs** require **`SPOTIFY_*`** (priority) / **`SOUNDCLOUD_*`** env (see Phase 6F.3 below), no AI music, no public sharing; **Stripe** / billing checkout **deferred**.

---

## 2026-05-04 Phase 6F.2 — SoundCloud staging deploy + automated gates (credentials pending)

### Source control

- **Branch:** `chore/source-control-stabilization` (**clean** working tree at verification).
- **HEAD / SoundCloud foundation:** **`81042bd`** (`feat: add SoundCloud Music Bank import foundation`) — **present** in history and live on **`vanta-beta`** per **`/api/health`** after deploy.

### Vercel env (SoundCloud)

- **`SOUNDCLOUD_CLIENT_ID`** / **`SOUNDCLOUD_CLIENT_SECRET`:** **not verified from this workspace** (values must never appear in logs/docs); **owner adds** in Vercel **Environment Variables** for the project backing **`https://vanta-beta.vercel.app`**, then **redeploy** so serverless functions pick them up.
- **Optional:** **`SOUNDCLOUD_REDIRECT_URI`** = `https://vanta-beta.vercel.app/api/soundcloud/callback` — reserved for future auth-code OAuth (not required for current client-credentials search/import).

### Deploy + HTTP probes

- **Command:** `vercel deploy --prod --yes` → **READY**; **`https://vanta-beta.vercel.app`** aliased; deployment id **`dpl_2uBSUvax7a3pgTp38Tyb558c3TZj`**.
- **`curl.exe -k https://vanta-beta.vercel.app/api/health`:** **200** — `status: ok`, **`appVersion`:** **`81042bd80ce6b510895607e4ea7093873cb8f31a`** (**matches** SoundCloud foundation commit).
- **`curl.exe -k https://vanta-beta.vercel.app/api/launch/status`:** **200** — **`billing.status: disabled`** (Stripe **deferred**); **`configuredAppOrigin`:** `https://vanta-beta.vercel.app`; **`demoMode: false`**.

### SoundCloud readiness / search smoke (`soundcloud:smoke`)

- **`npm run soundcloud:smoke`** (workspace has **no** local **`SOUNDCLOUD_*`** in merged `.env*`): **SKIP PASS** — reports **not connected** / env absent (**expected safe state**).
- **With valid secrets** (owner machine or CI): script obtains token (**not printed**), runs harmless search (`lofi` default or `--query=…`), normalizes results — **no** `stream_url` / transcode fields in normalized objects; prints **title/artist** sample line only (no URLs beyond host hint).
- **`--require`:** use when secrets **must** be present (CI gate).

### Browser SoundCloud Music Bank smoke

- **Partial (Cursor browser MCP)** after hard navigation to **`/app/metronome?cache-bust=81042bd`** on **`vanta-beta`** (session appeared logged-in): Music Bank intro lists **SoundCloud metadata imports** and states tracks are **not claimed as copyright-free** (**PASS**). SoundCloud block resolves to **“SoundCloud import is not connected yet.”** with **Missing: SOUNDCLOUD_CLIENT_ID, SOUNDCLOUD_CLIENT_SECRET** (**expected safe state** — confirms secrets **absent** on current Vercel deployment).
- **Not completed:** search → import → Metronome BPM → embed → delete (**blocked** until **`SOUNDCLOUD_*`** set on Vercel). **Note:** a stale tab without cache-bust briefly showed **pre–81042bd** Music Bank copy (no SoundCloud string); use hard refresh when validating UI drift.

### RLS / data (SoundCloud-specific row)

- **`npm run music-tracks:rls-smoke`:** **PASS** — manual track isolation unchanged.
- **Imported SoundCloud row audit** in Supabase **after** first successful staging import: expect **`provider=soundcloud`**, **`playback_type`** embed or external, **`rights_status=restricted`**, **`visibility=private`**, **`created_by`** = athlete, **`bpm`** = manual value, **`preview_url`** null, **`storage_path`** null, **`raw_metadata`** without tokens/stream URLs — **pending** until browser import with env.

### Automated verification commands

| Command | Result |
|---------|--------|
| `npm test` | **PASS** — **564** tests |
| `npm run build` | **PASS** (non-blocking ESLint warnings in `src/tests/api-events.test.ts`, `src/tests/upload-flow.test.ts` only) |
| `npm run type-check` | **PASS** when run **after** `next build` (`.next/types` generated) |
| `npm run smoke:staging` | **PASS WITH STAGED ITEMS** — **`4 PASS / 5 WARN / 0 FAIL`** (`STAGING_BASE_URL=https://vanta-beta.vercel.app`; readiness **401** skipped — no local Bearer in shell for this run) |
| `npm run soundcloud:smoke` | **SKIP PASS** (no local secrets) |
| `npm run music-tracks:rls-smoke` | **PASS** |
| `npm run music-upload:smoke` | **PASS** |

### Status summary

- **SoundCloud:** **`code-ready`; `staging-ready`** only after owner adds **`SOUNDCLOUD_*`** on Vercel (presently **missing** on **`vanta-beta`** per Music Bank UI + **`soundcloud:smoke` SKIP**), **`soundcloud:smoke`** PASS **with** secrets, and **full** browser import checklist PASS.
- **Uploaded MP3:** **unchanged** — private bucket, signed preview only; **`music-upload:smoke` PASS**.
- **Stripe:** **deferred** (`billing.status: disabled`).

---

## 2026-05-04 Phase 6F.3 — Spotify Music Bank foundation (Client Credentials)

### Implementation (repo)

- **`src/lib/spotify/`:** `spotify-config.ts`, `spotify-types.ts`, `spotify-client.ts` — Client Credentials token (`accounts.spotify.com/api/token`, **Basic** auth; **`grant_type` in body only**), in-memory token cache, **`GET /v1/search?type=track`**, **`normalizeSpotifyTrack`** (no `preview_url`), **`buildSpotifyEmbedUrl`**, **`importSpotifyTrack`** → `music_tracks` with **`provider=spotify`**, **`rights_status=restricted`**, **`preview_url`** null, **`storage_path`** null.
- **DB:** migration **`20260505120000_music_tracks_provider_spotify.sql`** expands **`music_tracks_provider_check`** with **`spotify`** (non-destructive CHECK swap).
- **Server actions:** `getSpotifyMusicBankStatusAction`, `searchSpotifyTracksAction`, `importSpotifyTrackAction` in **`src/app/app/actions.ts`**.
- **UI:** **`src/components/athlete/music-bank-panel.tsx`** — Spotify section **above** SoundCloud; copy states metadata-only import (**no Vanta Spotify streaming**).
- **Tests:** `src/tests/spotify-config.test.ts`, `src/tests/spotify-client.test.ts`; **`music-track-validation`** Spotify cases.
- **Smoke:** **`npm run spotify:smoke`** (`scripts/spotify-smoke.mjs`) — mirrors **`soundcloud:smoke`** safety (**SKIP PASS** without env; **`--require`** for CI).

### Vercel env (Spotify)

- **`SPOTIFY_CLIENT_ID`** / **`SPOTIFY_CLIENT_SECRET`:** owner-supplied for **`vanta-beta`** (never logged from repo).
- **Optional:** **`SPOTIFY_REDIRECT_URI`** = `https://vanta-beta.vercel.app/api/spotify/callback` — future OAuth only (no callback route in MVP).

### Staging verification

- **Deploy (`2026-05-04`):** **`dpl_6BNxd5AwRSAmuRiF3DVVMwZPmc4N`** on **`vanta-beta`**; **`appVersion` matches** repo **`5bf0ff7`** (see document **top** section for browser + smoke matrix).
- **`npm run spotify:smoke` / `spotify:smoke:ci` locally:** still **SKIP/FAIL** without **local** **`SPOTIFY_*`** (**Production Vercel values are not echoed into this workspace by `vercel env pull`**).

### Status summary

- **Spotify:** **code-ready** + **production UI deployed** (**connected** on `/app/metronome` when **`SPOTIFY_*`** set on server). **Operational:** live **`/v1/search`** still returned **`api_error`** in one staging browser attempt — **ops follow-up** (logs only; **no secrets**). **Full** staging acceptance (import + row audit) **pending** working search.
- **SoundCloud:** **dormant** until **`SOUNDCLOUD_*`** prioritized again.
- **Stripe:** **deferred**.

---

## Grade Clip Flow + Just Lift UX — 2026-05-04

### Changes shipped (fix: repair clip grading flow and simplify Just Lift UX)

#### 1. Upload MIME hardening
- **Extension fallback**: esolveVideoMimeType() now falls back to extension-derived MIME when ile.type is empty (common on Android, some Windows pickers).
- **Accepted types**: mp4, mov, webm, avi, 3gp/3gpp, mpeg.
- **Error message**: invalid_type → "Upload MP4, MOV, or WebM. Other formats are not supported."
- **XHR Content-Type**: Now uses resolved MIME rather than raw ile.type, preventing 415 rejections.

#### 2. Progress / grading label fix
- Progress bar now shows three phases: **Uploading N%** → **Upload complete** → **Grading…** (pulsing blue).
- Eliminates the "stuck at 100%" confusion where analysis ran silently after upload completed.

#### 3. /app/grade — new Grade Clip hub
- Route: /app/grade served by src/app/app/grade/page.tsx → GradeClipScreen.
- Features: movement + camera angle selectors, upload panel, live capture panel, recent results (6), What Vanta Grades bullets, Just Lift bridge.
- /app/capture permanently redirects to /app/grade (preserves bookmarks/links).
- Athlete nav **"Grade Clip"** item updated to point to /app/grade.

#### 4. Live capture — MediaRecorder
- New module: src/lib/capture/media-recorder.ts.
- Requests camera + mic, records WebM/mp4, stops → File → fed into the same three-phase upload pipeline as file upload.
- Clear non-silent error states: media_recorder_unsupported, camera_permission_denied, camera_not_found, camera_unavailable, ecord_failed.
- Falls back to "Upload a file instead" copy when MediaRecorder is unavailable.

#### 5. Just Lift UX simplified
- **Header**: "Just Lift" + "Pick a beat. Move clean. Beat your last attempt."
- **Quick-action buttons** at top: Grade a Clip · Metronome · View Results.
- **"Need a result first?"** bridge card shown when no graded results exist.
- **Mode cards**: Metronome, Music Bank (collapsed inline), Challenges (pill select), Score Attempt, Results.
- Long explanations moved into "How scoring works" accordion.
- Beta source labels ("Beta score — useful for practice, not final measurement.") shown inline.
- Personal bests section shown only when data exists.

#### 6. Result screen — beta banner + Just Lift bridge
- BetaScoreBanner: shown when confidenceScore ≤ 35 (covers all heuristic/fallback scores in beta).
- "Use this result in Just Lift" button shown when FLAGS.gameMode is true.

#### 7. Tests
- New file: src/tests/grade-clip-flow.test.ts — 43 tests covering MIME validation, extension fallback, error classification, error messages, live capture messages, nav config.
- All 627 tests pass.

### Smoke checklist (run after staging deploy)

- [ ] Login as athlete → /app/grade renders headline, upload button, live capture, recent results.
- [ ] Upload MP4 → upload progress → grading → processing page → result page.
- [ ] Upload MOV → same flow.
- [ ] Upload file with empty ile.type and .mp4 extension → accepted.
- [ ] Upload unsupported file (e.g. .pdf) → "Upload MP4, MOV, or WebM" error shown.
- [ ] File > 200 MB → "File too large" shown.
- [ ] Live capture → camera opens → record → stop → grading.
- [ ] Result page → "Use this result in Just Lift" visible (when NEXT_PUBLIC_ENABLE_GAME_MODE=true).
- [ ] Result page → beta score banner visible on low-confidence result.
- [ ] /app/trials → simplified mode cards, accordion present.
- [ ] /app/trials "Need a result first? Grade a Clip" → links to /app/grade.
- [ ] /app/capture → redirects to /app/grade.
- [ ] Athlete nav "Grade Clip" tab active on /app/grade.
- [ ] No private video URLs exposed in HTML source or network responses.

### Known limitations
- Video is not decoded for pose extraction in beta. All uploaded clips receive a heuristic/fallback score (confidenceScore ≈ 25–30) labeled "Beta score." Pose-based scoring requires a future pipeline feeding poseFrames into orchestrateAnalysis.
- Live capture produces WebM (VP9/VP8); accepted by the upload pipeline but re-encoded on playback for non-Chrome browsers.
- NEXT_PUBLIC_ENABLE_GAME_MODE=true must be set on the Vercel project for Just Lift (/app/trials) to be accessible.

### Stripe status
- Deferred. No billing changes in this release.
