# Voice commands: Step 7 approval package (Vanta and GameSpeed)

Status on 2026-12-28: built and tested with a fake voice adapter only. The
microphone is off in both apps. Nothing here records, uploads or stores audio,
and no remote speech service is used. Live microphone use waits for Guy's
explicit approval (section 10).

Same file in both repos (`docs/camera/voice-commands.md`).

## Status

| Level | State |
| --- | --- |
| Code implemented | yes: shared voice interface, fake adapter, local-only browser adapter (switched off), tap alternatives, confirm-by-tap, Vanta and GameSpeed command policies, Call It judge, preview voice labs |
| Automated tests passed | yes, synthetic commands only: Vanta full suite, GameSpeed 530 tests, typecheck, lint, build |
| Preview deployment verified | no: the voice lab switch is off on previews |
| Browser behavior verified | no: no real browser has heard a word; the browser adapter can't start |
| Physical device verified | no |
| Production verified | no, and nothing here is meant for production |

## Phase 1: what exists today

### Headers

| App | File | Permissions-Policy today | Effect on voice |
| --- | --- | --- | --- |
| Vanta | `next.config.ts` (`securityHeaders`, on `/:path*`, `/invite`, `/invite/:path*`) | `camera=(self), microphone=(), geolocation=(), payment=(self)` | `getUserMedia({audio})` and `SpeechRecognition.start()` both fail with a permission error on every page |
| GameSpeed | `vercel.json` (`source: "/(.*)"`) | `camera=(self), microphone=(), geolocation=()` | same |

Vanta's CSP also has `connect-src 'self' https: wss:`. A browser's own speech
service is not limited by the page CSP, so the CSP is no privacy protection
for voice. Only `processLocally = true` is.

`on-device-speech-recognition` (the policy that guards `available()` and
`install()`) is not set in either app, so it is at its default allowlist,
`self`. No change is proposed for it.

### Microphone access paths

| App | Path | Today |
| --- | --- | --- |
| Vanta | `src/lib/capture/media-recorder.ts` `requestLiveCaptureSession` | `audio: options.includeAudio === true`; no caller passes it, so `audio: false` |
| Vanta | `use-live-movement-camera.ts` | `audio: false` |
| GameSpeed | `src/components/BodySwipeSession.tsx` | `audio: false` |
| Both | any `SpeechRecognition` | none before this branch; now only in the voice browser adapter, which refuses to start |

Static tests in both repos fail the build if any source file asks for
`audio: true`, constructs a recognizer outside the adapter, or passes an
approval to the adapter.

### Audio already in the apps (all output, none input)

| App | Code | Kind |
| --- | --- | --- |
| Vanta | `capture-audio-engine.ts`, `capture-metronome`, `live-beat-click-track` | Web Audio playback (clicks, metronome) |
| Vanta | `live-coach-output.ts` | text to speech (`speechSynthesis`) and vibration; no microphone |
| GameSpeed | `AudioManager.tsx` | HTML audio cues |
| GameSpeed | `soundCues.ts` | synthesized Web Audio tones and crowd noise |

### Consent and age gates reused

- Vanta: `adultBetaAccess` (age band `18_plus`), checked on the server for the voice lab page.
- GameSpeed: `bodyModeAccess` (self-reported `18plus` on the device), checked by the voice lab.
- GameSpeed analytics (`src/lib/analytics.ts`) gets no voice events. Vanta gets none either.

### Five audio technologies, kept apart

| Technology | Uses microphone | Where audio goes | Used here |
| --- | --- | --- | --- |
| Audio playback (Web Audio, `<audio>`) | no | speakers | yes, already |
| Text to speech (`speechSynthesis`) | no | speakers; some voices are network voices, which send text, not audio | yes, already (Vanta live coach) |
| Microphone capture (`getUserMedia({audio})`) | yes | the page | no |
| Local speech recognition (`SpeechRecognition` with `processLocally = true`) | yes | stays on the device; needs a language pack | proposed, off |
| Remote speech recognition (`SpeechRecognition` default, or a cloud API) | yes | a server chosen by the browser maker or vendor | rejected |
| Sound-level detection (`AnalyserNode` on a microphone stream) | yes | stays in the page; gives loudness, not words | possible option, not built |

## Phase 2: design

### Voice states

`unsupported`, `unavailable`, `permission_required`, `permission_denied`,
`ready`, `listening`, `interrupted`, `stopped`, `error`, each with a reason
(for example `no_local_recognition`, `language_pack_missing`,
`blocked_by_policy`, `not_approved`, `page_hidden`). Code:
`voice-control.ts` (Vanta `src/lib/voice/`, GameSpeed `src/input/voiceControl.ts`).

### Rules the controller enforces

- **Explicit activation.** Listening starts only from a real tap (`isTrusted`)
  on Turn on voice, after a probe. A scripted click, a page load or a voice
  command can't start it.
- **No restart by itself.** If the browser ends listening, the page is hidden,
  or nothing is said for 60 s, the state becomes `interrupted` or `stopped` and
  stays there until the next tap.
- **Exact words only.** Final results only, at most 3 words, confidence 0.6 or
  more when the browser gives one. Sound-alikes ("startle", "go") are ignored.
- **Duplicates** within 1.5 s are dropped. **Conflicts** (for example "pause"
  then "resume") within 0.7 s are dropped.
- **App audio.** While the app is speaking or playing a cue, plus 0.4 s,
  heard words are ignored, so the app can't command itself.
- **Confirm by tap.** Commands that end a recording, throw a result away or
  end a saved session wait for a tap on Confirm within 6 s. A scripted click
  doesn't count. No voice command can confirm.
- **Countdown.** Start and Resume go through the app's countdown.
- **Never by voice.** Grade, submit, upload, save, delete and share are not commands.
- **Cleanup.** `dispose` aborts the recognizer, clears heard phrases and removes listeners.

### Commands

Start, Stop, Pause, Resume ("continue"), Repeat ("say again"), Next,
Recalibrate ("calibrate"), Cancel. Every command has a tap button that does the
same thing, shown whether or not voice works.

### Vanta policies (`vanta-voice-policies.ts`)

| Screen | Allowed |
| --- | --- |
| Capture ready | start (countdown), recalibrate, repeat |
| Capture countdown | stop, cancel |
| Capture recording | stop; cancel needs Confirm (throws the clip away) |
| Capture review | start and cancel need Confirm (both discard the take); repeat |
| Game ready / over | start (countdown), recalibrate, repeat, next |
| Game playing | pause, repeat; stop needs Confirm |
| Game paused | resume (countdown), recalibrate, repeat; stop needs Confirm |
| Workout active / paused | pause or resume, next, repeat; stop needs Confirm |

### GameSpeed policies (`voiceTraining.ts`)

| Screen | Allowed |
| --- | --- |
| Training ready | start (countdown), recalibrate, repeat |
| Countdown | stop, cancel (nothing recorded yet) |
| In a session | pause, repeat; stop and cancel need Confirm (stats are saved) |
| Paused | resume (countdown), recalibrate; next, stop and cancel need Confirm |
| Session over | start (countdown), next, repeat |
| Call It running | pause; stop needs Confirm. The answer words are not commands. |

### Call It (GameSpeed, `call-it-v1`)

A direction shows; the athlete says left, right, up or down. Exact single words
only. The first answer after the cue counts. Outcomes: correct, wrong, early
(under 150 ms), unclear, missed (no answer in 3 s). Times run from the frame
that showed the cue to when the browser delivered the word, so they include
the recognizer's delay. They are labelled speech-estimated, kept out of touch
and body results, and never stored as bests. A tap answer is the alternative.
Nothing is saved.

### Adapters

- **Mock adapter** (`createMockVoiceAdapter`): used by every test and by the
  voice labs. Phrases are tapped or typed.
- **Local browser adapter** (`voice-browser-adapter.ts`, GameSpeed
  `voiceBrowserAdapter.ts`): off. It refuses to start unless
  `LIVE_MICROPHONE_APPROVED` is true, the page is secure, the unprefixed
  `SpeechRecognition` has `processLocally` and `available()`, the microphone
  policy allows it, and `available({langs:["en-US"], processLocally:true})`
  says `available`. It always sets `processLocally = true`, never calls
  `install()`, and never uses `webkitSpeechRecognition` (which can't promise
  local processing).

### Voice labs (preview only, microphone never used)

- Vanta: `/app/voice-lab`, switch `NEXT_PUBLIC_ENABLE_VOICE_LAB`, adults only
  (server check), hidden in demo mode.
- GameSpeed: `?view=voice-lab`, switch `VITE_ENABLE_VOICE_LAB`, adults only.

## Phase 3: privacy position

Rejected paths:

- `SpeechRecognition` without `processLocally = true`. MDN: "On some browsers,
  speech recognition uses a server-based recognition engine by default". The
  spec says user speech data "might be sent to a remote server" when
  `processLocally` is false.
- `webkitSpeechRecognition` (Safari, older Chrome): no way to require local processing.
- Any cloud speech API, or recording audio and sending it anywhere.

Proposed path: local-only browser recognition, desktop only for now (see the
matrix). Where it can't be promised, voice shows as unavailable and the tap
buttons are the whole experience.

## Phase 4: tests (synthetic only)

| Area | Where |
| --- | --- |
| Command recognition, 25-case fixture (`voice-commands-v1.json`) | `voice-control.test.ts` (both repos, same file) |
| Duplicates, conflicts, accidental activation, scripted clicks | same |
| Unsupported browsers, permission denial, error mapping, language pack missing | `voice-control.test.ts`, `voice-browser-adapter.test.ts` |
| Backgrounding, browser ending, idle stop, interruption | `voice-control.test.ts` |
| App audio playing | `voice-control.test.ts` |
| Cleanup after dispose | `voice-control.test.ts` |
| Policies, confirm-by-tap UI, tap alternatives, lab gates, microphone static checks | `voice-vanta.test.tsx`, GameSpeed `voiceTraining.test.tsx` |
| Call It judge | GameSpeed `voiceTraining.test.tsx` |

Synthetic results say nothing about real-world accuracy.

## Phase 5: approval package

### 1. Exact proposed permission header changes (not applied)

Vanta `next.config.ts`, preview builds only:

```ts
// Microphone for local-only voice on one preview branch. Production builds
// have VERCEL_ENV=production, so they always get microphone=().
const previewMicrophone =
  process.env.VERCEL_ENV === "preview" && process.env.VANTA_PREVIEW_MICROPHONE === "self";

// in securityHeaders:
{
  key: "Permissions-Policy",
  value: `camera=(self), microphone=${previewMicrophone ? "(self)" : "()"}, geolocation=(), payment=(self)`,
},
```

One header, one value, set at build time, so no rule overrides another.

GameSpeed `vercel.json`: two rules that can't both match, so header order
doesn't matter (Vercel's docs don't say which wins when two rules set the same
key):

```json
{
  "source": "/(.*)",
  "missing": [{ "type": "host", "value": "gamespeed-git-feat-voice-commands-athleteledger.vercel.app" }],
  "headers": [{ "key": "Permissions-Policy", "value": "camera=(self), microphone=(), geolocation=()" }]
},
{
  "source": "/(.*)",
  "has": [{ "type": "host", "value": "gamespeed-git-feat-voice-commands-athleteledger.vercel.app" }],
  "headers": [{ "key": "Permissions-Policy", "value": "camera=(self), microphone=(self), geolocation=()" }]
}
```

The other headers in today's rule stay in the first rule and are copied to the
second. The `cameraPolicy` test changes to check that the production rule
still says `microphone=()`.

No change to `on-device-speech-recognition`.

### 2. Files affected

Added on `feat/voice-commands` (both repos), no header change:

- Vanta: `src/lib/voice/voice-control.ts`, `src/lib/voice/voice-browser-adapter.ts`,
  `src/lib/voice/vanta-voice-policies.ts`, `src/components/voice/use-voice-controller.ts`,
  `src/components/voice/voice-control-bar.tsx`, `src/components/voice/voice-lab.tsx`,
  `src/app/app/voice-lab/page.tsx`, `src/config/feature-flags.ts` (two switches),
  `src/tests/voice-control.test.ts`, `src/tests/voice-browser-adapter.test.ts`,
  `src/tests/voice-vanta.test.tsx`, `src/tests/fixtures/voice-commands-v1.json`, docs.
- GameSpeed: `src/input/voiceControl.ts`, `src/input/voiceBrowserAdapter.ts`,
  `src/input/voiceTraining.ts`, `src/components/useVoiceController.ts`,
  `src/components/VoiceControlBar.tsx`, `src/components/VoiceLab.tsx`,
  `src/main.tsx` (lab route), `src/config/featureFlags.ts` (two switches),
  `src/tests/voiceControl.test.ts`, `src/tests/voiceBrowserAdapter.test.ts`,
  `src/tests/voiceTraining.test.tsx`, `src/tests/fixtures/voice-commands-v1.json`, docs.

Would change only after approval: `next.config.ts`, `vercel.json`,
`src/tests/cameraPolicy.test.ts` (GameSpeed), `voice-vanta.test.tsx` header
check, and `LIVE_MICROPHONE_APPROVED` in both `voice-control` files. Wiring
voice bars into real capture, game and training screens is a later pull request.

### 3. Browser support matrix (local-only recognition)

| Browser | `SpeechRecognition` | `processLocally` (local only) | Voice here | Evidence |
| --- | --- | --- | --- | --- |
| Chrome desktop 139+ | yes | yes, after a one-time language pack | possible | caniuse `processLocally`, `available()`: Chrome 139+ |
| Edge desktop 139+ | yes | yes, after a language pack | possible | caniuse: Edge 139+ |
| Firefox desktop | listed disabled by default through 165 on caniuse's main entry, while `processLocally` is listed 160+ | unclear | needs a real check | caniuse entries disagree; Mozilla bug 2069282 shows Firefox opens the microphone through `getUserMedia` |
| Safari macOS | prefixed and partial | no | unavailable | caniuse: not supported |
| iPhone and iPad (all browsers use WebKit) | prefixed and partial | no | unavailable, taps only | caniuse: iOS Safari not supported |
| Chrome Android | partial | no | unavailable, taps only | caniuse: not supported |
| Samsung Internet | partial | no | unavailable, taps only | caniuse: not supported |

Sources: MDN "Using the Web Speech API", MDN `SpeechRecognition` and
`processLocally` pages, the W3C Web Speech API draft (start() requests the
"microphone" permission; error `not-allowed` when denied; "User agents must
only start speech input sessions with explicit, informed user consent"),
caniuse entries for speech recognition, `processLocally` and `available()`,
all read 2026-12-28. These are documentation, not tests: no browser here has
been checked.

The phones the athletes use most have no local-only path today.

### 4. Audio processing and data flow (if approved)

1. Athlete taps Turn on voice (a real tap).
2. Adapter probes: secure page, policy allows microphone, local recognition
   present, `en-US` pack `available`. Otherwise voice shows as unavailable.
3. The browser asks for the microphone (its own prompt).
4. `SpeechRecognition` runs with `processLocally = true`. Audio stays inside
   the browser's on-device engine. The page never sees audio, only text.
5. Final text goes to the controller, which matches it to a command or a Call
   It answer. The last 5 phrases live in memory for the on-screen "Heard" list
   and are cleared on dispose.
6. Nothing is written to storage, the database, analytics or logs.
7. Listening ends on Turn off, page hidden, browser end, 60 s idle, or leaving the screen.

### 5. Required dependencies

None for the browser-local path. Nothing new was installed.

Optional, needs separate approval: an on-device WASM speech engine (for
example a Vosk or Whisper build) to reach phones. That means a new dependency
and a model download of tens of megabytes or more, per browser.

### 6. Privacy implications

- The microphone becomes possible on one preview host. The browser prompt
  and indicator show when it is on.
- With `processLocally = true`, the spec and MDN say speech stays on the
  device. This depends on the browser keeping that promise; it can't be
  checked from the page.
- Installing the language pack is the browser's download; the app never
  calls `install()`. The athlete would install it from browser settings.
- No audio, transcript or voice data leaves the page. Words heard are not saved.
- Adults only, using the existing age gates. GameSpeed's gate is self-reported
  on the device.
- Text to speech (Vanta live coach) is separate and unchanged.

### 7. Fallback experience

Every command has a tap button on the same screen. When voice isn't possible
the bar says why in plain words (for example "Voice commands don't work in
this browser. Use the buttons.") and the buttons work as normal. Call It takes tap
answers. Nothing about scoring changes between voice and tap, except that
spoken Call It times are labelled speech-estimated and kept apart.

### 8. Preview-only activation procedure (after approval)

1. A reviewed pull request on top of `feat/voice-commands` that applies the
   header change in section 1 and sets `LIVE_MICROPHONE_APPROVED = true`.
2. Guy sets, for the Preview environment of that branch only:
   Vanta `VANTA_PREVIEW_MICROPHONE=self` and `NEXT_PUBLIC_ENABLE_VOICE_LAB=true`;
   GameSpeed `VITE_ENABLE_VOICE_LAB=true` (the host rule is in `vercel.json`).
3. Redeploy that branch's preview.
4. On desktop Chrome or Edge 139+, install the English on-device speech pack
   from the browser, open the voice lab, tap Turn on voice, allow the
   microphone, and say each command.
5. Check: the browser's microphone indicator shows only while listening;
   Turn off, switching tabs and 60 s of silence each stop it; network tools
   show no audio or speech requests from the page.
6. On an iPhone and an Android phone: the lab says voice is unavailable and
   the buttons work.

### 9. Rollback procedure

- Fastest: set `LIVE_MICROPHONE_APPROVED` back to false (one line), or turn
  the lab switch off and redeploy. The adapter then refuses to start.
- Headers: revert the activation pull request; production never received
  `microphone=(self)` because the Vanta value is tied to `VERCEL_ENV=preview`
  and the GameSpeed rule to one preview host.
- Nothing is stored, so there is no data to clean up.

### 10. Decision required from Guy

Pick one, in your own words:

1. **Approve local-only desktop voice on one preview.** I prepare the
   activation pull request (header change for that preview only, approval
   flag on). Phones stay tap-only because no phone browser can promise local
   processing today.
2. **Keep voice off.** The tap alternatives and the labs stay; nothing else changes.
3. **Approve evaluating an on-device speech engine for phones.** A new
   dependency and a model download; I'd write a separate package first.
4. **Approve sound-level detection only** (loudness from the microphone,
   no words) for a "shout on cue" drill. Works on phones, stays local, needs
   the same header change.

A tap or a chip can't approve microphone access; it needs your written yes.

## Guy's pick (2026-12-28): sound level only

Guy wrote "Loudness only" on 2026-12-28, choosing option 4. That chose the
direction; it did not approve the microphone. What exists now:

- `soundLevel.ts` (GameSpeed `src/input/soundLevel.ts`, Vanta
  `src/lib/voice/sound-level.ts`, identical): frame level in dBFS, room
  calibration (median of 1.5 s of quiet, refuses a room louder than -30 dBFS),
  an onset detector (15 dB over the room, held 40 ms, 300 ms before the next
  sound) and the Shout on Cue judge (`shout-cue-v1`, the same 150 ms floor
  and 3 s window as Call It). These numbers are product rules to phone test,
  not measurements of people.
- The only level source is a fake one that plays scripted levels. There is no
  microphone source, no `AudioContext` and no analyser anywhere in either app,
  and tests fail if one appears.
- Shout on Cue panel in each voice lab (same switch, same adult gate). Buttons
  stand in for the room and the voice.
- Results are on screen only, labelled sound-level-estimated, because the
  phone's own audio delay is never subtracted. Nothing is saved or ranked.

Still needed before any live sound level, each in Guy's written words:

1. Review of this drill in the voice lab.
2. The header change in section 1 (microphone allowed for the app's own
   origin), on one preview first.
3. `LIVE_MICROPHONE_APPROVED = true`, plus a live level source written then:
   `getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false,
   autoGainControl: false } })` feeding an `AnalyserNode`, one level per
   frame, samples dropped straight away, stream stopped when the drill ends.
   It uses only browser built-ins, so no new dependency.
4. A phone test of the margin, hold time and noisy-room limit.

Finding while building this: Vanta's existing capture helper
(`src/lib/capture/media-recorder.ts`) can ask for audio when a caller passes
`includeAudio: true`. No caller does today, and `microphone=()` blocks it
anyway. Any live sound-level work should keep it that way.
