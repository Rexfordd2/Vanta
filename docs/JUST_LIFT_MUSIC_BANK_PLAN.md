# Just Lift Music Bank Plan

Phase 6A — Architecture Plan | Phase 6B — Adjustable Metronome: **COMPLETE (save-path fix applied)**

## Phase Status

| Phase | Scope | Status |
|---|---|---|
| 6A | Architecture planning doc (this file) | COMPLETE |
| 6B | Adjustable Metronome Mode + save-path fix | COMPLETE — `metronome-free` template registered; BPM 20–240 aligned; end-to-end save verified |
| 6C | Music Bank manual foundation (`music_tracks` schema, RLS, UI) | COMPLETE — `supabase/migrations/20260503120000_music_tracks.sql`; **staging-verified Phase 6C.2** (`docs/STAGING_SMOKE_RESULTS.md`); legacy `music_bank_tracks` retained (no drop) |
| 6D | Uploaded MP3 private storage | **STAGING DB + smoke + deploy UI verified (Phase 6D.3–6D.4)** — bucket + `music-upload:smoke` **PASS**; **`vercel deploy --prod`** refreshed **`vanta-beta`**; live **`/app/metronome`** shows **Upload MP3** (file input, rights checkbox, metadata, signed preview copy); browser MCP: **“Choose an MP3 file.”** guard + **BPM sync** via preset **PASS**; file attach / rights gate / preview / delete **manual or Playwright** (file input not text-fillable in MCP). **no** BPM detection / waveform / public sharing |
| 6E | External audio APIs (Spotify, SoundCloud, AI vendor, Stripe) | **Stripe deferred**. **Spotify** Client Credentials metadata import is the **active catalog priority** (Phase **6F.3** — see Spotify sections below). **SoundCloud** code remains **dormant** until staging credentials are supplied (**deferred** vs Spotify). |
| 6F | Spotify + SoundCloud metadata/embed Music Bank | **Spotify (priority):** `src/lib/spotify/*`, **`npm run spotify:smoke`**, migration `20260505120000_music_tracks_provider_spotify.sql` adds `provider=spotify`. Client Credentials only (`accounts.spotify.com/api/token`); **`SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET`** on Vercel; optional **`SPOTIFY_REDIRECT_URI`** for future OAuth (`https://vanta-beta.vercel.app/api/spotify/callback` — route not in MVP). **No** Web Playback SDK, **no** in-app Spotify streaming, **no** `preview_url` / Spotify audio URLs stored; **`open.spotify.com/embed`** iframe URL optional when athlete selects embed mode; **manual BPM** 20–240; **`rights_status=restricted`**; **not copyright-free**; **do not** train AI on Spotify content. Safe UI when env missing: **“Spotify import is not connected yet.”** **SoundCloud (deferred):** prior Phase **6F** foundation unchanged (`81042bd` lineage); needs **`SOUNDCLOUD_*`** for live API — **`npm run soundcloud:smoke`**. Song Sync aligned to **real Spotify playback audio** remains **out of MVP** (metadata / manual BPM only). |
| 6G | BPM detection | DEFERRED — scope TBD at Phase 6F completion |

---

## 1. Current Just Lift State

Just Lift is the optional game mode inside Vanta (`FLAGS.gameMode`, default `false`).

### What exists today
- Six internal BPM challenge templates defined in `src/lib/game/challenge-templates.ts`:
  - Tempo Squat (60 BPM), Push-Up Rhythm (50 BPM), Lunge Control (50 BPM), Jump Timing (70 BPM), Deadlift Tempo (40 BPM), **Metronome Free Lift (60 BPM default, athlete-adjustable 20–240)**.
  - `metronome-free` is the template backing the Adjustable Metronome Mode save path.
- Rhythm scoring engine in `src/lib/game/rhythm-scoring.ts`:
  - `computeRhythmScore` computes `justLiftScore`, `rhythmScore`, `tempoAccuracy`, and `timingMissMs` from rep timestamps or durations versus a target BPM.
  - Sources: `pose`, `velocity`, `heuristic`, `demo`, `unavailable`.
  - Score hidden when timing data is unavailable (never false-precision).
- Personal leaderboard and replay breakdown (private, athlete-scoped only).
- Challenge attempts persisted to Supabase via existing server actions; RLS enforces athlete self-access only.
- Coach can read attempts only for their assigned athletes via `is_assigned_athlete()`.
- Adjustable metronome click track is the only in-app audio for rhythm today (no song streaming).

### Historical note (pre–Phase 6B)
- Earlier snapshots had no adjustable metronome UI; Phase 6B+ delivered `/app/metronome`.

### What exists (as of Phase 6B complete)
- Adjustable Metronome Mode at `/app/metronome` with Web Audio click, visual pulse, BPM slider (20–240), rep marking, scoring, and save.
- `metronome-free` challenge template registered; save path end-to-end functional.

### What does not exist yet
- Song Sync Mode (beat grid locked to **live** catalog audio playback inside Vanta). MVP uses **manual BPM + metadata imports** only (Spotify/SoundCloud **external/embed** links — **no** Vanta-hosted Spotify audio sync).
- **Spotify** metadata import (**active priority**, Phase **6F.3**): search → save to `music_tracks` (`provider=spotify`), **embed or external** playback hints, **manual BPM**, no Spotify preview/stream URLs in DB (`src/lib/spotify/*`, Music Bank panel — Spotify section **above** SoundCloud).
- **SoundCloud** metadata import remains **implemented but deferred**: Foundation shipped (`src/lib/soundcloud/*`); staging **`SOUNDCLOUD_*`** optional vs Spotify keys.
- ~~**Uploaded MP3** storage flow~~ **Done (Phase 6D):** private `music-tracks` bucket, owner-scoped paths `{athlete_id}/{track_id}/{file}.mp3`, RLS owner-only for Storage; DB uses existing `music_tracks` with `provider=uploaded_mp3`, `playback_type=upload`, `rights_status=user_provided`, `visibility=private`.
- AI-generated or vendor copyright-free catalog automation.

### What exists (Music Bank manual MVP)
- Supabase table `public.music_tracks` with provider/playback/visibility/rights enums enforced via `CHECK` constraints; row-level security (no `anon` policies): private rows creator-only, `team` visibility uses existing `team_athletes` / `team_coaches` membership patterns, `app`/`is_app_preset` readable by authenticated users; app presets inserted only via migration/service role (users cannot mutate preset rows).
- App code: `src/lib/music/music-track-types.ts`, `music-track-validation.ts`, `uploaded-track-validation.ts`, repositories `music-tracks.ts` + `music-track-uploads.ts`, `src/lib/supabase/storage.ts` (music bucket helpers), **Spotify** helpers `src/lib/spotify/*`, **SoundCloud** helpers `src/lib/soundcloud/*` (dormant until configured), server actions in `src/app/app/actions.ts` (`uploadMp3MusicTrackAction`, `getMusicTrackSignedPlaybackUrlAction`, **`getSpotifyMusicBankStatusAction`**, **`searchSpotifyTracksAction`**, **`importSpotifyTrackAction`**, **`getSoundCloudMusicBankStatusAction`**, **`searchSoundCloudTracksAction`**, **`importSoundCloudTrackAction`**), **Music Bank** panel on `/app/metronome` and **Just Lift** (`/app/trials`) for manual tracks, **Spotify imports** (UI first), **SoundCloud imports**, **uploaded MP3**, and app presets; BPM can drive Metronome and challenge `targetBpm` when set (`musicTrack` + `targetBpmEffective` in `raw_output` where applicable).

---

## 2. New Mode Structure

Three modes are planned in sequence. Only Metronome Mode is built in Phase 6B.

### Metronome Mode
An adjustable BPM metronome integrated into Just Lift. Athletes set BPM, subdivisions, and movement sync targets. The metronome plays audio clicks and visual pulses. After a set, the athlete scores the attempt against the active BPM.

### Song Sync Mode (Phase 6F and beyond)
Music-driven BPM. The athlete selects a track from the Music Bank, locks the BPM, and the system provides beat guidance synchronized to that track's beat grid. Scoring evaluates movement timing against the beat grid of the selected song.

### Challenge Mode (existing)
Fixed BPM challenges from pre-set templates. Scoring and leaderboard behavior unchanged from MVP5.

---

## 3. Adjustable Metronome MVP (Phase 6B)

Delivered as a separate route at `/app/metronome`, gated by `FLAGS.gameMode`.

### User controls
- **BPM slider**: range 20–240 (aligns with attempt normalization clamp).
- **Manual BPM input**: numeric text input synchronized with the slider; same BPM variable.
- **Start / Pause / Reset**: stable lifecycle; no duplicate timer nodes; safe on unmount and challenge switch.
- **Subdivision selector**: `1/1` (one click per rep), `1/2` (half-rep subdivisions), `1/4` (quarter-rep subdivisions).
- **Beats-per-rep selector**: how many beats constitute one full rep cycle (default 1).
- **Movement phase target**: `full_rep`, `eccentric`, `concentric`, `isometric`.
- **Score attempt**: triggers `computeRhythmScore` with current effective BPM + captured rep timing.
- **Save attempt**: persists via `submitChallengeAttemptAction` with effective BPM in payload; disabled in demo mode.

### UI feedback
- **Visual pulse**: on-beat indicator visible to the athlete during a set.
- **Beat counter**: displays current beat number relative to beats-per-rep.
- **Target rep duration**: computed from BPM and beats-per-rep, shown in ms and approximate tempo description.
- **Audio click**: pure tone per beat/subdivision via Web Audio API (no credentials, no external API dependency).

### Scoring
- `buildBeatGrid(settings)` converts `MetronomeSettings` to a deterministic `BeatGrid`.
- The scored `targetBpm` that appears in `computeRhythmScore` and in the saved attempt record is always the effective BPM from the metronome, not a template default.
- Confidence and source semantics (`velocity`, `heuristic`, `demo`, `unavailable`) are unchanged; metronome does not change how movement timing data is sourced.

---

## 4. Music Bank Data Model (Phase 6C)

The Music Bank will be a future Supabase table with one row per available track.

### Track source types

| source | Description |
|---|---|
| `manual` | BPM entered manually by athlete; no audio file. |
| `spotify` | Track metadata from Spotify Web API (Client Credentials); official **open.spotify.com** external + optional **embed** URL only; **no** preview/stream URLs stored; **manual BPM**. |
| `soundcloud` | Track from SoundCloud; metadata and embed only; no ripping (**deferred credentials** vs Spotify). |
| `uploaded_mp3` | Athlete-uploaded MP3; private by default. |
| `royalty_free` | License-confirmed royalty-free track in app asset store. |
| `ai_generated` | AI-generated track; must include generation source metadata. |
| `app_preset` | Curated app-distributed track; license metadata required. |

### Planned columns (indicative, not final schema)
- `id` UUID primary key
- `source` — enum above
- `title` text
- `artist_or_origin` text nullable
- `bpm` numeric nullable
- `license_metadata` jsonb — required for `royalty_free`, `ai_generated`, `app_preset`
- `soundcloud_track_id` text nullable — `soundcloud` source only
- `storage_path` text nullable — `uploaded_mp3` source only; private bucket
- `is_public` boolean default false — must stay false for Phase 6D
- `owner_athlete_id` uuid nullable — owner for uploaded tracks
- `created_at` timestamptz

### New feature flag (future)
`NEXT_PUBLIC_ENABLE_MUSIC_BANK` — default `false`; gates Music Bank UI.

---

## 5. Rights and Safety Model

This model applies to all future music phases and must not be weakened.

### User-uploaded tracks
- Private by default (`is_public = false`, private Supabase storage bucket).
- Accessible only to the uploading athlete; not shared with coaches or other users.
- No public URL; accessed via signed URL only.
- Phase 6D scope: upload flow, private storage, private playback.

### SoundCloud tracks
- Use embed/widget or server-side metadata only.
- No direct audio stream ripping, no unauthorized playback of `downloadable: false` tracks.
- Playback subject to track permissions and API access at time of use.
- Provider remains **optional / deferred** while **Spotify** is the active staging priority.

### Spotify tracks (Phase 6F.3 — active priority)
- **Client Credentials** flow only for MVP (no user OAuth; optional **`SPOTIFY_REDIRECT_URI`** reserved).
- Metadata search/import via **`GET /v1/search`**; **never** persist `preview_url`, CDN preview hosts, or streaming URLs; **never** expose **`SPOTIFY_CLIENT_SECRET`** to the browser.
- Playback is **external** (opens Spotify app/site) or **official iframe embed** (`open.spotify.com/embed/track/{id}`) — **not** Web Playback SDK and **not** synchronized rep scoring to Spotify audio in MVP.
- **Manual BPM** required for Metronome / Just Lift sync when auto BPM is unavailable.
- **Rights:** `rights_status=restricted`, `visibility=private`; **do not** claim catalog tracks are copyright-free; **do not** use Spotify content for AI training.

### Royalty-free tracks
- `license_metadata` field must be populated before a track is surfaced in the app.
- Do not label a track as royalty-free unless `license_metadata` is present and verified.
- License type, source URL, and effective date should be stored in `license_metadata`.

### AI-generated tracks
- `license_metadata` must include the generation tool/service, model version, and any usage restrictions.
- Must not claim to be human-performed or copyright-free without verified metadata.

### App preset tracks
- Curated and licensed by Vanta directly; license record required.
- May be surfaced to all athletes; stored in app-controlled storage bucket.

### General defaults
- No track is shared publicly unless `is_public = true` and full license metadata is confirmed.
- No track from an athlete's private library is visible to coaches.
- No track content is included in export PDFs or result cards without consent.

---

## 6. BPM Sync Model

Phased maturity model for aligning movement timing to a beat grid.

### Phase 6B: Metronome-only (pure BPM)
- BPM is set manually by the athlete.
- `buildBeatGrid` converts BPM to millisecond intervals.
- Scoring compares rep timing captured from the analysis pipeline to the beat grid interval.
- No audio source required; audio click is synthetic.

### Phase 6F: Known BPM from Spotify/SoundCloud/Music Bank metadata
- Track BPM is read from stored `bpm` column (manual entry for Spotify/SoundCloud imports in MVP).
- Manual BPM override available if stored BPM is incorrect.
- Beat grid is derived from track BPM.
- Scoring is the same as Phase 6B but seeded from track metadata.

### Phase 6G: BPM detection (future)
- Audio analysis pipeline to detect BPM from uploaded MP3.
- Detection result populates the `bpm` column after upload.
- Manual override remains available.
- Low-confidence detection hides score in the same pattern as `heuristic` timing source.

### Beat grid
- `beatIntervalMs = 60000 / bpm`
- `subdivisionIntervalMs = beatIntervalMs / subdivisionFactor` (factor: 1, 2, 4)
- `targetRepDurationMs = beatIntervalMs * beatsPerRep`
- Beat index for a given elapsed time: `Math.floor(elapsedMs / subdivisionIntervalMs)`

### Movement scoring against beat grid
- Uses `computeRhythmScore` with `targetBpm` set to effective track or manual BPM.
- Rep timestamps (from analysis pipeline) are compared to beat grid interval.
- `tempoAccuracy` and `justLiftScore` are the scoring outputs.
- Score is hidden when timing data is unavailable (no false precision).

---

## 7. Phased Implementation

### Phase 6B: Adjustable Metronome Mode
- `src/lib/game/metronome.ts` — deterministic types and pure functions.
- `src/components/athlete/metronome-mode.tsx` — athlete UI.
- `src/app/app/metronome/page.tsx` — separate route.
- `src/tests/metronome.test.ts` — unit tests.
- Navigation link from existing Just Lift (`/app/trials`) to `/app/metronome`.

### Phase 6C: Music Bank Schema
- Supabase migration: `music_bank` table with columns above.
- RLS: athlete can read public tracks and own private tracks; no coach read of private athlete tracks.
- New feature flag `NEXT_PUBLIC_ENABLE_MUSIC_BANK=false`.

### Phase 6D: Uploaded MP3 Private Storage
- Private storage bucket `user-music` (or similar).
- Upload flow for athletes (file validation, size limits).
- Track row written to `music_bank` with `source = uploaded_mp3`, `is_public = false`.
- Signed URL playback only; no public CDN URL.

### Phase 6E: Royalty-Free / App Preset Bank
- Curated `app_preset` and `royalty_free` tracks added to `music_bank`.
- License metadata verified and stored before any track surfaces in UI.
- Track list surfaced in Metronome/Song Sync Mode selectors.

### SoundCloud tracks (Phase 6F — deferred credentials vs Spotify)
- **MVP scope:** server-side metadata search/import (OAuth **client credentials**); save permalink, title, artist, artwork, **embed widget URL** (optional) and **external URL**; `provider=soundcloud`, `playback_type` **embed** or **external**, `rights_status=restricted`, `visibility=private` by default; **manual BPM** for Metronome/Just Lift; official **iframe/widget** only when the user enables embed preview — **no** Vanta-hosted streaming, **no** `preview_url`, **no** stream ripping.
- **Explicitly out of scope:** direct progressive/stream downloads into Vanta, scraping, claims that SoundCloud catalog is copyright-free, public sharing of imported rows, AI training/generation, storing OAuth user tokens in the browser or DB unless a future user-connected OAuth is intentionally built; **no** `stream` playback type for SoundCloud in this MVP.
- **Data mapping:** `provider_track_id` = SoundCloud track id; `title`, `artist`, `artwork_url`, `external_url` = permalink; `embed_url` = `w.soundcloud.com/player` URL when mode is embed; `bpm` user-supplied optional; `raw_metadata.soundcloud` holds non-secret identifiers only.
- **Environment (server-only):** `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET`, optional `SOUNDCLOUD_REDIRECT_URI` (for future auth-code flows), optional `SOUNDCLOUD_API_BASE_URL`, optional `SOUNDCLOUD_AUTH_BASE_URL` (defaults `https://api.soundcloud.com`, `https://secure.soundcloud.com`).
- **Security:** all API calls from server actions / `soundcloud-client.ts`; client secret never sent to browser; tokens cached in memory only, not logged; on missing env, UI shows **“SoundCloud import is not connected yet.”**
- **Copyright / policy:** SoundCloud’s public statements on AI do **not** make tracks safe to reuse arbitrarily; athletes must use links/embeds under SoundCloud’s terms; Vanta does **not** label imports as royalty-free.

### Historical note (pre–Phase 6F)
- Earlier plan text treated SoundCloud as fully deferred; **6F foundation** is now implemented in application code pending owner-supplied API credentials on staging/production.

### Phase 6F: Spotify Metadata and Embed Integration (Phase 6F.3 — shipped in code)
- Delivered in `src/lib/spotify/*`, server actions in `src/app/app/actions.ts`, Music Bank panel Spotify section in `src/components/athlete/music-bank-panel.tsx`.
- DB: migration `20260505120000_music_tracks_provider_spotify.sql` adds `provider=spotify` to `music_tracks_provider_check`.

### Phase 6F: SoundCloud Metadata and Embed Integration (revised — shipped in code; deferred staging priority)
- Delivered in `src/lib/soundcloud/*`, `src/app/app/actions.ts`, `src/components/athlete/music-bank-panel.tsx` (see **SoundCloud tracks (Phase 6F)** above for scope, security, and env).
- Staging: set `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET` in Vercel (server-only); optional `SOUNDCLOUD_REDIRECT_URI` for future user OAuth (e.g. `https://vanta-beta.vercel.app/api/soundcloud/callback` — route not required for MVP client-credentials search/import).

### Phase 6G: BPM Detection
- Automated BPM detection from uploaded MP3.
- Populated into `music_bank.bpm` post-upload.
- Low-confidence detection triggers manual review or score suppression.
- Timeline deferred; technical scope TBD at Phase 6F completion.

---

## 8. Catalog provider environment variables (Phase 6F)

| Variable | Tier | Runtime | Code locations | Notes |
|---|---|---|---|---|
| `SOUNDCLOUD_CLIENT_ID` | **OPTIONAL-CB** | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Required on host for live search/resolve; when missing, Music Bank shows not-connected copy |
| `SOUNDCLOUD_CLIENT_SECRET` | **OPTIONAL-CB** | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Never `NEXT_PUBLIC_*`; never log |
| `SOUNDCLOUD_REDIRECT_URI` | **OPTIONAL-CB** | Server-only (future OAuth) | `src/lib/soundcloud/soundcloud-config.ts` | Optional for MVP client-credentials flow; set when implementing authorization-code callback |
| `SOUNDCLOUD_API_BASE_URL` | **OPTIONAL** | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Defaults to `https://api.soundcloud.com` |
| `SOUNDCLOUD_AUTH_BASE_URL` | **OPTIONAL** | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Defaults to `https://secure.soundcloud.com` (token endpoint) |

**Do not** commit secrets or add client secrets to client bundles. **`npm run build`** succeeds with these unset.

### 8b. Spotify (Music Bank — Phase 6F.3, active priority)

| Variable | Tier | Runtime | Code locations | Notes |
|---|---|---|---|---|
| `SPOTIFY_CLIENT_ID` | **OPTIONAL-CB** | Server-only | `src/lib/spotify/spotify-config.ts` | Required on host for live search/import; when missing, Music Bank shows **“Spotify import is not connected yet.”** |
| `SPOTIFY_CLIENT_SECRET` | **OPTIONAL-CB** | Server-only | `src/lib/spotify/spotify-config.ts` | Never `NEXT_PUBLIC_*`; never log |
| `SPOTIFY_REDIRECT_URI` | **OPTIONAL-CB** | Server-only (future OAuth) | `src/lib/spotify/spotify-config.ts` | Optional for Client Credentials MVP; e.g. `https://vanta-beta.vercel.app/api/spotify/callback` when implementing auth-code flow |
| `SPOTIFY_API_BASE_URL` | **OPTIONAL** | Server-only | `src/lib/spotify/spotify-config.ts` | Defaults to `https://api.spotify.com` |
| `SPOTIFY_TOKEN_URL` | **OPTIONAL** | Server-only | `src/lib/spotify/spotify-config.ts` | Defaults to `https://accounts.spotify.com/api/token` |
| `SPOTIFY_MARKET` | **OPTIONAL** | Server-only | `src/lib/spotify/spotify-config.ts` | ISO 3166-1 alpha-2 (e.g. `US`) appended to search when valid |

**Smoke helper:** `npm run spotify:smoke` — never prints secrets/tokens; **SKIP PASS** when env absent unless **`--require`**.

---

## 9. Known API Constraints

### Spotify
- **Developer Terms:** Metadata access via Client Credentials does **not** grant rights to stream inside third-party apps beyond Spotify’s own playback surfaces; **embed** and **external link** patterns align with typical integration guidance — **no** saving preview/stream URLs as playback sources.
- **Rate limits** apply; handle failures gracefully (**“Spotify search is temporarily unavailable.”**).
- **Do not** claim Spotify catalog is copyright-free; **do not** train AI models on Spotify audio or lyrics fetched via the integration.

### SoundCloud
- Playback of a track via API depends on the track owner's `downloadable` and `sharing` settings.
- Tracks set to `private` or `no_download` cannot be played via the streaming API.
- The SoundCloud embed widget respects the same access restrictions and is the safer integration point for beta.
- Unauthorized streaming (ripping, circumventing stream restrictions) violates SoundCloud Terms of Service and must never be implemented.
- SoundCloud API access requires application registration and may have rate limits.
- Do not scrape copyrighted music or save streamed audio to Supabase storage.

### General copyright
- Do not claim a track is royalty-free, copyright-free, or safe for use without verified license metadata in the `music_bank` record.
- AI-generated tracks may have uncertain copyright status depending on jurisdiction; always store generation source metadata and do not make usage claims beyond what the generation service explicitly licenses.

---

## 10. Hard Constraints (Non-Negotiable)

These constraints carry forward from MVP5 into all Music Bank phases.

- Do not start or integrate Stripe billing in any music or metronome phase.
- Do not add paid challenges or paid tracks.
- Do not add a public or global leaderboard.
- Do not expose private video URLs through music or metronome surfaces.
- Do not weaken auth middleware, RLS policies, or row-level access rules.
- Do not integrate **unsafe** Spotify or SoundCloud streaming (custom players using preview/stream URLs persisted from APIs); **embed/external MVP is the supported path.**
- Spotify and SoundCloud credentials are **owner-supplied** per environment; **do not commit** them.
- Do not scrape or rip copyrighted music.
- Do not label any track as copyright-free or royalty-free without a verified `license_metadata` record.
