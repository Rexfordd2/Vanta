# Vanta MVP Build Plan

## Current-state findings

- The core Supabase-backed athlete flow already exists end-to-end: session creation, two-phase capture creation/upload, analysis persistence, processing status polling, result retrieval, and history-like summaries.
- Coach review/publish already exists with role-aware reads, pending queue, override/approve actions, and persisted `coach_reviews` plus publish state updates.
- Route gating is implemented in `src/middleware.ts` and works when demo mode is off; demo mode currently bypasses all auth and can hide launch risks.
- The analysis path is currently a deterministic rule-engine + confidence fallback (`production-hybrid-v1` / `vanta-rule-engine`), not a full CV model. This must be communicated clearly.
- Billing is staged behind readiness checks, but some UX still needs explicit “beta/staged” messaging to avoid implying universally live checkout.
- Existing movement IDs are phase-1 sports movements. Adding MVP exercise taxonomy should be done as additive metadata without breaking current movement/scoring contracts.

## Delivery strategy

1. Stabilize **Phase 0** and **MVP 1** on existing architecture.
2. Add extensible data contracts for MVP 2–5 without overbuilding UI/logic before MVP 1 is robust.
3. Keep schema changes minimal and backward-compatible, preferring JSON metadata columns where safe.
4. Expand tests around deterministic scoring/feedback/upload/gating and add at least one integration smoke path.

## Implementation phases

### Phase 0 — Beta safety and demo hardening

- Add a global/demo-surface warning banner when `NEXT_PUBLIC_DEMO_MODE=true`.
- Extend readiness and launch status payloads with explicit:
  - demo mode status,
  - auth gating status,
  - storage config status,
  - analysis provider status,
  - billing status (staged vs ready).
- Ensure all production-mode protected route behavior remains strict for `/app`, `/coach`, `/internal/*`.
- Tighten staged billing UX copy to “Join Beta / Request Access” when checkout is not truly launch-ready.

### MVP 1 — Core performance analyzer

#### 1) Auth and role routing
- Verify and harden login/signup/logout/reset/invite states and role home redirects.
- Add missing user-facing error/success states where failures are currently generic.

#### 2) Upload + capture metadata
- Keep existing two-phase upload pipeline.
- Add explicit upload status transitions and retry UX where needed.
- Persist standardized capture metadata in `upload_metadata` and `rep_analyses.raw_output` (non-breaking).

#### 3) Exercise type layer (additive)
- Introduce an MVP exercise taxonomy and selector in athlete capture.
- Persist selected exercise type as metadata while preserving current `movement_id` scoring compatibility.
- Surface exercise type in result/history/coach contexts.

#### 4) Analysis provider abstraction
- Add `src/lib/analysis/*` provider abstraction that wraps existing orchestrator output.
- Normalize structured movement output payload:
  - keypoints/frames (when present),
  - derived joint metrics,
  - phase markers (best-effort),
  - analysis source label (`rule_engine`, `heuristic`, `demo`).

#### 5) Feedback + movement scoring
- Add rule-based feedback engine (`form-rules`, `feedback-engine`) keyed by exercise type.
- Add deterministic movement score model (`movement-score`) with category sub-scores and labels.
- Persist these artifacts in analysis raw payloads and expose in UI.

#### 6) Dashboard, history, sharing
- Upgrade athlete dashboard with latest score, trend, recent uploads, top issue, weekly count, and quick actions.
- Upgrade progress/history with real filters (exercise/date/score) and trend chart on persisted data.
- Add share card component + “Copy summary” action; keep privacy-safe defaults (no public video links by default).

### MVP 2 — Velocity + load foundations (post-MVP1 stable)

- Add optional load/bodyweight metadata fields.
- Add velocity/tracking provider interface with explicit `tracking_source`.
- Calculate and persist velocity/fatigue metrics only when confidence is sufficient.
- Show velocity chart and intensity feedback with low-confidence guardrails.

### MVP 3 — AI coach foundations

- Add `coach-note-generator` abstraction for concise non-medical guidance.
- Add issue→drill correction mapping and progression/regression recommendations.
- Add weekly insights generator from persisted athlete data.

### MVP 4 — Coach dashboard extensions

- Add explicit invite-athlete UX wired to existing `/api/invite`.
- Add athlete status signaling (invited/active/pending review/inactive) using existing roster + rep state.
- Extend review surfaces with timestamped comments and report export hooks.

### MVP 5 — Gamified layer (after MVP1/2 stable)

- Add isolated challenge routes/data model (`challenge_attempts`) without interfering with core analyzer.
- Build rhythm/challenge scoring with privacy-safe leaderboard scopes.

## Schema and migration policy

- First pass: prefer additive JSON payloads in existing columns (`upload_metadata`, `raw_output`, `score_breakdown`, `confidence_summary`) to avoid breaking existing flows.
- Add SQL migrations only where relational querying is required (e.g., dedicated challenge attempts / weekly insights tables).
- Keep RLS-safe patterns and avoid destructive changes to current tables.

## Validation and release gate

- Run `npm run type-check`, `npm run test`, `npm run build`.
- Add/expand tests for movement score, feedback rules, upload validation, analysis persistence, role gating, coach review flow, progress query, share rendering, and velocity/weekly insights where implemented.
- Closed beta ready only if:
  - build passes,
  - tests pass (or failures are isolated + explained),
  - production-mode gating is enforced,
  - demo mode is visibly marked and separated,
  - MVP 1 athlete flow works end-to-end on real Supabase path.
