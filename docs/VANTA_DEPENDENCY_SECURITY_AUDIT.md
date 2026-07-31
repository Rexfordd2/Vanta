# Vanta Dependency Security Audit

> **Phase:** Playback + dependency hardening (`fix/vanta-playback-security-hardening`)  
> **Owner:** Principal engineering / beta security  
> **Review date:** 2026-08-14  
> **Allowlist file:** `docs/VANTA_DEPENDENCY_SECURITY_ACCEPTED.json`  
> **Gate:** `npm run audit:deps` fails on undocumented high/critical findings

---

## 1. Policy

| Class | Gate |
|-------|------|
| Production-runtime, remotely exploitable high/critical with a reachable Vanta path | **Blocking** |
| Development-only (eslint, vitest tooling) | May accept with compensating controls |
| Production transitive with no reachable exploit path + no safe patch | May accept with owner, review date, compensating controls |
| Safe patch / override available | Must remediate |

Rules:

- Never run `npm audit fix --force`.
- Do not upgrade Next.js / React / Supabase / MediaPipe majors without a separate migration phase.
- Preserve Node 20 CI and Vercel compatibility.
- `audit:deps` must match this document’s allowlist.

---

## 2. Initial findings (before remediation)

`npm run audit:deps` reported **12 high** advisories (0 critical):

| Advisory | Package | Installed | Path | Runtime/Dev | Reachable in Vanta? | Fix | Initial decision |
|----------|---------|-----------|------|-------------|---------------------|-----|------------------|
| GHSA-mh99-v99m-4gvg | brace-expansion | 1.1.18 | eslint → minimatch → brace-expansion | Dev | No attacker-controlled glob expand in prod | Pin 1.1.18 (patched backport) | Accept residual npm false-range |
| (transitive) | minimatch / eslint* | various | eslint-config-next | Dev | Lint-time only | Parent stays on eslint 9 | Accept |
| GHSA-qx2v-qp2m-jg93 (+ map advisories) | postcss | 8.4.31 (nested under next) | next → postcss | Build/runtime CSS pipeline | Vanta does not stringify attacker CSS into HTML | Override → ^8.5.18 | Remediate |
| GHSA-f88m-g3jw-g9cj | sharp | 0.34.5 | next optionalDependency | Prod image opt | No untrusted image decode via sharp; athlete video is not processed by sharp | sharp@0.35 breaks Vercel nft tracing on Next 15 | Accept + defer |

---

## 3. Remediation performed

1. **postcss** — `package.json` `overrides.postcss: ^8.5.18` and direct `devDependencies.postcss` bumped so Next’s nested 8.4.31 resolves to a patched release.
2. **brace-expansion** — `overrides.brace-expansion: 1.1.18` (contains CVE-2026-14257 backport; npm advisory DB still lists `<=5.0.7` broadly).
3. **sharp** — **not** overridden to 0.35.x. Evidence: Next.js/Vercel file-tracing fails to emit libvips shared libraries for sharp ≥0.35 (`ERR_DLOPEN_FAILED`), which would 500 image routes. Deferred to a Next.js release that re-vendors fixed `@vercel/nft`.

---

## 4. Remaining accepted risk

### GHSA-mh99-v99m-4gvg — brace-expansion / minimatch / eslint chain

| Field | Value |
|-------|--------|
| Advisory | GHSA-mh99-v99m-4gvg (CVE-2026-14257) |
| Affected packages | brace-expansion (reported), minimatch, eslint, eslint-config-next, eslint plugins |
| Installed brace-expansion | **1.1.18** (patched v1 line per upstream advisory notes) |
| Dependency path | Root eslint@9 → minimatch@3 → brace-expansion |
| Scope | **Development-only** (lint scripts, CI). Not shipped in the Vercel serverless/browser production bundle for athlete runtime. |
| Vanta exposure | Production request handlers do not pass attacker input to `minimatch`/`brace-expansion`. ESLint runs on trusted repo source in CI/dev. |
| Exploit prerequisites | Attacker must cause brace expansion on untrusted patterns inside a Node process that loads vulnerable minimatch — not present on Vanta’s production HTTP path. |
| Compensating controls | Closed-beta auth; no public lint endpoint; CI uses fixed lockfile; override pins 1.1.18. |
| Available fix | Upstream patched 1.1.17+/2.1.3+/5.0.8+. Forced `eslint@4` via `npm audit fix --force` is rejected. |
| Why deferred | npm audit still over-reports the family; forcing eslint majors would break `eslint-config-next@15`. |
| Owner | Beta security owner |
| Review date | 2026-08-14 |
| Release impact | Does **not** block controlled invite-only beta. Does not alone authorize unrestricted public production. |

### GHSA-f88m-g3jw-g9cj — sharp / Next.js

| Field | Value |
|-------|--------|
| Advisory | GHSA-f88m-g3jw-g9cj |
| Affected package | sharp &lt; 0.35.0 (libvips CVEs) |
| Installed | sharp@0.34.5 via next@15.5.22 optionalDependency |
| Scope | Production **optional** native dependency used by Next image optimization |
| Vanta exposure | Vanta athlete media is **private video** via Supabase Storage signed URLs, not decoded by sharp. App does not accept arbitrary user-uploaded images into `next/image` remote optimization from the open internet. Spotify thumbnails use plain `<img>`, not sharp. |
| Exploit prerequisites | Attacker-controlled image bytes processed by sharp/libvips (GIF/TIFF/VIPS loaders). That path is not how Vanta stores or serves athlete captures. |
| Compensating controls | Auth + RLS on storage; no public image upload → sharp pipeline; invite-only beta; disable unused remote image patterns. |
| Available fix | sharp ≥0.35.0 — **unsafe on current Next 15 / Vercel nft** (libvips `.so` not traced → runtime 500). Next 16 major deferred. |
| Why deferred | Compatibility breakage outweighs residual risk given unreachable sharp decode of athlete video. Track Next release that supports sharp 0.35 tracing. |
| Owner | Beta security owner |
| Review date | 2026-08-14 |
| Release impact | Documented accepted risk for controlled beta. Remains a **P1** before unrestricted public production if image optimization expands. |

### next (inherited postcss — remediated)

Nested postcss under next is forced to ≥8.5.18 via overrides. If `npm audit` still attributes postcss to `next`, re-check `npm ls postcss`. Residual `next` high severity after postcss fix is expected to be the **sharp** advisory only (accepted above).

---

## 5. Production vs development summary

| Bucket | Count (post-remediation target) |
|--------|----------------------------------|
| Production critical reachable | **0** |
| Production high reachable (athlete video / auth / MediaPipe) | **0** |
| Production high accepted (sharp optional, unreachable decode) | **1** (GHSA-f88m) |
| Development-only high (eslint/minimatch family) | accepted under allowlist |
| Documented accepted risks | see allowlist JSON |

---

## 6. Public-release note

Controlled invite-only beta may proceed with the accepted items above.

**Unrestricted public production remains prohibited** until:

1. sharp is upgraded on a Next/Vercel stack that correctly traces libvips, **or** sharp is removed/disabled with Image Optimization off and re-audited; and  
2. eslint/brace-expansion advisory noise is cleared or permanently allowlisted with the same exposure analysis; and  
3. playback authorization + pose regression gates continue to PASS.

---

## 7. Verification commands

```bash
npm ci
npm run audit:deps
npm audit --omit=dev
npm audit
npm ls postcss
npm ls brace-expansion
npm ls sharp
```
