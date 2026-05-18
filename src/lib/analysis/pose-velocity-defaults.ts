/**
 * Heuristic meters-per-normalized-vertical-unit for barcode-style velocity estimates
 * from 2D pose (see `extractKeypointVelocityMetrics`). Assumes framing where the full
 * body occupies a large portion of frame height (~1 normalized unit hip–head travel).
 *
 * Tune per sport / camera guideline; avoids persisting noisy raw landmark arrays.
 */
export const POSE_VELOCITY_DEFAULT_SCALE_METERS_PER_UNIT = 1.75;
