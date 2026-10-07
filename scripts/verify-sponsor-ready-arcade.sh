#!/usr/bin/env bash
set -euo pipefail

unset VERCEL_ENV VERCEL VERCEL_URL VERCEL_BRANCH_URL VERCEL_PROJECT_PRODUCTION_URL VERCEL_PROJECT_NAME
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export NODE_ENV=test

npm run test

unset NODE_ENV
npm run build
