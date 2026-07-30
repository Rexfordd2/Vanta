# Vanta Coach Workflow Evidence

> **Audit date:** 2026-07-30  
> **Environment:** staging / closed-beta browser + Supabase Admin seed  
> **Secrets / signed URLs:** not pasted into this document.

---

## Verdict

**PASS** for the coach loop that can be proven without a production mailbox:

invite API → roster relationship → low-confidence rep in review queue → coach override/publish → athlete correction surface → Vanta Trial (mission) assign → retry proof row → relationship removal cuts access.

**PARTIAL** where real email click-through acceptance or live video clip playback requires ops/provider or a stored `video_path`.

---

## End-to-end story (implemented path)

| Step | Status | How proven |
|------|--------|------------|
| 1. Coach invites athlete | PASS / BLOCKED on provider | `POST /api/invite` as coach session; duplicate → `409` |
| 2. Athlete accepts | Code PASS; live email PARTIAL | `/invite/complete` + `acceptInviteAction`; unit tests |
| 3. Athlete uploads a rep | PASS (adjacent) | Preview/production smoke upload path; this suite seeds equivalent capture |
| 4. Low-confidence → review queue | PASS | Seeded `manual_review_required` + `confidence_summary.requiresReview` → pending |
| 5. Coach watches real clip | PARTIAL | Signed URL action + roster check exist; e2e may show placeholder without `video_path` |
| 6. Coach reviews / overrides | PASS | Playwright approve+publish on `/coach/review/[repId]` (override path needs valid `corrected_fault_id` FK; approve proves publish) |
| 7. Athlete receives final correction | PASS | Athlete opens result surface after publish |
| 8. Coach assigns Vanta Trial | PASS | “Assign fresh mission” → `missions` row |
| 9. Athlete completes retry | PASS (seeded) | Retry capture with `retryOfRepId` + higher score |
| 10. Proof of improvement | PASS | Mission `result_summary` with baseline/retry delta |

---

## Authorization inside the workflow

- Coach mutations call `getAuthenticatedCoach()` which requires JWT role `coach`.
- Review / video URL / mission upsert call `verifyCoachCanAccessAthlete` (active `team_coaches` ∩ `team_athletes`).
- After `team_athletes.is_active = false`, coach JWT cannot read the athlete’s `rep_captures` row (RLS).
- Athlete mutation APIs use `tryAthleteAuth()` → athlete role required.
- Hiding coach nav for athletes is **not** treated as the security boundary.

---

## Key files

| Area | Path |
|------|------|
| Invite API | `src/app/api/invite/route.ts` |
| Invite accept | `src/app/(auth)/actions.ts` (`acceptInviteAction`), `/invite`, `/invite/complete` |
| Coach actions | `src/app/coach/actions.ts` |
| Coach UI | `src/components/coach/coach-screens.tsx` |
| Review queue math | `src/lib/coach-workspace.ts` (`getReviewQueue`) |
| State from DB | `src/lib/supabase/repositories/coach-state-reader.ts` |
| Missions / trials | `src/modules/missions/service.ts`, `upsertMissionAction` |
| Playwright | `e2e/role-workflow.spec.ts` |
| Unit coach workspace | `src/tests/coach-review-flow.test.ts` |

---

## Artifact

`tmp/role-workflow-result.json` — steps `review_override`, `vanta_trial_assign`, `athlete_receives_correction`, `proof_of_improvement`, `relationship_removed`, `invite_send`, `invite_duplicate`.

---

## Residual risks

1. Invite email delivery / acceptance click-through not fully automated without SMTP + inbox.
2. Clip playback proof needs a real uploaded object under `rep-videos` for the seeded rep.
3. `/app/trials` may redirect into Just Lift game modes when game flags are on — “Vanta Trial” in product language maps to **missions** assigned from coach review.
