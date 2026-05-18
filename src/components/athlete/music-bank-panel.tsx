"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formControlInputCompactClasses } from "@/components/ui/form-field";
import { FLAGS } from "@/config/feature-flags";
import { cn } from "@/lib/utils";
import {
  createManualMusicTrackAction,
  deleteMyMusicTrackAction,
  getMusicTrackSignedPlaybackUrlAction,
  getSoundCloudMusicBankStatusAction,
  getSpotifyMusicBankStatusAction,
  importSoundCloudTrackAction,
  importSpotifyTrackAction,
  listAppPresetMusicTracksAction,
  listMyMusicTracksAction,
  searchSoundCloudTracksAction,
  searchSpotifyTracksAction,
  uploadMp3MusicTrackAction,
  type CreateManualMusicTrackPayload,
  type MusicTrackDto,
} from "@/app/app/actions";
import type { SoundCloudTrackSearchResult } from "@/lib/soundcloud/soundcloud-types";
import type { SpotifyTrackSearchResult } from "@/lib/spotify/spotify-types";
import { beatIntervalMsFromBpm } from "@/lib/music/bpm-training";
import { FRIENDLY_MESSAGES } from "@/lib/server/api-result-types";

function parseTagInput(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type MusicBankPanelMode = "metronome" | "just-lift";

type MusicBankPanelProps = {
  mode: MusicBankPanelMode;
  /** Called when user applies BPM from a track that has BPM set. */
  onUseBpmMetronome?: (bpm: number, track: MusicTrackDto) => void;
  /** Called from Just Lift when user applies track BPM as challenge target. */
  onUseBpmChallenge?: (bpm: number, track: MusicTrackDto) => void;
  disabled?: boolean;
};

export function MusicBankPanel({
  mode,
  onUseBpmMetronome,
  onUseBpmChallenge,
  disabled = false,
}: MusicBankPanelProps) {
  const [myTracks, setMyTracks] = useState<MusicTrackDto[]>([]);
  const [presets, setPresets] = useState<MusicTrackDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [bpmInput, setBpmInput] = useState("");
  const [movementTagsRaw, setMovementTagsRaw] = useState("");
  const [moodTagsRaw, setMoodTagsRaw] = useState("");

  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadArtist, setUploadArtist] = useState("");
  const [uploadBpm, setUploadBpm] = useState("");
  const [uploadRights, setUploadRights] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);

  const [spConfigured, setSpConfigured] = useState<boolean | null>(null);
  const [spMissing, setSpMissing] = useState<string[]>([]);
  const [spQuery, setSpQuery] = useState("");
  const [spResults, setSpResults] = useState<SpotifyTrackSearchResult[]>([]);
  const [spPicked, setSpPicked] = useState<SpotifyTrackSearchResult | null>(null);
  const [spImportBpm, setSpImportBpm] = useState("");
  const [spBpmExtremeConfirmed, setSpBpmExtremeConfirmed] = useState(false);
  const [spPlaybackPref, setSpPlaybackPref] = useState<"embed" | "external">("embed");
  const [spSearchPending, setSpSearchPending] = useState(false);
  const [spBpmNotice, setSpBpmNotice] = useState<string | null>(null);
  const [allowSpotifyEmbedPreview, setAllowSpotifyEmbedPreview] = useState(true);

  const [scConfigured, setScConfigured] = useState<boolean | null>(null);
  const [scMissing, setScMissing] = useState<string[]>([]);
  const [scQuery, setScQuery] = useState("");
  const [scManualUrl, setScManualUrl] = useState("");
  const [scResults, setScResults] = useState<SoundCloudTrackSearchResult[]>([]);
  const [scPicked, setScPicked] = useState<SoundCloudTrackSearchResult | null>(null);
  const [scImportBpm, setScImportBpm] = useState("");
  const [scPlaybackPref, setScPlaybackPref] = useState<"embed" | "external">("embed");
  const [scSearchPending, setScSearchPending] = useState(false);
  const [allowScEmbedPreview, setAllowScEmbedPreview] = useState(true);

  const refreshLists = useCallback(async () => {
    if (FLAGS.demoMode) return;
    setLoadError(null);
    try {
      const [mine, presetRows] = await Promise.all([
        listMyMusicTracksAction(),
        listAppPresetMusicTracksAction(),
      ]);
      setMyTracks(mine);
      setPresets(presetRows);
    } catch (err) {
      console.warn("[MusicBankPanel] refreshLists failed", err);
      setLoadError("Could not load Music Bank.");
      setMyTracks([]);
      setPresets([]);
    }
  }, []);

  useEffect(() => {
    if (!FLAGS.gameMode || FLAGS.demoMode) return;
    void refreshLists();
  }, [refreshLists]);

  useEffect(() => {
    if (!FLAGS.gameMode || FLAGS.demoMode) return;
    let cancelled = false;
    void (async () => {
      try {
        const [sSc, sSp] = await Promise.all([
          getSoundCloudMusicBankStatusAction(),
          getSpotifyMusicBankStatusAction(),
        ]);
        if (!cancelled) {
          setScConfigured(sSc.configured);
          setScMissing(sSc.missing);
          setSpConfigured(sSp.configured);
          setSpMissing(sSp.missing);
        }
      } catch (err) {
        if (!cancelled) {
          console.warn("[MusicBankPanel] catalog provider status probe failed", err);
          setScConfigured(false);
          setScMissing(["SOUNDCLOUD_CLIENT_ID", "SOUNDCLOUD_CLIENT_SECRET"]);
          setSpConfigured(false);
          setSpMissing(["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedTrack =
    [...myTracks, ...presets].find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    setPlaybackUrl(null);
  }, [selectedId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (FLAGS.demoMode) {
      setFormError("Music Bank is not available in demo mode.");
      return;
    }
    const bpmParsed =
      bpmInput.trim() === "" ? null : Number.parseFloat(bpmInput);
    const payload: CreateManualMusicTrackPayload = {
      title: title.trim(),
      artist: artist.trim() || null,
      bpm:
        bpmParsed != null && Number.isFinite(bpmParsed) ? bpmParsed : null,
      movementTags: parseTagInput(movementTagsRaw),
      moodTags: parseTagInput(moodTagsRaw),
    };
    if (!payload.title) {
      setFormError("Title is required.");
      return;
    }
    setPending(true);
    try {
      const result = await createManualMusicTrackAction(payload);
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setTitle("");
      setArtist("");
      setBpmInput("");
      setMovementTagsRaw("");
      setMoodTagsRaw("");
      await refreshLists();
      setSelectedId(result.track.id);
    } finally {
      setPending(false);
    }
  }

  async function handleUploadMp3(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setPlaybackUrl(null);
    if (FLAGS.demoMode) {
      setFormError("Music Bank is not available in demo mode.");
      return;
    }
    if (!uploadFile) {
      setFormError("Choose an MP3 file.");
      return;
    }
    if (!uploadRights) {
      setFormError("Confirm you have the right to use this audio.");
      return;
    }
    const bpmParsed =
      uploadBpm.trim() === "" ? null : Number.parseFloat(uploadBpm);
    if (uploadBpm.trim() !== "" && !Number.isFinite(bpmParsed)) {
      setFormError("Invalid BPM.");
      return;
    }
    if (!uploadTitle.trim()) {
      setFormError("Title is required.");
      return;
    }
    const fd = new FormData();
    fd.set("title", uploadTitle.trim());
    fd.set("artist", uploadArtist.trim());
    if (bpmParsed != null && Number.isFinite(bpmParsed)) {
      fd.set("bpm", String(bpmParsed));
    }
    fd.set("rightsAcknowledged", uploadRights ? "true" : "false");
    fd.set("file", uploadFile);

    setPending(true);
    try {
      const result = await uploadMp3MusicTrackAction(fd);
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setUploadTitle("");
      setUploadArtist("");
      setUploadBpm("");
      setUploadRights(false);
      setUploadFile(null);
      await refreshLists();
      setSelectedId(result.track.id);
    } finally {
      setPending(false);
    }
  }

  async function handlePlayPreview() {
    if (!selectedTrack || selectedTrack.provider !== "uploaded_mp3" || FLAGS.demoMode) {
      return;
    }
    setFormError(null);
    setPending(true);
    try {
      const result = await getMusicTrackSignedPlaybackUrlAction(selectedTrack.id);
      if (!result.ok) {
        setFormError(result.error);
        setPlaybackUrl(null);
        return;
      }
      setPlaybackUrl(result.signedUrl);
    } finally {
      setPending(false);
    }
  }

  async function handleDelete(id: string) {
    if (FLAGS.demoMode) return;
    setFormError(null);
    setPending(true);
    try {
      const result = await deleteMyMusicTrackAction(id);
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      if (selectedId === id) setSelectedId(null);
      await refreshLists();
    } finally {
      setPending(false);
    }
  }

  async function handleSoundCloudSearch(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (FLAGS.demoMode || !scConfigured) return;
    setScSearchPending(true);
    try {
      const res = await searchSoundCloudTracksAction(scQuery);
      if (!res.ok) {
        setFormError(res.error);
        setScResults([]);
        return;
      }
      setScResults(res.tracks);
      setScPicked(null);
    } finally {
      setScSearchPending(false);
    }
  }

  function parseCatalogImportBpm(raw: string): number | null {
    if (raw.trim() === "") return null;
    const n = Number.parseFloat(raw);
    if (!Number.isFinite(n)) {
      throw new Error("Invalid BPM.");
    }
    return n;
  }

  async function handleSpotifySearch(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSpBpmNotice(null);
    if (FLAGS.demoMode || !spConfigured) return;
    setSpSearchPending(true);
    try {
      const res = await searchSpotifyTracksAction(spQuery);
      if (!res.success) {
        setFormError(res.error.message);
        setSpResults([]);
        return;
      }
      setSpResults(res.data.tracks);
      setSpPicked(null);
      if (res.data.bpmLookupDegraded) {
        setSpBpmNotice(FRIENDLY_MESSAGES.SPOTIFY_BPM_UNAVAILABLE);
      }
    } finally {
      setSpSearchPending(false);
    }
  }

  async function handleSpotifyImportFromPicked() {
    setFormError(null);
    if (FLAGS.demoMode || !spPicked) return;
    let bpm: number | null;
    try {
      bpm = parseCatalogImportBpm(spImportBpm);
    } catch {
      setFormError("Invalid BPM.");
      return;
    }
    setPending(true);
    try {
      const res = await importSpotifyTrackAction({
        result: spPicked,
        bpm,
        playbackMode: spPlaybackPref,
        bpmExtremeConfirmed: spBpmExtremeConfirmed,
      });
      if (!res.success) {
        setFormError(res.error.message);
        return;
      }
      setSpPicked(null);
      setSpImportBpm("");
      setSpBpmExtremeConfirmed(false);
      setSpResults([]);
      setSpQuery("");
      await refreshLists();
      setSelectedId(res.data.track.id);
    } finally {
      setPending(false);
    }
  }

  async function handleSoundCloudImportFromPicked() {
    setFormError(null);
    if (FLAGS.demoMode || !scPicked) return;
    let bpm: number | null;
    try {
      bpm = parseCatalogImportBpm(scImportBpm);
    } catch {
      setFormError("Invalid BPM.");
      return;
    }
    setPending(true);
    try {
      const res = await importSoundCloudTrackAction({
        source: "search",
        result: scPicked,
        bpm,
        playbackMode: scPlaybackPref,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setScPicked(null);
      setScImportBpm("");
      setScResults([]);
      setScQuery("");
      await refreshLists();
      setSelectedId(res.track.id);
    } finally {
      setPending(false);
    }
  }

  async function handleSoundCloudImportFromUrl(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (FLAGS.demoMode) return;
    let bpm: number | null;
    try {
      bpm = parseCatalogImportBpm(scImportBpm);
    } catch {
      setFormError("Invalid BPM.");
      return;
    }
    setPending(true);
    try {
      const res = await importSoundCloudTrackAction({
        source: "url",
        trackUrl: scManualUrl.trim(),
        bpm,
        playbackMode: scPlaybackPref,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setScManualUrl("");
      setScImportBpm("");
      await refreshLists();
      setSelectedId(res.track.id);
    } finally {
      setPending(false);
    }
  }

  const spManualParsed =
    spImportBpm.trim() === "" ? null : Number.parseFloat(spImportBpm);
  const spNeedsExtremeConfirm =
    spManualParsed != null &&
    Number.isFinite(spManualParsed) &&
    (spManualParsed < 40 || spManualParsed > 240);

  const disableActions = disabled || pending || FLAGS.demoMode || !FLAGS.gameMode;

  if (!FLAGS.gameMode) {
    return null;
  }

  return (
    <section>
      <p className="label mb-3">Music Bank</p>
      <Card flush>
        <div className="p-4 flex flex-col gap-4">
          <p className="text-vanta-smoke text-xs">
            Manual entries, Spotify metadata imports (priority), optional SoundCloud imports, and private
            MP3 uploads. Spotify tracks are imported as metadata only — Vanta does not download or stream
            Spotify audio. Use BPM with Metronome or Just Lift. Catalog imports stay{' '}
            <span className="text-vanta-ash">restricted</span> with official embed or external links only
            (no Vanta-hosted Spotify playback). Tracks are not claimed as copyright-free. For MP3 uploads we
            do not verify copyright — you confirm you may use the audio (
            <span className="text-vanta-ash">user_provided</span>). Files stay private; optional preview uses a
            short-lived signed link (not stored).
          </p>
          {FLAGS.demoMode && (
            <p className="text-signal-amber text-xs">Music Bank is disabled in demo mode.</p>
          )}
          {loadError && (
            <p className="text-signal-red text-xs">{loadError}</p>
          )}
          {formError && <p className="text-signal-red text-xs">{formError}</p>}

          <form onSubmit={handleCreate} className="flex flex-col gap-3 border-b border-edge/55 pb-4">
            <p className="text-vanta-white text-sm font-medium">
              Add track manually (metadata only)
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Title
              </span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={disableActions}
                className={formControlInputCompactClasses()}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Artist
              </span>
              <input
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                disabled={disableActions}
                className={formControlInputCompactClasses()}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                BPM (optional)
              </span>
              <input
                type="number"
                value={bpmInput}
                onChange={(e) => setBpmInput(e.target.value)}
                disabled={disableActions}
                min={20}
                max={240}
                className={cn("w-28", formControlInputCompactClasses("font-mono tabular-nums"))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Movement tags (comma-separated)
              </span>
              <input
                value={movementTagsRaw}
                onChange={(e) => setMovementTagsRaw(e.target.value)}
                disabled={disableActions}
                placeholder="squat, warm-up"
                className={formControlInputCompactClasses()}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Mood tags (comma-separated)
              </span>
              <input
                value={moodTagsRaw}
                onChange={(e) => setMoodTagsRaw(e.target.value)}
                disabled={disableActions}
                placeholder="focused, upbeat"
                className={formControlInputCompactClasses()}
              />
            </label>
            <Button type="submit" variant="secondary" disabled={disableActions} fullWidth>
              Save manual track
            </Button>
          </form>

          <div className="flex flex-col gap-3 border-b border-edge/55 pb-4">
            <p className="text-vanta-white text-sm font-medium">Spotify</p>
            <p className="text-vanta-smoke text-xs">
              Search to save track metadata in your Music Bank. Tempo/BPM loads from Spotify
              audio-analysis when possible; tweak the field below for Metronome / Just Lift.
              Playback is only via Spotify&apos;s site or the official embed — preview URLs and
              streams are never stored.
            </p>
            {spConfigured === null && (
              <p className="text-vanta-smoke text-xs">Checking Spotify connection…</p>
            )}
            {spConfigured === false && (
              <p className="text-vanta-smoke text-xs">
                Spotify import is not connected yet.
                {spMissing.length > 0 && (
                  <span className="block font-mono text-[10px] mt-1 text-vanta-ash">
                    Missing: {spMissing.join(", ")}
                  </span>
                )}
              </p>
            )}
            {spConfigured === true && (
              <>
                <form onSubmit={handleSpotifySearch} className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                      Search tracks
                    </span>
                    <div className="flex gap-2 flex-wrap">
                      <input
                        value={spQuery}
                        onChange={(e) => setSpQuery(e.target.value)}
                        disabled={disableActions || spSearchPending}
                        placeholder="Artist or title"
                        className={cn("min-w-[140px] flex-1", formControlInputCompactClasses())}
                      />
                      <Button
                        type="submit"
                        variant="secondary"
                        disabled={disableActions || spSearchPending}
                      >
                        Search
                      </Button>
                    </div>
                  </label>
                </form>
                {spBpmNotice ? (
                  <p className="text-amber-400/90 text-xs mt-1">{spBpmNotice}</p>
                ) : null}
                {spResults.length > 0 && (
                  <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
                    {spResults.map((r) => (
                      <button
                        key={r.providerTrackId}
                        type="button"
                        disabled={disableActions}
                        onClick={() => {
                          setSpPicked(r);
                          setSpBpmExtremeConfirmed(false);
                          if (r.bpm != null) {
                            setSpImportBpm(String(Math.round(r.bpm * 10) / 10));
                          } else {
                            setSpImportBpm("");
                          }
                        }}
                        className={`flex items-center gap-2 text-left text-xs px-2 py-1 rounded-sm border ${
                          spPicked?.providerTrackId === r.providerTrackId
                            ? "border-signal-red bg-depth text-fg"
                            : "border-edge text-fg-muted hover:border-edge-strong hover:text-fg"
                        }`}
                      >
                        {r.artworkUrl ? (
                          // Spotify CDN artwork — skip next/image remote config churn for search thumbnails
                          // eslint-disable-next-line @next/next/no-img-element -- external CDN thumbnails for pick list only
                          <img
                            src={r.artworkUrl}
                            alt=""
                            className="w-10 h-10 rounded-sm object-cover shrink-0 bg-black"
                          />
                        ) : (
                          <span className="h-10 w-10 shrink-0 rounded-sm bg-edge/70" />
                        )}
                        <span className="min-w-0">
                          <span className="text-vanta-white block truncate">{r.title}</span>
                          {r.artist && (
                            <span className="block truncate text-vanta-smoke">{r.artist}</span>
                          )}
                          {r.bpm != null ? (
                            <span className="block truncate text-vanta-smoke/80 text-[10px] font-mono">
                              {Math.round(r.bpm)} BPM
                              {r.bpmSource ? ` · ${r.bpmSource.replace(/_/g, " ")}` : ""}
                              {` · beat ${beatIntervalMsFromBpm(r.bpm)} ms`}
                            </span>
                          ) : (
                            <span className="block truncate text-signal-amber/90 text-[10px]">
                              BPM unavailable — tap row, then enter manually below
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {spPicked && (
                  <div className="rounded-sm border border-edge/80 bg-depth/40 p-2 flex flex-col gap-1">
                    <p className="text-vanta-white text-xs font-medium truncate">{spPicked.title}</p>
                    {spPicked.artist && (
                      <p className="text-vanta-smoke text-[10px] truncate">{spPicked.artist}</p>
                    )}
                    {spPicked.bpm != null ? (
                      <p className="text-vanta-smoke text-[10px] font-mono">
                        {Math.round(spPicked.bpm * 10) / 10} BPM ({spPicked.bpmSource}) · beat{" "}
                        {beatIntervalMsFromBpm(spPicked.bpm)} ms
                      </p>
                    ) : (
                      <p className="text-signal-amber text-[10px]">
                        BPM unavailable — tap to enter manually below.
                      </p>
                    )}
                    {spPicked.bpmAlternates.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {spPicked.bpmAlternates.map((alt) => (
                          <Button
                            key={alt}
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disableActions}
                            className="text-[10px] h-7 px-2"
                            onClick={() => {
                              setSpImportBpm(String(alt));
                              setSpBpmExtremeConfirmed(false);
                            }}
                          >
                            Train at {alt} BPM
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                      BPM (auto-filled when available — override if needed)
                    </span>
                    <input
                      type="number"
                      value={spImportBpm}
                      onChange={(e) => {
                        setSpImportBpm(e.target.value);
                        setSpBpmExtremeConfirmed(false);
                      }}
                      disabled={disableActions}
                      min={20}
                      max={240}
                      className={cn("w-28", formControlInputCompactClasses("font-mono tabular-nums"))}
                    />
                  </label>
                  {spNeedsExtremeConfirm && (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spBpmExtremeConfirmed}
                        onChange={(e) => setSpBpmExtremeConfirmed(e.target.checked)}
                        disabled={disableActions}
                        className="mt-0.5"
                      />
                      <span className="text-vanta-smoke text-[10px] leading-snug">
                        This BPM is outside the usual 40–240 training range. I confirm I want to use it.
                      </span>
                    </label>
                  )}
                  <fieldset className="flex flex-col gap-1 border-0 p-0 m-0">
                    <legend className="text-vanta-smoke text-xs font-mono uppercase tracking-widest mb-1">
                      Saved playback hint
                    </legend>
                    <label className="flex items-center gap-2 text-xs text-vanta-smoke">
                      <input
                        type="radio"
                        name="sp-playback"
                        checked={spPlaybackPref === "embed"}
                        onChange={() => setSpPlaybackPref("embed")}
                        disabled={disableActions}
                      />
                      Embed (official Spotify iframe URL stored)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-vanta-smoke">
                      <input
                        type="radio"
                        name="sp-playback"
                        checked={spPlaybackPref === "external"}
                        onChange={() => setSpPlaybackPref("external")}
                        disabled={disableActions}
                      />
                      External link only
                    </label>
                  </fieldset>
                  <Button
                    type="button"
                    variant="secondary"
                    fullWidth
                    disabled={disableActions || !spPicked}
                    onClick={() => void handleSpotifyImportFromPicked()}
                  >
                    Import selected to Music Bank
                  </Button>
                  {spPicked?.externalUrl && (
                    <a
                      href={spPicked.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-signal-red underline text-center"
                    >
                      Open on Spotify (selected result)
                    </a>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-3 border-b border-edge/55 pb-4">
            <p className="text-vanta-white text-sm font-medium">SoundCloud</p>
            <p className="text-vanta-smoke text-xs">
              Search or paste a public track link to save metadata in your Music Bank. Set BPM
              manually for Metronome / Just Lift. Playback is only via SoundCloud&apos;s site or the
              official embed widget — we never store stream URLs.
            </p>
            {scConfigured === null && (
              <p className="text-vanta-smoke text-xs">Checking SoundCloud connection…</p>
            )}
            {scConfigured === false && (
              <p className="text-vanta-smoke text-xs">
                SoundCloud import is not connected yet.
                {scMissing.length > 0 && (
                  <span className="block font-mono text-[10px] mt-1 text-vanta-ash">
                    Missing: {scMissing.join(", ")}
                  </span>
                )}
              </p>
            )}
            {scConfigured === true && (
              <>
                <form onSubmit={handleSoundCloudSearch} className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                      Search tracks
                    </span>
                    <div className="flex gap-2 flex-wrap">
                      <input
                        value={scQuery}
                        onChange={(e) => setScQuery(e.target.value)}
                        disabled={disableActions || scSearchPending}
                        placeholder="Artist or title"
                        className={cn("min-w-[140px] flex-1", formControlInputCompactClasses())}
                      />
                      <Button
                        type="submit"
                        variant="secondary"
                        disabled={disableActions || scSearchPending}
                      >
                        Search
                      </Button>
                    </div>
                  </label>
                </form>
                {scResults.length > 0 && (
                  <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                    {scResults.map((r) => (
                      <button
                        key={r.providerTrackId}
                        type="button"
                        disabled={disableActions}
                        onClick={() => setScPicked(r)}
                        className={`text-left text-xs px-2 py-1 rounded-sm border ${
                          scPicked?.providerTrackId === r.providerTrackId
                            ? "border-signal-red bg-depth text-fg"
                            : "border-edge text-fg-muted hover:border-edge-strong hover:text-fg"
                        }`}
                      >
                        <span className="text-vanta-white">{r.title}</span>
                        {r.artist && <span> · {r.artist}</span>}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                      BPM (optional until you sync Metronome / Just Lift)
                    </span>
                    <input
                      type="number"
                      value={scImportBpm}
                      onChange={(e) => setScImportBpm(e.target.value)}
                      disabled={disableActions}
                      min={20}
                      max={240}
                      className={cn("w-28", formControlInputCompactClasses("font-mono tabular-nums"))}
                    />
                  </label>
                  <fieldset className="flex flex-col gap-1 border-0 p-0 m-0">
                    <legend className="text-vanta-smoke text-xs font-mono uppercase tracking-widest mb-1">
                      Saved playback hint
                    </legend>
                    <label className="flex items-center gap-2 text-xs text-vanta-smoke">
                      <input
                        type="radio"
                        name="sc-playback"
                        checked={scPlaybackPref === "embed"}
                        onChange={() => setScPlaybackPref("embed")}
                        disabled={disableActions}
                      />
                      Embed widget (official player URL stored)
                    </label>
                    <label className="flex items-center gap-2 text-xs text-vanta-smoke">
                      <input
                        type="radio"
                        name="sc-playback"
                        checked={scPlaybackPref === "external"}
                        onChange={() => setScPlaybackPref("external")}
                        disabled={disableActions}
                      />
                      External link only
                    </label>
                  </fieldset>
                  <Button
                    type="button"
                    variant="secondary"
                    fullWidth
                    disabled={disableActions || !scPicked}
                    onClick={() => void handleSoundCloudImportFromPicked()}
                  >
                    Import selected to Music Bank
                  </Button>
                </div>
                <form onSubmit={handleSoundCloudImportFromUrl} className="flex flex-col gap-2 pt-1">
                  <label className="flex flex-col gap-1">
                    <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                      Or paste track URL
                    </span>
                    <input
                      value={scManualUrl}
                      onChange={(e) => setScManualUrl(e.target.value)}
                      disabled={disableActions}
                      placeholder="https://soundcloud.com/..."
                      className={formControlInputCompactClasses()}
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="ghost"
                    fullWidth
                    disabled={disableActions || !scManualUrl.trim()}
                  >
                    Import from URL
                  </Button>
                </form>
              </>
            )}
          </div>

          <form onSubmit={handleUploadMp3} className="flex flex-col gap-3 border-b border-edge/55 pb-4">
            <p className="text-vanta-white text-sm font-medium">Upload MP3</p>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Title
              </span>
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                disabled={disableActions}
                className={formControlInputCompactClasses()}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Artist
              </span>
              <input
                value={uploadArtist}
                onChange={(e) => setUploadArtist(e.target.value)}
                disabled={disableActions}
                className={formControlInputCompactClasses()}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                BPM (optional; required for Metronome / Just Lift sync)
              </span>
              <input
                type="number"
                value={uploadBpm}
                onChange={(e) => setUploadBpm(e.target.value)}
                disabled={disableActions}
                min={20}
                max={240}
                className={cn("w-28", formControlInputCompactClasses("font-mono tabular-nums"))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                MP3 file
              </span>
              <input
                type="file"
                accept=".mp3,audio/mpeg,audio/mp3"
                disabled={disableActions}
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="text-vanta-smoke text-xs file:mr-2"
              />
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadRights}
                onChange={(e) => setUploadRights(e.target.checked)}
                disabled={disableActions}
                className="mt-1"
              />
              <span className="text-vanta-smoke text-xs leading-snug">
                I have the right to use this audio for my own training.
              </span>
            </label>
            <Button type="submit" variant="secondary" disabled={disableActions} fullWidth>
              Upload MP3
            </Button>
          </form>

          <div className="flex flex-col gap-2">
            <p className="text-vanta-white text-sm font-medium">Your tracks</p>
            {myTracks.length === 0 && (
              <p className="text-vanta-smoke text-xs">No saved tracks yet.</p>
            )}
            {myTracks.map((t) => (
              <TrackRow
                key={t.id}
                track={t}
                selected={selectedId === t.id}
                onSelect={() => setSelectedId(t.id)}
                onDelete={() => void handleDelete(t.id)}
                disableActions={disableActions}
              />
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-vanta-white text-sm font-medium">App presets</p>
            {presets.map((t) => (
              <TrackRow
                key={t.id}
                track={t}
                selected={selectedId === t.id}
                onSelect={() => setSelectedId(t.id)}
                disableActions={disableActions}
              />
            ))}
          </div>

          {selectedTrack && (
            <div className="flex flex-col gap-2 border-t border-edge/55 pt-2">
              <p className="text-vanta-smoke text-xs">
                Selected: <span className="text-vanta-white">{selectedTrack.title}</span>
                {selectedTrack.bpm != null && (
                  <span className="font-mono text-vanta-ash">
                    {" "}
                    · {selectedTrack.bpm} BPM · beat {beatIntervalMsFromBpm(selectedTrack.bpm)} ms
                  </span>
                )}
              </p>
              {selectedTrack.bpm == null && (
                <p className="text-signal-amber text-xs">BPM required for sync</p>
              )}
              {mode === "metronome" && onUseBpmMetronome && (
                <Button
                  variant="primary"
                  size="sm"
                  fullWidth
                  disabled={disableActions || selectedTrack.bpm == null}
                  onClick={() => {
                    if (selectedTrack.bpm != null) {
                      onUseBpmMetronome(selectedTrack.bpm, selectedTrack);
                    }
                  }}
                >
                  Use BPM for Metronome
                </Button>
              )}
              {mode === "just-lift" && onUseBpmChallenge && (
                <Button
                  variant="primary"
                  size="sm"
                  fullWidth
                  disabled={disableActions || selectedTrack.bpm == null}
                  onClick={() => {
                    if (selectedTrack.bpm != null) {
                      onUseBpmChallenge(selectedTrack.bpm, selectedTrack);
                    }
                  }}
                >
                  Use BPM for Just Lift challenge
                </Button>
              )}
              {selectedTrack.provider === "spotify" && selectedTrack.externalUrl && (
                <div className="flex flex-col gap-2">
                  <a
                    href={selectedTrack.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-signal-red underline text-center"
                  >
                    Open on Spotify
                  </a>
                  {selectedTrack.embedUrl && (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowSpotifyEmbedPreview}
                        onChange={(e) => setAllowSpotifyEmbedPreview(e.target.checked)}
                        disabled={disableActions}
                        className="mt-0.5"
                      />
                      <span className="text-vanta-smoke text-xs leading-snug">
                        Show official embed preview (Spotify iframe)
                      </span>
                    </label>
                  )}
                  {allowSpotifyEmbedPreview && selectedTrack.embedUrl && (
                    <iframe
                      title="Spotify preview"
                      className="h-[152px] w-full rounded-sm border border-edge bg-black"
                      src={selectedTrack.embedUrl}
                      sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
                      allow="encrypted-media"
                    />
                  )}
                </div>
              )}
              {selectedTrack.provider === "soundcloud" && selectedTrack.externalUrl && (
                <div className="flex flex-col gap-2">
                  <a
                    href={selectedTrack.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-signal-red underline text-center"
                  >
                    Open on SoundCloud
                  </a>
                  {selectedTrack.embedUrl && (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowScEmbedPreview}
                        onChange={(e) => setAllowScEmbedPreview(e.target.checked)}
                        disabled={disableActions}
                        className="mt-0.5"
                      />
                      <span className="text-vanta-smoke text-xs leading-snug">
                        Show official embed preview (SoundCloud widget)
                      </span>
                    </label>
                  )}
                  {allowScEmbedPreview && selectedTrack.embedUrl && (
                    <iframe
                      title="SoundCloud preview"
                      className="h-[120px] w-full rounded-sm border border-edge bg-black"
                      src={selectedTrack.embedUrl}
                      sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
                    />
                  )}
                </div>
              )}
              {selectedTrack.provider === "uploaded_mp3" && !FLAGS.demoMode && (
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    fullWidth
                    disabled={disableActions}
                    onClick={() => void handlePlayPreview()}
                  >
                    Load preview (signed URL, ~60s)
                  </Button>
                  {playbackUrl && (
                    <audio controls src={playbackUrl} className="w-full h-9" preload="none" />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Card>
    </section>
  );
}

function TrackRow({
  track,
  selected,
  onSelect,
  onDelete,
  disableActions,
}: {
  track: MusicTrackDto;
  selected: boolean;
  onSelect: () => void;
  onDelete?: () => void;
  disableActions: boolean;
}) {
  return (
    <div className="flex items-center gap-2 rounded-sm border border-edge bg-depth/50 px-2 py-2">
      <button
        type="button"
        onClick={onSelect}
        disabled={disableActions}
        className={`flex-1 text-left text-sm ${selected ? "text-signal-red" : "text-vanta-white"}`}
      >
        <span className="font-medium">{track.title}</span>
        {track.artist && (
          <span className="text-vanta-smoke text-xs"> · {track.artist}</span>
        )}
        {track.bpm != null && (
          <span className="font-mono text-xs text-vanta-ash"> · {track.bpm} BPM</span>
        )}
        {track.provider === "spotify" && (
          <span className="ml-2 text-[10px] uppercase text-vanta-smoke">spotify</span>
        )}
        {track.provider === "soundcloud" && (
          <span className="ml-2 text-[10px] uppercase text-vanta-smoke">soundcloud</span>
        )}
        {track.provider === "uploaded_mp3" && (
          <span className="ml-2 text-[10px] uppercase text-vanta-smoke">mp3</span>
        )}
        {track.isAppPreset && (
          <span className="ml-2 text-[10px] uppercase text-vanta-smoke">preset</span>
        )}
      </button>
      {onDelete && !track.isAppPreset && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disableActions}
          onClick={onDelete}
        >
          Delete
        </Button>
      )}
    </div>
  );
}
