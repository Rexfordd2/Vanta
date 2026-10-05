#!/usr/bin/env bash
set -euo pipefail

unset VERCEL_ENV VERCEL VERCEL_URL VERCEL_BRANCH_URL VERCEL_PROJECT_PRODUCTION_URL VERCEL_PROJECT_NAME
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export NODE_ENV=test

npx vitest run \
  src/tests/joint-map-phase-segmentation.test.ts \
  src/tests/joint-map-evidence-graph.test.ts \
  src/tests/joint-map-processing-plan.test.ts \
  src/tests/joint-map-temporal-features.test.ts \
  src/tests/joint-map-observability.test.ts \
  src/tests/production-adapter.test.ts \
  src/tests/first-step-acceleration.test.ts \
  src/tests/sprint-mechanics.test.ts \
  src/tests/basic-jump-takeoff.test.ts \
  src/tests/landing-mechanics.test.ts

unset NODE_ENV
npm run build
