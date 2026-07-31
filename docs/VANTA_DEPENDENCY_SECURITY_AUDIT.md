# Vanta Dependency Security Audit

> **Phase:** Release environment + image-processing closure (`fix/vanta-release-environment-security`)  
> **Owner:** Principal release-security engineer / beta security  
> **Review date:** 2026-08-31  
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

**Explicit acceptance rule:** A high-severity audit finding may be accepted only when the vulnerable runtime path is proven unreachable or disabled **and** the decision has a review owner and expiration/review date.

Rules:

- Never run `npm audit fix --force`.
- Do not upgrade Next.js / React / Supabase / MediaPipe majors without a separate migration phase.
- Preserve Node 20 CI and Vercel compatibility.
- `audit:deps` must match this document’s allowlist.
- Do **not** group runtime Sharp risk with ESLint development tooling.

---

## 2. Initial findings (pre–image-closure baseline)

`npm run audit:deps` reported high advisories across:

| Advisory | Package | Installed | Path | Runtime/Dev | Reachable in Vanta? | Fix | Decision |
|----------|---------|-----------|------|-------------|---------------------|-----|----------|
| GHSA-mh99-v99m-4gvg | brace-expansion | 1.1.18 | eslint → minimatch → brace-expansion | Dev | No attacker-controlled glob expand in prod | Pin 1.1.18 (patched backport) | Accept residual npm false-range |
| (transitive) | minimatch / eslint* | various | eslint-config-next | Dev | Lint-time only | Parent stays on eslint 9 | Accept |
| GHSA-qx2v-qp2m-jg93 (+ map advisories) | postcss | 8.4.31 (nested under next) | next → postcss | Build/runtime CSS pipeline | Vanta does not stringify attacker CSS into HTML | Override → ^8.5.18 | Remediate |
| GHSA-f88m-g3jw-g9cj | sharp | 0.34.5 | next optionalDependency | Prod image opt (when enabled) | See §4 — **optimizer disabled (Option A)** | sharp@0.35 breaks Vercel nft tracing on Next 15 | Accept + path removed |

---

## 3. Remediation performed

1. **postcss** — `package.json` `overrides.postcss: ^8.5.18` and direct `devDependencies.postcss` bumped so Next’s nested 8.4.31 resolves to a patched release.
2. **brace-expansion** — `overrides.brace-expansion: 1.1.18` (contains CVE-2026-14257 backport; npm advisory DB still lists `<=5.0.7` broadly).
3. **sharp / Next image optimization (Option A)** — set `images.unoptimized: true` with empty `remotePatterns`, `dangerouslyAllowSVG: false`, and attachment CSP for any residual SVG handling. No direct `sharp` dependency. No `next/image` usage in `src/`. Forced `sharp@0.35` remains rejected (Vercel/Next 15 file-tracing / `ERR_DLOPEN_FAILED`).

---

## 4. Sharp advisory disposition (GHSA-f88m-g3jw-g9cj)

| Field | Value |
|-------|--------|
| Advisory | **GHSA-f88m-g3jw-g9cj** (sharp &lt; 0.35.0 / libvips) |
| Installed version | **sharp@0.34.5** |
| Dependency path | `next@15.5.22` → optionalDependency `sharp@0.34.5` |
| Direct or transitive | **Transitive only** (not in root `dependencies` / `devDependencies`) |
| Vercel build presence | May be installed during `next build` as Next optional native dep |
| Vercel server runtime presence | Package may remain in the function trace graph; **image optimization decode path disabled** via `images.unoptimized: true` |
| Browser presence | **No** — no client `import "sharp"`; not bundled to browser |
| Vulnerable function | libvips loaders / Sharp decode of attacker-controlled image bytes (GIF/TIFF/VIPS family per advisory) |
| Vanta input reachability | **Unreachable.** No `next/image` / `getImageProps` / `ImageResponse` usage. Athlete media is private **video** via Supabase signed URLs, not Sharp. Thumbnails are Storage objects, not routed through `/_next/image`. Spotify artwork uses plain `<img>`. |
| Optimizer route status | **Disabled** (`images.unoptimized: true`). `/_next/image` is not a meaningful Sharp processing surface. |
| Attacker prerequisites | Would require Next image optimization to fetch/decode attacker-controlled bytes. That path is off; remotePatterns empty; no user URL → optimizer. |
| Remediation attempted | **Option A** (disable optimizer). **Option B** (sharp ≥0.35 / Next patch) rejected — breaks Vercel nft tracing on Next 15. **Option C** alone (accept while optimizer on) superseded by Option A. |
| Why compatible fixes rejected | `sharp@0.35` → missing traced libvips → runtime 500 on image routes; Next 16 / React major deferred by phase policy. |
| Compensating controls | `images.unoptimized: true`; empty remotePatterns; no dangerouslyAllowSVG; no next/image; analytics/log scrub of media URLs; auth+RLS on Storage; invite-only beta; `npm run audit:deps` allowlist with review date. |
| Owner | Principal release-security / beta security |
| Review date | **2026-08-31** |
| Re-evaluation triggers | Re-enable Next image optimization; add `next/image`; add remotePatterns; upgrade Next major; sharp optional dep removed from Next; new remotely exploitable sharp CVE with a different entrypoint. |
| Release impact | Does **not** block controlled invite-only beta. Does **not** alone authorize unrestricted public production. Residual graph finding remains **accepted unreachable/disabled**. |

---

## 5. Remaining accepted risk

### GHSA-mh99-v99m-4gvg — brace-expansion / minimatch / eslint chain (development-only)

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
| Review date | 2026-08-31 |
| Release impact | Does **not** block controlled invite-only beta. Does not alone authorize unrestricted public production. |

### GHSA-f88m-g3jw-g9cj — sharp / Next.js (production graph; runtime path disabled)

See §4. Accepted only because the vulnerable runtime path is **proven disabled** (`images.unoptimized: true`) with owner + review date.

### next (inherited postcss — remediated)

Nested postcss under next is forced to ≥8.5.18 via overrides. Residual `next` high severity after postcss fix is expected to be the **sharp** advisory only (accepted above as unreachable/disabled).

---

## 6. Production vs development summary

| Bucket | Count (post-remediation target) |
|--------|----------------------------------|
| Production critical reachable | **0** |
| Production high reachable | **0** |
| Production high accepted (sharp optional, optimizer disabled) | **1** (GHSA-f88m) |
| Development-only high (eslint/minimatch family) | accepted under allowlist |
| Documented accepted risks | see allowlist JSON |

---

## 7. Public-release note

Controlled invite-only beta may proceed with the accepted items above.

**Unrestricted public production remains prohibited** until:

1. sharp is upgraded on a Next/Vercel stack that correctly traces libvips, **or** sharp is removed from the install graph entirely and re-audited with Image Optimization remaining off; and  
2. eslint/brace-expansion advisory noise is cleared or permanently allowlisted with the same exposure analysis; and  
3. playback authorization + pose regression gates continue to PASS; and  
4. general Vercel Preview environment scope remains reproducible without one-off secret injection.

---

## 8. Verification commands

```bash
npm ci
npm run audit:deps
npm audit --omit=dev
npm audit
npm ls postcss
npm ls brace-expansion
npm ls sharp
npm run preflight:env -- --mode preview
npm run test -- src/tests/image-security-policy.test.ts src/tests/release-env-preflight.test.ts
```
