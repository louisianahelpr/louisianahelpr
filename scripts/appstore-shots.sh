#!/usr/bin/env bash
# The App Store pictures, start to finish, in one command:
#   bash scripts/appstore-shots.sh
# Builds the app the way the App Store build is built, shoots every raw frame from it with sample data only
# (e2e/happy-path/appstore-screenshots.spec.ts; the live backend is never reached, and the spec proves it), and writes
# the captioned set to fastlane/screenshots/en-US. Look at every picture before uploading it.
# KEEP_BUILD=1 reuses dist/.  Raw frames: e2e-artifacts/appstore (git-ignored).
set -euo pipefail
cd "$(dirname "$0")/.."
export VITE_CAPACITOR_BUILD=1 VITE_TURNSTILE_ENABLED=true
# The public project URL and publishable key, as in playwright.config.ts.
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-https://fncmgoasalhdgfwzhsqa.supabase.co}"
export VITE_SUPABASE_PUBLISHABLE_KEY="${VITE_SUPABASE_PUBLISHABLE_KEY:-sb_publishable_iYs06Xj5G6Q_ezqzrSncTw_J1EiENRP}"
PORT="${HAPPY_PATH_PORT:-4931}"
export HAPPY_PATH_PORT="$PORT" HAPPY_PATH_BASE_URL="http://127.0.0.1:$PORT" RUN_APPSTORE_SHOTS=1
RAW=e2e-artifacts/appstore

if [ -z "${KEEP_BUILD:-}" ] || [ ! -f dist/index.html ]; then npx vite build; fi
rm -rf "$RAW"; mkdir -p "$RAW"
npx vite preview --port "$PORT" --strictPort --host 127.0.0.1 >"$RAW/preview.log" 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -sf -o /dev/null "$HAPPY_PATH_BASE_URL/" && break; sleep 0.5; done
kill -0 "$SERVER" || { cat "$RAW/preview.log"; exit 1; }
npx playwright test --project=happy-path --workers=1 appstore-screenshots "$@"
[ $# -gt 0 ] || node scripts/caption-appstore-screenshots.mjs "$RAW"
