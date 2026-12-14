"use client";

/**
 * Vanta Ghost (Phase 5): Vanta Vision for a stored rep with a translucent reference
 * skeleton drawn over it, or shown beside it. References are only the same athlete's
 * own attempts, or an illustration built from their own pose. Nothing chosen here is
 * saved; the provenance is shown and drawn into exports.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  BENCHMARK_UNAVAILABLE,
  buildGhostSession,
  compareReactAttempts,
  defaultGhostKind,
  GHOST_KIND_DESCRIPTIONS,
  GHOST_KIND_LABELS,
  ghostKindsFor,
  isComparable,
  pickPersonalBest,
  pickPreviousAttempt,
  referenceTimeAt,
  SUPPRESS_TEXT,
  type AlignmentMethod,
  type GhostAnchor,
  type GhostAttempt,
  type GhostCandidate,
  type GhostKind,
  type GhostPermission,
  type SuppressReason,
} from "@/lib/ghost";
import type { GhostCandidateList } from "@/lib/rep-analysis/ghost-candidates";
import type { ReactRoundOutcome } from "@/lib/arena/react-game";
import { hudShowsPose, type HudInput, type HudMode } from "@/lib/vision/hud";
import { anglesForProfile } from "@/lib/vision/readings";
import type { SceneGhostInput } from "@/lib/vision/scene";
import { buildStoredVision, type StoredVision, type StoredVisionInput } from "@/lib/vision/stored";
import type { CoachAnnotation } from "@/lib/vision/annotations";
import { VisionReportPanel, type VisionReportContext } from "@/components/reports/vision-report-panel";
import { CorrectionLoopCard } from "@/components/progression/correction-loop-card";
import { FLAGS } from "@/config/feature-flags";
import { StoredRepVision, type RepVisionFetch } from "./stored-rep-vision";
import { VantaVisionPlayer, type VantaVisionHandle } from "./vanta-vision-player";
import { formatMediaTime } from "./vision-timeline";

export type GhostCandidatesFetch = (repCaptureId: string) => Promise<{ ok: true; list: GhostCandidateList } | { ok: false; reason: string }>;

type LoadedReference = { repId: string; url: string; vision: StoredVision; candidate: GhostCandidate };

function loadVideoMeta(url: string): Promise<{ w: number; h: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth, h: v.videoHeight, durationMs: v.duration * 1000 });
      v.removeAttribute("src");
      v.load();
    };
    v.onerror = () => reject(new Error("The reference video couldn't be read."));
    v.src = url;
  });
}

const attemptOf = (v: StoredVision): GhostAttempt => ({ source: v.source, record: v.record, score: v.score, profile: v.profile });

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function VantaGhostStudio({
  repCaptureId,
  fetchVision,
  listCandidates,
  context,
  mode,
  hudExtras,
  noteAuthor,
  viewer,
  referenceReactRounds,
  report,
  playerRef: outerPlayerRef,
  onVision,
  tempoBpm,
}: {
  repCaptureId: string;
  fetchVision: RepVisionFetch;
  listCandidates: GhostCandidatesFetch;
  context: Omit<StoredVisionInput, "frames">;
  mode: HudMode;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  noteAuthor?: CoachAnnotation["author"];
  viewer: "athlete" | "coach";
  /** React: an earlier attempt's rounds, from the game's own clock, when the caller has them. */
  referenceReactRounds?: readonly ReactRoundOutcome[] | null;
  /** Phase 6: what a performance report needs beyond the clip; omit to hide reports. */
  report?: VisionReportContext;
  /** Lets a game result screen seek the athlete's clip to the frames a result rests on. */
  playerRef?: React.RefObject<VantaVisionHandle | null>;
  /** The athlete clip's measurement record and score, once built. */
  onVision?: (v: StoredVision) => void;
  /** Rhythm games: the tempo this attempt used, for the next practice tempo. */
  tempoBpm?: number | null;
}) {
  const innerPlayerRef = useRef<VantaVisionHandle>(null);
  const playerRef = outerPlayerRef ?? innerPlayerRef;
  const refPlayer = useRef<VantaVisionHandle>(null);
  const [athlete, setAthlete] = useState<StoredVision | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const beats = hudExtras?.beats;
  const kinds = ghostKindsFor(mode);
  const [kind, setKind] = useState<GhostKind | null>(null);
  const [on, setOn] = useState(false);
  const [method, setMethod] = useState<AlignmentMethod>("real_time");
  const [anchor, setAnchor] = useState<GhostAnchor>("hips");
  const [opacity, setOpacity] = useState(0.55);
  const [layout, setLayout] = useState<"overlay" | "side">("overlay");
  const [referenceRep, setReferenceRep] = useState<number | null>(null);
  const [coachPick, setCoachPick] = useState<string>("");
  const [candidates, setCandidates] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: GhostCandidateList }>({ kind: "idle" });
  const [reference, setReference] = useState<{ kind: "none" } | { kind: "loading"; repId: string } | { kind: "error"; message: string } | ({ kind: "ready" } & LoadedReference)>({ kind: "none" });

  useEffect(() => {
    if (kind == null) setKind(defaultGhostKind(mode, { viewer, hasBeats: !!beats?.length }));
  }, [kind, mode, viewer, beats]);

  const openGhost = useCallback(async () => {
    setOn(true);
    if (candidates.kind !== "idle") return;
    setCandidates({ kind: "loading" });
    const r = await listCandidates(repCaptureId);
    setCandidates(r.ok ? { kind: "ready", list: r.list } : { kind: "error" });
  }, [candidates.kind, listCandidates, repCaptureId]);

  const list = candidates.kind === "ready" ? candidates.list : null;
  const comparable = useMemo(() => (list ? list.candidates.filter((c) => isComparable(list.subject, c)) : []), [list]);

  // Which stored attempt the chosen kind points at.
  const wanted: { candidate: GhostCandidate | null; permission: GhostPermission; missing?: string } | null = useMemo(() => {
    if (!list || !kind) return null;
    if (kind === "personal_best") {
      const c = pickPersonalBest(list.subject, list.candidates);
      return { candidate: c, permission: "own_attempt", missing: "No other graded attempt of this movement from the same camera view, so there's no personal best to compare with." };
    }
    if (kind === "previous_attempt") {
      const c = pickPreviousAttempt(list.subject, list.candidates);
      return { candidate: c, permission: "own_attempt", missing: "No earlier attempt of this movement from the same camera view." };
    }
    if (kind === "coach") {
      if (viewer !== "coach") return { candidate: null, permission: "coach_selected_own_attempt", missing: "Your coach can pick a target attempt from their view. Picks aren't saved yet, so they don't show here." };
      const c = comparable.find((x) => x.repId === coachPick) ?? null;
      return { candidate: c, permission: "coach_selected_own_attempt", missing: comparable.length ? "Pick one of the athlete's attempts as the target." : "This athlete has no other attempt of this movement from the same camera view." };
    }
    return null;
  }, [list, kind, viewer, comparable, coachPick]);

  const wantedId = wanted?.candidate?.repId ?? null;
  useEffect(() => {
    if (!on || !wantedId) return;
    if ((reference.kind === "ready" || reference.kind === "loading") && reference.repId === wantedId) return;
    const cand = wanted!.candidate!;
    let cancelled = false;
    setReference({ kind: "loading", repId: wantedId });
    (async () => {
      const r = await fetchVision(wantedId);
      if (cancelled) return;
      if (!r.ok) return setReference({ kind: "error", message: "The reference attempt couldn't be opened." });
      if (!r.poseFrames?.length) return setReference({ kind: "error", message: "No pose samples were saved with the reference attempt." });
      try {
        const m = await loadVideoMeta(r.signedUrl);
        if (cancelled) return;
        const vision = buildStoredVision(
          { frames: r.poseFrames, cameraAngle: cand.cameraAngle, challengeId: cand.challengeId, arenaGame: cand.arenaGame, movementId: cand.movementId },
          { displayWidth: m.w, displayHeight: m.h, durationMs: m.durationMs, sourceFrameRateHz: null },
        );
        setReference({ kind: "ready", repId: wantedId, url: r.signedUrl, vision, candidate: cand });
      } catch (e) {
        if (!cancelled) setReference({ kind: "error", message: e instanceof Error ? e.message : "The reference video couldn't be read." });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, wantedId, fetchVision]);

  const angleIds = useMemo(() => (athlete?.profile ? anglesForProfile(athlete.profile) : []), [athlete]);
  const refReady = reference.kind === "ready" && reference.repId === wantedId ? reference : null;

  const session = useMemo(() => {
    if (!on || !athlete || !kind || !hudShowsPose(mode)) return null;
    const needsStored = kind === "personal_best" || kind === "previous_attempt" || kind === "coach";
    if (needsStored && !wanted?.candidate) return { available: false as const, reason: wanted?.missing ?? "Loading your attempts…" };
    if (needsStored && !refReady) return { available: false as const, reason: reference.kind === "error" ? reference.message : "Loading the reference…" };
    return buildGhostSession({
      kind,
      athlete: attemptOf(athlete),
      reference: refReady ? { attempt: attemptOf(refReady.vision), meta: { repId: refReady.repId, capturedAt: refReady.candidate.capturedAt, permission: wanted!.permission } } : null,
      method,
      anchor,
      angleIds,
      beats,
      referenceRep,
    });
  }, [on, athlete, kind, mode, wanted, refReady, reference, method, anchor, angleIds, beats, referenceRep]);

  const ghostInput: SceneGhostInput | null = useMemo(() => {
    if (!session?.available || layout !== "overlay") return null;
    return { track: session.track, opacity, deviations: session.comparison?.largest.filter((d): d is NonNullable<typeof d> => d != null) ?? [], provenance: session.provenanceShort };
  }, [session, layout, opacity]);

  const onAthleteVision = useCallback(
    (v: StoredVision) => {
      setAthlete(v);
      onVision?.(v);
    },
    [onVision]
  );

  // Side by side: hold the reference player on the matching moment of the reference video.
  const alignment = session?.available ? session.alignment : null;
  const onAthleteTime = useCallback(
    (t: number) => {
      if (layout !== "side" || !alignment || !refPlayer.current) return;
      const rt = referenceTimeAt(alignment, t);
      if (rt == null) return;
      if (Math.abs(refPlayer.current.timeMs() - rt) > 40) refPlayer.current.seek(rt);
    },
    [layout, alignment],
  );

  const setAsideCounts = useMemo(() => {
    const m = new Map<SuppressReason, number>();
    if (session?.available) for (const s of session.comparison?.setAside ?? []) m.set(s.reason, (m.get(s.reason) ?? 0) + 1);
    return [...m.entries()];
  }, [session]);

  const reactComparison = useMemo(
    () => (mode === "react" && hudExtras?.reactRounds?.length && referenceReactRounds?.length ? compareReactAttempts(hudExtras.reactRounds, referenceReactRounds) : null),
    [mode, hudExtras, referenceReactRounds],
  );

  const refRepCount = refReady?.vision.record?.reps.length ?? 0;
  const cyclic = athlete?.profile?.family === "cyclic";

  return (
    <div className="space-y-3" data-testid="vanta-ghost-studio">
      <StoredRepVision
        repCaptureId={repCaptureId}
        fetchVision={fetchVision}
        context={context}
        mode={mode}
        hudExtras={hudExtras}
        noteAuthor={noteAuthor}
        playerRef={playerRef}
        onVision={onAthleteVision}
        onTime={onAthleteTime}
        ghost={ghostInput}
        onReady={setClipUrl}
      />

      {FLAGS.v2MotionCapture && athlete && hudShowsPose(mode) ? (
        <CorrectionLoopCard
          repCaptureId={repCaptureId}
          athlete={athlete}
          movementLabel={report?.movementLabel ?? "this movement"}
          capturedAt={report?.capturedAt ?? null}
          mode={mode}
          viewer={viewer}
          rhythm={!!beats?.length}
          tempoBpm={tempoBpm}
          fetchVision={fetchVision}
          listCandidates={listCandidates}
          onSeek={(t) => {
            playerRef.current?.pause();
            playerRef.current?.seek(t);
          }}
          onShowCorrectionGhost={
            kinds.includes("correction")
              ? () => {
                  setKind("correction");
                  void openGhost();
                }
              : undefined
          }
        />
      ) : null}

      {athlete ? (
        <section aria-label="Vanta Ghost" className="space-y-3 rounded-md border border-edge/60 p-3" data-testid="vanta-ghost-panel">
          <div className="flex items-center justify-between gap-2">
            <p className="label">Vanta Ghost</p>
            {!on && hudShowsPose(mode) ? (
              <Button size="sm" variant="secondary" onClick={openGhost}>
                Compare with a reference
              </Button>
            ) : null}
          </div>

          {mode === "react" ? (
            reactComparison ? (
              <div className="space-y-1">
                <table className="w-full text-left text-xs">
                  <thead className="text-fg-subtle">
                    <tr>
                      <th className="py-1">Round</th>
                      <th>This attempt</th>
                      <th>Earlier attempt</th>
                      <th>Difference</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-fg-muted">
                    {reactComparison.rows.map((r) => (
                      <tr key={r.round}>
                        <td className="py-0.5">{r.round}</td>
                        <td>{r.current === "false_start" ? "False start" : r.current == null ? "–" : `${Math.round(r.current)} ms`}</td>
                        <td>{r.reference === "false_start" ? "False start" : r.reference == null ? "–" : `${Math.round(r.reference)} ms`}</td>
                        <td>{r.diffMs == null ? "–" : `${r.diffMs > 0 ? "+" : ""}${Math.round(r.diffMs)} ms`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {reactComparison.medianDiffMs != null ? (
                  <p className="text-sm text-fg-muted">
                    Median {Math.round(reactComparison.currentMedianMs!)} ms against {Math.round(reactComparison.referenceMedianMs!)} ms ({reactComparison.medianDiffMs > 0 ? "+" : ""}
                    {Math.round(reactComparison.medianDiffMs)} ms).
                  </p>
                ) : null}
                <p className="text-xs text-fg-subtle">{reactComparison.note}</p>
              </div>
            ) : (
              <p className="text-sm text-fg-muted">React compares round timings from the game clock instead of a skeleton. An earlier attempt&apos;s rounds aren&apos;t available here yet.</p>
            )
          ) : null}

          {on && hudShowsPose(mode) ? (
            <>
              <div role="radiogroup" aria-label="Reference" className="flex flex-wrap gap-1">
                {kinds.map((k) => {
                  const disabled = k === "benchmark" || (k === "rhythm" && !beats?.length);
                  return (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      disabled={disabled}
                      title={k === "benchmark" ? BENCHMARK_UNAVAILABLE : k === "rhythm" && !beats?.length ? "No beat times were recorded with this attempt." : GHOST_KIND_DESCRIPTIONS[k]}
                      onClick={() => setKind(k)}
                      className={`rounded border px-2 py-1 text-xs ${kind === k ? "border-fg text-fg" : "border-edge text-fg-muted"} disabled:opacity-40`}
                    >
                      {GHOST_KIND_LABELS[k]}
                    </button>
                  );
                })}
              </div>
              {kind ? <p className="text-xs text-fg-subtle">{kind === "benchmark" ? BENCHMARK_UNAVAILABLE : GHOST_KIND_DESCRIPTIONS[kind]}</p> : null}

              {kind === "coach" && viewer === "coach" ? (
                <label className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
                  Target attempt
                  <select className="rounded border border-edge bg-transparent px-2 py-1 text-sm" value={coachPick} onChange={(e) => setCoachPick(e.target.value)}>
                    <option value="">Choose…</option>
                    {comparable.map((c) => (
                      <option key={c.repId} value={c.repId}>
                        {dateText(c.capturedAt)}
                        {c.storedScore != null ? ` · ${Math.round(c.storedScore)}` : ""}
                        {c.requiresCoachReview ? " · awaiting review" : ""}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-fg-subtle">For this session only; the pick isn&apos;t saved.</span>
                </label>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 text-sm text-fg-muted">
                <div role="group" aria-label="View" className="flex gap-1">
                  {(["overlay", "side"] as const).map((l) => (
                    <button key={l} type="button" aria-pressed={layout === l} onClick={() => setLayout(l)} className={`rounded border px-2 py-1 text-xs ${layout === l ? "border-fg text-fg" : "border-edge text-fg-muted"}`}>
                      {l === "overlay" ? "Overlay" : "Side by side"}
                    </button>
                  ))}
                </div>
                {kind !== "correction" && kind !== "rhythm" ? (
                  <div role="group" aria-label="Timing" className="flex gap-1">
                    {(["real_time", "phase"] as const).map((m) => (
                      <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={`rounded border px-2 py-1 text-xs ${method === m ? "border-fg text-fg" : "border-edge text-fg-muted"}`} title={m === "phase" ? "Stretch the reference between matched events to your timing" : "Play the reference at its own speed from the matched event"}>
                        {m === "real_time" ? "Real time" : "Phase-matched"}
                      </button>
                    ))}
                  </div>
                ) : null}
                {kind !== "correction" && layout === "overlay" ? (
                  <div role="group" aria-label="Anchor" className="flex gap-1">
                    {(["hips", "travel"] as const).map((a) => (
                      <button key={a} type="button" aria-pressed={anchor === a} onClick={() => setAnchor(a)} className={`rounded border px-2 py-1 text-xs ${anchor === a ? "border-fg text-fg" : "border-edge text-fg-muted"}`} title={a === "hips" ? "Pin the ghost to your hips to compare body position" : "Let the ghost travel as the reference did, from where you started"}>
                        {a === "hips" ? "At my hips" : "Show travel"}
                      </button>
                    ))}
                  </div>
                ) : null}
                {layout === "overlay" ? (
                  <label className="flex items-center gap-2 text-xs">
                    Ghost opacity
                    <input type="range" min={10} max={100} step={5} value={Math.round(opacity * 100)} onChange={(e) => setOpacity(Number(e.target.value) / 100)} aria-label="Ghost opacity" />
                    <span className="font-mono">{Math.round(opacity * 100)}%</span>
                  </label>
                ) : null}
                {cyclic && refRepCount > 1 && (kind === "personal_best" || kind === "previous_attempt" || kind === "coach") ? (
                  <label className="flex items-center gap-2 text-xs">
                    Reference rep
                    <select className="rounded border border-edge bg-transparent px-1 py-0.5" value={referenceRep ?? ""} onChange={(e) => setReferenceRep(e.target.value === "" ? null : Number(e.target.value))}>
                      <option value="">Matching rep</option>
                      {Array.from({ length: refRepCount }, (_, i) => (
                        <option key={i} value={i}>
                          Rep {i + 1} for every rep
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>

              {candidates.kind === "error" ? <p className="text-sm text-fg-muted">Your other attempts couldn&apos;t be listed.</p> : null}
              {session && !session.available ? <p className="text-sm text-fg-muted">{session.reason}</p> : null}

              {session?.available ? (
                <div className="space-y-3">
                  <p className="text-xs text-fg-subtle">{session.provenanceText}</p>

                  {layout === "side" && refReady ? (
                    <div className="space-y-1">
                      <p className="label">Reference</p>
                      <VantaVisionPlayer
                        ref={refPlayer}
                        src={refReady.url}
                        source={refReady.vision.source}
                        record={refReady.vision.record}
                        score={refReady.vision.score}
                        mode={mode}
                        angleIds={anglesForProfile(refReady.vision.profile)}
                        compact
                      />
                      <p className="text-xs text-fg-subtle">Play your clip; the reference follows it to the matching moment. Exports include the ghost in Overlay view.</p>
                    </div>
                  ) : null}
                  {layout === "side" && !refReady ? <p className="text-sm text-fg-muted">Side by side needs a stored reference attempt. This ghost is drawn over your clip only.</p> : null}

                  {session.correction ? (
                    <div className="space-y-1 text-sm">
                      <p className="text-fg">
                        {session.correction.criterionLabel}: {session.correction.change}
                      </p>
                      <p className="text-fg-muted">Cue: {session.correction.cue}</p>
                      <Button size="sm" variant="ghost" onClick={() => playerRef.current?.seek(session.correction!.tMs)}>
                        Go to {formatMediaTime(session.correction.tMs)}
                      </Button>
                    </div>
                  ) : null}

                  {session.alignment?.timing.length ? (
                    <div className="space-y-1">
                      <p className="text-xs text-fg-subtle">Real timings, measured from the matched events{session.alignment.method === "phase" ? " (not stretched)" : ""}</p>
                      <table className="w-full text-left text-xs">
                        <thead className="text-fg-subtle">
                          <tr>
                            <th className="py-1">Span</th>
                            <th>You</th>
                            <th>Reference</th>
                            <th>Difference</th>
                          </tr>
                        </thead>
                        <tbody className="font-mono text-fg-muted">
                          {session.alignment.timing.map((r, i) => (
                            <tr key={i}>
                              <td className="py-0.5 font-sans">{r.label}</td>
                              <td>{(r.athleteMs / 1000).toFixed(2)} s</td>
                              <td>{(r.referenceMs / 1000).toFixed(2)} s</td>
                              <td>{Math.abs(r.diffMs) <= r.uncertaintyMs ? "within timing error" : `${r.diffMs > 0 ? "+" : ""}${(r.diffMs / 1000).toFixed(2)} s`}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  {session.comparison ? (
                    <div className="space-y-1">
                      <p className="text-xs text-fg-subtle">Largest trusted difference for each {cyclic ? "rep" : "phase"}</p>
                      {session.comparison.largest.every((d) => d == null) ? <p className="text-sm text-fg-muted">No joint angle differed from the reference by more than 10° at the matched moments that could be read.</p> : null}
                      <ul className="space-y-2">
                        {session.comparison.largest.map((d, i) =>
                          d ? (
                            <li key={i} className="text-sm">
                              <button type="button" className="text-left" onClick={() => playerRef.current?.seek(d.tMs)}>
                                <span className={d.kind === "correction" ? "text-signal-amber" : "text-fg"}>
                                  {d.repNumber ? `Rep ${d.repNumber}, ` : ""}
                                  {d.anchorLabel.toLowerCase()} at {formatMediaTime(d.tMs)}: {d.label}
                                </span>
                                <span className="block text-xs text-fg-muted">{d.explanation}</span>
                                {d.kind === "correction" && d.criterion ? <span className="block text-xs text-fg-muted">Cue: {d.criterion.cue}</span> : null}
                              </button>
                            </li>
                          ) : null,
                        )}
                      </ul>
                      {setAsideCounts.length ? (
                        <p className="text-xs text-fg-subtle">
                          Not compared: {setAsideCounts.map(([r, n]) => `${SUPPRESS_TEXT[r]} (${n})`).join("; ")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <details className="text-xs text-fg-subtle">
                    <summary className="cursor-pointer">About this ghost</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {session.provenance.limitations.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                      {session.provenance.poseModel ? <li>Pose model: {session.provenance.poseModel}</li> : null}
                      {session.provenance.measurementEngine ? <li>Measurement: {session.provenance.measurementEngine}</li> : null}
                      <li>Nothing here is saved. The ghost and this line are drawn into exports made in Overlay view.</li>
                    </ul>
                  </details>
                </div>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => setOn(false)}>
                Hide ghost
              </Button>
            </>
          ) : null}
        </section>
      ) : null}

      {athlete && report ? (
        <VisionReportPanel
          repCaptureId={repCaptureId}
          url={clipUrl}
          athlete={athlete}
          mode={mode}
          hudExtras={hudExtras}
          angleIds={angleIds}
          ghost={ghostInput}
          ghostReport={session?.available ? { provenanceText: session.provenanceText, largest: session.comparison?.largest ?? [], timing: session.alignment?.timing } : null}
          fetchVision={fetchVision}
          listCandidates={listCandidates}
          context={report}
          viewer={viewer}
        />
      ) : null}
    </div>
  );
}
