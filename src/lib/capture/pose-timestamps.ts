/** Shared timestamp helpers for pose sampling (no MediaPipe dependency). */

export function areTimestampsMonotonic(timestampsMs: readonly number[]): boolean {
  for (let i = 1; i < timestampsMs.length; i++) {
    if (!(timestampsMs[i]! > timestampsMs[i - 1]!)) return false;
  }
  return true;
}

/** Build bounded uniform sample timestamps inside [0, duration], avoiding the final undecodable edge. */
export function buildBoundedSampleTimestampsMs(
  durationSec: number,
  sampleCount: number
): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || sampleCount <= 0) {
    return [];
  }
  const endPadSec = Math.min(1 / 30, durationSec * 0.02);
  const usableSec = Math.max(durationSec - endPadSec, 0);
  const durationMsEff = usableSec * 1000;
  const denom = Math.max(sampleCount - 1, 1);
  const out: number[] = [];
  let last = -1;
  for (let i = 0; i < sampleCount; i++) {
    let ts = usableSec <= 0.05 ? 0 : Math.round((durationMsEff * i) / denom);
    if (ts <= last) ts = last + 1;
    last = ts;
    out.push(ts);
  }
  return out;
}
