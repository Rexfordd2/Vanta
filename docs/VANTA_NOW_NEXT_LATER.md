# Vanta — Now / Next / Later

> Sequencing companion to `docs/VANTA_V1_SCOPE.md`.  
> **Now** = freeze and ship against the V1 contract. **Next** = verify and harden without expanding wedge. **Later** = deferred Velox-era ambition.

---

## Now (V1 freeze)

- Treat `docs/VANTA_V1_SCOPE.md` as the production contract.
- Keep product story coach-first, football speed-power, four movements, upload-first.
- Keep demo mode off in production deploys.
- Keep manual review fallback on for low-confidence reps.
- Keep game mode / Just Lift / Music Bank from owning the primary athlete workflow when flags are off.
- Refuse copy and claims that imply:
  - universal athleticism scores
  - global leaderboards / social feed
  - wellness-tracker positioning
  - automatic AI video analysis without pose observations + valid result
- Document remaining code↔contract gaps (e.g. live capture present in UI while contract says default-off) without expanding scope in this phase.

### Operator checklist (Now)

1. `NEXT_PUBLIC_DEMO_MODE=false` on deploy  
2. Upload path is the supported athlete capture story  
3. Coach review + override available  
4. Marketing / README match V1 scope docs  

---

## Next (verification & hardening)

Authorized only after V1 contract freeze; still **no wedge expansion**:

| Item | Intent |
|------|--------|
| Live camera verification | Separate QA pass; only then consider default-on or marketed live capture |
| Pose + pipeline honesty | Ensure product UI never claims full AI analysis without observations |
| Closed-beta preflight green | `preflight:repo` then `preflight:closed-beta` on canonical host |
| Migration / env doc sync | Align README / ship checklists with full migration + env inventory |
| Subordinate game surfaces | Confirm Just Lift / Music Bank / metronome remain optional and clearly secondary |
| Personal vs global boards | Keep any in-mode score history personal; never promote global leaderboard nav |

---

## Later (deferred)

From `docs/VELOX_TO_VANTA_DECISIONS.md` — not scheduled until V1 is stable and intentionally expanded:

- Global leaderboards  
- Social feed  
- Broad consumer wellness  
- Unrestricted exercise catalog  
- Full gamified fitness platform as primary product  
- Community identity system  
- Phase-2+ movements (COD, hip hinge, broad jump, resisted acceleration, reactive start) per constitution  

---

## Explicit non-goals for Now and Next

- Coach replacement  
- Fake precision / unsourced body-type claims  
- Seeded analysis in production mode  
- Universal athleticism score surfaces  

---

*If a request is not in **Now** or **Next**, treat it as **Later** or rejected until product leadership reopens scope.*
