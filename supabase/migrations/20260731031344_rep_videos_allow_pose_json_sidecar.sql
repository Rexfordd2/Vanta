-- Allow MediaPipe pose JSON sidecars next to rep videos in private storage.
-- Client uploads `{videoPath}.pose.json` with content-type application/json.
-- Without this, Storage rejects the sidecar and scoring runs with zero landmarks.

update storage.buckets
set allowed_mime_types = array[
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/json'
]
where id = 'rep-videos';
