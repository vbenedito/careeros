#!/usr/bin/env bash
# Builds the dashboard and the development extension against the running local Supabase stack,
# starts one dashboard server, and runs both integration suites against it (dashboard HTTP tests,
# then real-Chromium extension tests), then the E2E journeys (TEST §2). Used by CI (backend job); works locally with Docker running
# and Playwright's Chromium installed.
set -euo pipefail
eval "$(pnpm exec supabase status -o env | grep -E '^[A-Z_]+=')"

export SITE_URL=http://localhost:3000
export NEXT_PUBLIC_SUPABASE_URL=$API_URL
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY
export SUPABASE_SECRET_KEY=$SECRET_KEY
# The development extension build (pinned ID, apps/extension/manifest.config.ts).
export NEXT_PUBLIC_EXTENSION_ID=jfklbpedlpkginmdfckogdgaggmdmkbk
export NEXT_TELEMETRY_DISABLED=1
# ENV-05c, PRB-23 (#242): the dashboard hides features that need a newer extension than the store's. The suites
# test them against the extension built here, so the "store version" is this package's version.
EXTENSION_STORE_VERSION=$(node -p "require('./apps/extension/package.json').version")
export EXTENSION_STORE_VERSION
# ADM-08, acceptance 4: a random canary in place of the ledger token; it must appear nowhere in the
# build, the HTML or the log. TEST-01 (#232): /admin's GitHub reads go to a local stub with invented
# data (scripts/ci/github-stub.ts), which accepts only this token. The switch is read by the
# server started below only, and ignored on Vercel (githubApiBase in apps/web/lib/env.ts).
OPS_LEDGER_TOKEN=canary_$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
export OPS_LEDGER_TOKEN
# RDS-51: a second canary for the posts write token; the stub accepts it for writes (and reads).
OPS_POSTS_WRITE_TOKEN=canary_w_$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
export OPS_POSTS_WRITE_TOKEN
# DGN-37: a canary for the key of each AI provider. AI_ENABLED stays unset, so nothing is ever called.
ANTHROPIC_API_KEY=canary_ai_$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
export ANTHROPIC_API_KEY
OPENAI_API_KEY=canary_ao_$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
export OPENAI_API_KEY
unset AI_ENABLED AI_MODEL
export CI=true # githubApiBase and leetcodeGraphqlUrl also require it
# DGN-07: the LeetCode import is on, and its calls go to the fake server that the integration test
# itself runs on this port (apps/web/tests/integration/leetcode.int.test.ts). Never leetcode.com.
export LEETCODE_IMPORT_ENABLED=true
# DGN-56: the Diagnosis screens and routes are on for the build and both servers.
export DIAGNOSIS_ENABLED=true
export LEETCODE_GRAPHQL_STUB=http://127.0.0.1:4011
export OPS_GITHUB_API_STUB=http://127.0.0.1:4010

pnpm --filter @careeros/web build
VITE_SUPABASE_URL=$API_URL VITE_SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY \
  pnpm --filter @careeros/extension build

node scripts/ci/github-stub.ts 4010 > github-stub.log 2>&1 &
stub=$!
pnpm --filter @careeros/web start -p 3000 > web-integration-server.log 2>&1 &
server=$!
# DGN-12: a second server of the same build with the import turned off.
SITE_URL=http://localhost:3001 LEETCODE_IMPORT_ENABLED= \
  pnpm --filter @careeros/web start -p 3001 > web-import-off-server.log 2>&1 &
off=$!
# DGN-56: a third server of the same build with the Diagnosis release switch off.
SITE_URL=http://localhost:3002 DIAGNOSIS_ENABLED= \
  pnpm --filter @careeros/web start -p 3002 > web-diagnosis-off-server.log 2>&1 &
hidden=$!
trap 'kill $server $off $hidden $stub 2>/dev/null || true' EXIT
scripts/ci/wait-for-server.sh http://127.0.0.1:4010/health "$stub" github-stub.log
# Fails the run (with the server log) when the server never answers or dies; no test runs then.
scripts/ci/wait-for-server.sh http://localhost:3000/sign-in "$server" web-integration-server.log
scripts/ci/wait-for-server.sh http://localhost:3001/sign-in "$off" web-import-off-server.log
scripts/ci/wait-for-server.sh http://localhost:3002/sign-in "$hidden" web-diagnosis-off-server.log

export DASHBOARD_DIAGNOSIS_OFF_URL=http://localhost:3002
export DASHBOARD_IMPORT_OFF_URL=http://localhost:3001
export DASHBOARD_URL=$SITE_URL API_URL PUBLISHABLE_KEY SECRET_KEY DB_CONTAINER=supabase_db_careeros
pnpm --filter @careeros/web test:integration
# RDS-55: the check also covers the write routes' log lines (one per request) and the stub's log.
# Canary check, run after the dashboard tests and again after the E2E run (which renders /admin in a browser).
# A missing build or an empty log must fail, not pass as "no leak" (grep exit 2 = error).
check_canary() {
  test -d apps/web/.next && test -s web-integration-server.log || {
    echo "Canary check: apps/web/.next or the server log is missing" >&2
    return 1
  }
  local rc name
  for name in OPS_LEDGER_TOKEN OPS_POSTS_WRITE_TOKEN ANTHROPIC_API_KEY OPENAI_API_KEY; do
    rc=0
    grep -rqF -- "${!name}" apps/web/.next web-integration-server.log web-import-off-server.log \
      web-diagnosis-off-server.log github-stub.log || rc=$?
    if [ "$rc" -gt 1 ]; then
      echo "Canary check: grep failed (exit $rc)" >&2
      return 1
    fi
    if [ "$rc" -eq 0 ]; then
      echo "$name canary found in the build output or the server log" >&2
      return 1
    fi
  done
  # DGN-43, acceptance 13: no server log holds a LeetCode username (every one of the integration test
  # starts with zzlc_). The matching lines are not printed.
  test -s web-import-off-server.log || {
    echo "Canary check: the import-off server log is missing" >&2
    return 1
  }
  test -s web-diagnosis-off-server.log || {
    echo "Canary check: the diagnosis-off server log is missing" >&2
    return 1
  }
  rc=0
  grep -qF -- zzlc_ web-integration-server.log web-import-off-server.log \
    web-diagnosis-off-server.log || rc=$?
  if [ "$rc" -ne 1 ]; then
    echo "A LeetCode username is in a server log, or the check failed (exit $rc)" >&2
    return 1
  fi
  # DGN-37: the browser bundles do not even name the AI keys.
  rc=0
  grep -rqE -- '(ANTHROPIC|OPENAI)_API_KEY' apps/web/.next/static || rc=$?
  if [ "$rc" -ne 1 ]; then
    echo "An AI key is named in the client bundle, or the check failed (exit $rc)" >&2
    return 1
  fi
}
check_canary
pnpm --filter @careeros/extension test:integration
pnpm --filter @careeros/extension test:e2e
check_canary
