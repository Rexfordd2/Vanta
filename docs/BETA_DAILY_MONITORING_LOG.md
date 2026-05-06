# Tiny Beta — Daily Monitoring Log

- **Staging:** https://vanta-beta.vercel.app  
- **How to use:** Append **one dated section per operator day**. Copy the template block below under a new `## YYYY-MM-DD` heading.

**Last updated:** 2026-05-04  

---

## Log template (copy per day)

```markdown
### YYYY-MM-DD — Operator initials: ___

| Field | Notes |
|-------|-------|
| **Invited users** | (coach + athlete emails / count only — never paste secrets) |
| **Successful logins** | Approx count or “none / low / typical” |
| **Failed logins** | Spike? OTP expiry? Patterns? |
| **Upload failures** | rep-videos or other uploads; user IDs summarized |
| **Music Bank failures** | Manual track / bank UI errors |
| **Spotify failures** | OAuth, import errors |
| **Metronome failures** | Playback, BPM, save attempts |
| **Just Lift failures** | Cards blank, scoring errors |
| **Coach review failures** | `/coach/review/*` load / print/export |
| **RLS / privacy concerns** | Any bleed suspicion — **immediate stop** |
| **Vercel errors** | Routes, 500s |
| **Supabase errors** | Auth DB storage — policy denials spikes |
| **Action items** | Tickets, revert discussion, cohort pause? |

Daily commands reference: `docs/BETA_MONITORING_CHECKLIST.md`  
Stop conditions reference: `docs/BETA_OPERATOR_SUMMARY.md`
```

---

## 2026-05-04 — Baseline placeholder

(No cohort activity logged until invites send.)
