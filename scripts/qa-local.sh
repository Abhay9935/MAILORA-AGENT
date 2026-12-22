#!/usr/bin/env bash
# Local only. Use a fresh isolated Playwright D1 store, never a remote DB.
set -euo pipefail
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false
if [[ -x .venv/bin/python ]]; then
  .venv/bin/python -m pytest -q local-companion
else
  python -m pytest -q local-companion
fi
npm run check
npm test -- --maxWorkers=2
npm run build
node_modules/.bin/wrangler deploy --dry-run
node scripts/qa-background.mjs 8
node scripts/qa-background-providers.mjs
node scripts/qa-companion.mjs
node scripts/pwa-test.mjs
npm run e2e
