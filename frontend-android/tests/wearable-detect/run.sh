#!/usr/bin/env bash
# "No wearable found" detection + notice gating.
# Usage: bash tests/wearable-detect/run.sh   (from the frontend directory)
set -euo pipefail
cd "$(dirname "$0")/../.."
D=tests/wearable-detect
npx esbuild src/lib/wearable-detect.ts --bundle --platform=node --format=cjs \
  --outfile="$D/bundle.cjs" \
  --alias:@/src/utils/storage="$PWD/tests/health-connect-android/stubs/storage.js" >/dev/null
node "$D/test.cjs"
rm -f "$D/bundle.cjs"
