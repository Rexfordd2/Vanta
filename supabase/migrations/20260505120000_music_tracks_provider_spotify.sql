-- Allow Spotify as a metadata-only Music Bank provider (no schema rebuild).

alter table public.music_tracks
  drop constraint if exists music_tracks_provider_check;

alter table public.music_tracks
  add constraint music_tracks_provider_check check (
    provider in (
      'manual',
      'soundcloud',
      'spotify',
      'uploaded_mp3',
      'royalty_free',
      'ai_generated',
      'app_preset'
    )
  );
