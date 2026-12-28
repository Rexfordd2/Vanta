# Camera and microphone release readiness audit

Audit date: 2026-12-28, about 11:05 AM to 12:30 PM PT. Independent re-check of both repositories. Earlier implementation reports were not relied on; every result below was re-run or re-read at the commits named.

## Executive summary

- All camera and voice work in both apps passes type checks, lint, full test suites and production builds at the top of each stack, and both stacks merge into production with no conflicts.
- Nothing in the stacks has been tested on a phone. The only physical evidence on record is Guy's 12-26 check of the Vanta live camera that is already in production, and his 12-26 test of the separate Movement lab prototype page.
- Every new feature switch defaults to off, the microphone is blocked by the security headers in both apps, and no camera frame, pose point or audio leaves the device.
- The audit found and fixed two defects: a Vanta form coach test that failed about one run in five (test timing only), and a GameSpeed age step that let a player who picked 13 to 17 switch to 18 or over straight after and unlock body control.
- Release decisions: ready for internal preview testing by Guy only. Not ready for an adult beta, a merge into production, production activation or ranked play. The blocker for each is phone evidence, plus a server-side age lock for any beta.

## Evidence gathered

| Check | Vanta (feat/voice-commands c5a1447 + fix b26393a) | GameSpeed (feat/voice-commands aef70c0 + fix 8748549) |
|---|---|---|
| Type check | `tsc --noEmit` exit 0 | `npm run typecheck` exit 0 |
| Lint | exit 0 (18 warnings that predate this work) | exit 0, max-warnings 0 |
| Tests | 1,989 of 1,989 pass after the fix (1 flaky failure before it) | 563 of 563 pass (561 before the new latch tests) |
| Production build | `next build` exit 0 | `vite build` exit 0 (chunk size warning only) |
| CI on GitHub | Vercel success on every stack PR #33 to #42; #33 verify success | Vercel success on #10 to #18; #10 "Type-check, Lint & Test" success |
| Merge into production branch | `git merge-tree` main + stack top: no conflicts (120 files, 16 commits) | master + stack top: no conflicts (99 files, 16 commits) |
| Preview | Built for every branch. Redirects to sign-in; not exercised (passwords are Guy's) | Stack-top preview loaded and exercised in a cloud browser (see below) |
| Physical device | None for any stack feature | None for any stack feature |

### Preview check, GameSpeed (cloud browser, desktop Chrome, no camera started)

- The stack-top preview loads. Sound cue choices (See it, See and hear it, Hear it only) and crowd noise choices render. Sound was not played.
- Body modes are switched on for Preview (the Camera control section shows). Body stays disabled until an age group is picked.
- Picking 13 to 17 keeps body disabled with the under-18 message. Picking 18 or over right after unlocked body control. Fixed on fix/release-audit (see defects).
- The voice lab did not open at `?view=voice-lab`, so its switch is off on that preview, as intended.

### Synthetic camera in a browser

Not run. The test browser download (Playwright Chromium) is blocked in this environment, and the cloud browser has no fake camera. The existing unit and component tests drive the engines with synthetic pose frames; that is not a browser camera run and not a phone test.

## Defects found and fixed

1. **GameSpeed age step could be switched from under 18 to 18 or over on the same device.** Fixed: once an under-18 group is picked on a device, 18 or over is disabled; moving between the two under-18 groups still works. Two new tests. Remaining limit: it is still self-reported and clearing site data resets it. An adult who mis-taps 13 to 17 must clear site data. Branch fix/release-audit, commit 8748549.
2. **Vanta live form coach test failed about 1 run in 5.** The overlay mounts a tick after the record button; the test now waits for it. Test-only change, no app code. Branch fix/release-audit, commit b26393a. 12 isolated runs and one full-suite run passed after the fix.

## Findings not fixed (need a decision or a database change)

- Vanta age band is stored in user-writable profile settings, so an athlete can set themselves to 18 or over. A database lock was deferred on 12-22. This blocks any beta beyond Guy.
- GameSpeed age step is self-reported on the device (now latched). A profile-level check needs a database change.
- Vanta and GameSpeed previews use the production Supabase project unless Preview database settings are changed. Practice saves from preview testing land in production tables.
- GameSpeed added `@mediapipe/tasks-vision` ^0.10.21 (the same package Vanta uses) on 12-27 at 12:50 AM, before the no-new-dependencies rule. It ships 25 MB of self-hosted model and WebAssembly files; `mediapipe:verify` passes. It needs Guy's explicit yes at merge.
- Vanta `src/lib/capture/media-recorder.ts` can request audio when a caller passes `includeAudio: true`. No caller does, and the header blocks the microphone. Left unchanged because it is production capture code.
- The Vanta repo is 3 migrations behind the live database. Ranked work cannot start until that is reconciled.
- Live security headers could not be fetched from this environment; header values were checked in `next.config.ts` and `vercel.json` only.

## Audit categories

| # | Category | Result | Evidence |
|---|---|---|---|
| 1 | Code completeness | Pass for practice scope | All roadmap items to step 7 on branches; ranked is design only |
| 2 | Automated tests | Pass | 1,989 and 563 tests; 2 new latch tests |
| 3 | Type checking | Pass | Exit 0 both |
| 4 | Lint | Pass | Exit 0 both |
| 5 | Production builds | Pass | Exit 0 both |
| 6 | Preview deployment | Partial | All previews built; GameSpeed exercised; Vanta behind sign-in |
| 7 | Feature flag isolation | Pass | Every new switch defaults false; GameSpeed needs the exact value "true"; child switches require parents |
| 8 | Authentication and authorization | Pass in code | Vanta camera pages check the adult gate on the server and 404 otherwise; GameSpeed needs no account |
| 9 | Adult eligibility | Partial | Gates work; Vanta band self-writable; GameSpeed self-reported (latched now) |
| 10 | Camera permission | Pass in code | Video only, `audio: false`; denied and unsupported messages; stream stopped if closed during the prompt |
| 11 | Microphone permission | Pass | `microphone=()` in both headers; LIVE_MICROPHONE_APPROVED false; voice and loudness use fake sources only |
| 12 | Camera cleanup | Pass in code | Tracks stopped on stop, unmount, hidden tab and page hide in both apps |
| 13 | Mobile rendering | Not verified | Safe-area padding present; no phone run |
| 14 | Accessibility | Partial | Status regions and pressed states on camera UI; no screen reader run |
| 15 | Performance | Not verified | Frame-rate diagnostics exist; no phone measurements |
| 16 | Tracking confidence | Synthetic only | Lost-tracking states tested on made-up frames |
| 17 | Measurement integrity | Pass in code | Results labelled camera-estimated; camera delay not subtracted and said so |
| 18 | Scoring integrity | Pass | Camera rounds save as practice in Vanta; ranked off; production scoring unchanged |
| 19 | Personal best separation | Pass | Vanta compares like with like by key; GameSpeed keeps body bests out of touch bests |
| 20 | Persistence and sync | Pass with note | GameSpeed body results sync in round meta; Vanta practice rows in challenge_attempts |
| 21 | Regressions | Pass with note | Full suites pass; Vanta #36 changes the production live camera overlay and needs a phone recheck |
| 22 | Privacy | Pass | No frame, landmark or audio upload paths in camera, coach or voice code; MediaPipe loads from the app's own files |
| 23 | Branch dependencies | Strict stack | Each PR depends on the one below; merge bottom first |
| 24 | Merge conflicts | None in stacks | Older PRs conflict, see below |
| 25 | Rollback | Ready | Every feature behind an off switch; production branches untouched; Vercel keeps prior deployments |

## Older overlapping pull requests (nothing closed or merged)

| PR | What it is | Overlap with camera work | Merge risk | Recommendation |
|---|---|---|---|---|
| Vanta #12 Joint Map evidence engine | Draft into fix/vanta-preview-pose-handoff, last touched 10-06 | 20 of its 22 files are already identical on main | None if left; 91 commits behind main | Supersede: close after a look at the 2 files that differ |
| Vanta #19 Athlete Houze pairing | Draft into #17's branch, Vercel failing | Only .env.example | Depends on #17 (role metadata security), which is not merged | Retain, not camera work; rebase after #17 is decided; compare with #24 for duplicate pairing |
| Vanta #25 Clerk-only sign-in | Draft, 122 files, into #17's branch | Touches arena-pack-actions (holds the adult gate), grade-clip-screen, settings-screen | Conflicts with main and the stack | Retain but hold until the camera stack lands; then rebase and re-test the adult gate |
| GameSpeed #1 Rainforest experience | Draft, stale since 08-27 | 51 of 53 files already identical on master | Conflicts in roundSync | Supersede: close |
| GameSpeed #2 Prime Me home | Ready (not draft), 98 files, stale since 08-27 | App, Game, Start, End, Stats, progression, sessionStats | 14 conflicts with master, 15 with the stack | Retain only if still wanted; needs a full rebase after the stack |
| GameSpeed #5 First-run friction | Draft | App, StartScreen, EndScreen, progression | 2 conflicts with the stack | Rebase after the stack |
| GameSpeed #6 Quick Tap tap latency | Draft | Game, Stats, sessionStats, types | 5 conflicts; same round meta the body work uses | Rebase after the stack, then check body and touch bests stay apart |
| GameSpeed #7 Houze delivery | Draft, sends saved rounds to Athlete Houze after consent | App, Game, End, package.json, vercel.json | 3 conflicts (env, package, headers) | Rebase after the stack; must exclude or label body rounds, since it sends score and mode only |
| GameSpeed #8 Private queue | Draft into #7 | None | Depends on #7 | Keep with #7 |
| GameSpeed #9 Wave 1 credibility | Ready (not draft), removes the fake leaderboard | App, Start, End, Stats, progression | 1 conflict (progression) | Retain; good candidate to merge before or after the stack with a small rebase |

## Release status by feature

Physical verification column: "None" means no phone evidence exists for that code.

| Feature | Repo | Branch | Commit | PR | Tests | Preview | Physical | Production | Status | Remaining blocker | Owner | Next action |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Existing live camera | Vanta | main | 9be3474 | #32 merged | Pass | n/a | Guy, 12-26 | Merged; Guy reports switch on (not checked by me) | MERGED | #36 changes its overlay | Guy | Recheck on phone when #36 is tested |
| Shared movement engine | Vanta | feat/movement-engine-hardening | 69c9ce3 | #35, #36 | Pass | vanta-git-feat-movement-engine-hardening-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test of live camera overlay | Guy | Phone test with #33 |
| Collapse Runner | Vanta | feat/collapse-runner | 65c2d1c | #33 | Pass | vanta-git-feat-collapse-runner-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test | Guy | Phone test, then merge #33 |
| Move on Cue (and React Tap or Body) | Vanta | feat/move-on-cue, feat/body-reaction-trials | 74b7bb4, 9dc43be | #34, #37 | Pass | vanta-git-feat-body-reaction-trials-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test | Guy | Phone test |
| Live Beat | Vanta | feat/live-beat-arena | 52327d5 | #34, #39 | Pass | vanta-git-feat-live-beat-arena-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test; camera delay unmeasured | Guy | Phone test |
| Live Form Coach | Vanta | feat/live-coach-engine | 30b5a47 | #38, #41 | Pass (flaky test fixed) | vanta-git-feat-live-coach-engine-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | No exercise validated on a phone | Guy | Phone test with both coach switches on for Preview |
| Voice architecture (and loudness drill) | Vanta | feat/voice-commands | c5a1447 | #42 | Pass | vanta-git-feat-voice-commands-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Microphone not approved | Guy | Keep off; decide later |
| Sound cues | GameSpeed | feat/sound-cues | 0f2ce05 | #10 | Pass | gamespeed-git-feat-sound-cues-athleteledger.vercel.app | None | Not merged | PREVIEW VERIFIED (controls only; sound not heard) | Phone listen test | Guy | Phone test, then merge #10 |
| Crowd noise | GameSpeed | feat/sound-cues | 0f2ce05 | #10 | Pass | same | None | Not merged | PREVIEW VERIFIED (controls only) | Phone listen test | Guy | With sound cues |
| Age step | GameSpeed | fix/release-audit | 8748549 | #11 + new fix PR | Pass | gamespeed-git-feat-voice-commands-athleteledger.vercel.app (before fix) | None | Not merged | PREVIEW VERIFIED (defect found and fixed) | Self-reported; fix needs review | Guy | Review fix PR; recheck on fix preview |
| MediaPipe assets | GameSpeed | feat/body-swipe-strike | e8a6648 | #11 | Pass; verify script OK | preview builds | None | Not merged | AUTOMATED CHECKS PASSED | New dependency needs Guy's yes | Guy | Approve at merge |
| Body Swipe Strike | GameSpeed | feat/body-swipe-strike | e8a6648 | #11 | Pass | gamespeed-git-feat-body-swipe-strike-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test | Guy | Phone test |
| Body Reaction Benchmark | GameSpeed | feat/body-reaction-trials | 505b00a | #12, #15 | Pass | gamespeed-git-feat-body-reaction-trials-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Phone test; trials switch off on preview | Guy | Turn trials switch on for Preview, phone test |
| Scan Check | GameSpeed | feat/head-scan-check | 35141fc | #16 | Pass | gamespeed-git-feat-head-scan-check-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Reliability at 2 m unknown | Guy | Phone test |
| Voice architecture (and loudness drill) | GameSpeed | feat/voice-commands | aef70c0 | #18 | Pass | gamespeed-git-feat-voice-commands-athleteledger.vercel.app | None | Not merged | AUTOMATED CHECKS PASSED | Microphone not approved | Guy | Keep off |

Previews are https addresses on Vercel. No feature is DEVICE VERIFIED, READY TO MERGE or PRODUCTION VERIFIED.

## Decisions

| Decision | Answer | Why |
|---|---|---|
| Ready for internal testing | Yes, Guy only, on previews | Checks pass, switches can be turned on for Preview only, nothing uploads |
| Ready for controlled adult beta | No | No phone evidence; Vanta age band is self-writable; previews write to production data |
| Ready to merge | No | Each stack PR needs its phone test first; fix PRs are ready for review into the stack |
| Ready for production activation | No | Nothing device verified; switches must stay off in Production |
| Ready for ranked competition | No | Design only; migrations not applied; Vanta repo 3 migrations behind live; plausibility checks are not proof of performance |

## Ordered release checklist

1. Review the two audit fix PRs and merge them into feat/voice-commands in each repo.
2. GameSpeed: phone test #10 (sound cues, crowd noise) on its preview. Merge #10 into master if good.
3. GameSpeed: phone test #11 (age step with the latch, Body Swipe Strike) with body modes on for Preview. Approve the MediaPipe dependency. Merge #11.
4. Vanta: phone test #33 (Collapse Runner) and the live camera overlay from #36 with the camera switches on for Preview. Merge #33.
5. Work up each stack one PR at a time: phone test, then merge. Vanta #34 to #42, GameSpeed #12 to #18.
6. Before any adult beta: add the database lock on the Vanta age band, and point Preview at a non-production database in both apps.
7. Decide the older PRs: close Vanta #12 and GameSpeed #1 as superseded; rebase GameSpeed #5, #6, #7, #9 and Vanta #25 after the stacks; settle #17 before #19.
8. Production activation, per feature: turn on one switch in Production, phone check on the live site, keep the previous deployment for rollback.
9. Microphone: stays off until Guy approves the header change and LIVE_MICROPHONE_APPROVED in a reviewed pull request.
10. Ranked: reconcile the Vanta migrations, review the 7 owner decisions in docs/scoring, then apply migrations on a branch database first.
