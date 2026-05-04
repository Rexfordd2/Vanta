"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FLAGS } from "@/config/feature-flags";
import {
  createManualMusicTrackAction,
  deleteMyMusicTrackAction,
  getMusicTrackSignedPlaybackUrlAction,
  listAppPresetMusicTracksAction,
  listMyMusicTracksAction,
  uploadMp3MusicTrackAction,
  type CreateManualMusicTrackPayload,
  type MusicTrackDto,
} from "@/app/app/actions";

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
    } catch {
      setLoadError("Could not load Music Bank.");
      setMyTracks([]);
      setPresets([]);
    }
  }, []);

  useEffect(() => {
    if (!FLAGS.gameMode || FLAGS.demoMode) return;
    void refreshLists();
  }, [refreshLists]);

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
            Manual entries and private MP3 uploads. Use BPM with Metronome or Just Lift. We do not
            verify copyright — you confirm you may use the audio (
            <span className="text-vanta-ash">user_provided</span>). Files stay private; optional
            preview uses a short-lived signed link (not stored).
          </p>
          {FLAGS.demoMode && (
            <p className="text-signal-amber text-xs">Music Bank is disabled in demo mode.</p>
          )}
          {loadError && (
            <p className="text-signal-red text-xs">{loadError}</p>
          )}
          {formError && <p className="text-signal-red text-xs">{formError}</p>}

          <form onSubmit={handleCreate} className="flex flex-col gap-3 border-b border-vanta-steel pb-4">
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
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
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
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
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
                className="w-28 px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm font-mono"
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
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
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
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
              />
            </label>
            <Button type="submit" variant="secondary" disabled={disableActions} fullWidth>
              Save manual track
            </Button>
          </form>

          <form onSubmit={handleUploadMp3} className="flex flex-col gap-3 border-b border-vanta-steel pb-4">
            <p className="text-vanta-white text-sm font-medium">Upload MP3</p>
            <label className="flex flex-col gap-1">
              <span className="text-vanta-smoke text-xs font-mono uppercase tracking-widest">
                Title
              </span>
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                disabled={disableActions}
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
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
                className="px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm"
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
                className="w-28 px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm font-mono"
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
            <div className="flex flex-col gap-2 pt-2 border-t border-vanta-steel">
              <p className="text-vanta-smoke text-xs">
                Selected: <span className="text-vanta-white">{selectedTrack.title}</span>
                {selectedTrack.bpm != null && (
                  <span className="font-mono text-vanta-ash"> · {selectedTrack.bpm} BPM</span>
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
    <div className="flex items-center gap-2 border border-vanta-steel rounded-sm px-2 py-2 bg-vanta-charcoal/50">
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
