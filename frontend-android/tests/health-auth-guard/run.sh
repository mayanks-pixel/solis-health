#!/usr/bin/env bash
# Regression test for the Apple Health authorization crash guard.
#
# Build 115 (2026-08-03) died with SIGTRAP inside
# HKHealthStore.requestAuthorization -- an Objective-C exception crossing the
# library's Swift continuation, which no JS try/catch can catch. The guards in
# src/lib/health.ts exist to keep that call away from every automatic path.
# This test pins that behaviour down without a device: health.ts is bundled for
# node with the native layer, storage and AppState stubbed, and the stub can
# simulate a call that never returns (i.e. a process that died inside it).
#
# Usage: bash tests/health-auth-guard/run.sh    (from the frontend directory)
set -euo pipefail
cd "$(dirname "$0")/../.."
D=tests/health-auth-guard
npx esbuild src/lib/health.ts --bundle --platform=node --format=cjs \
  --outfile="$D/health.cjs" \
  --alias:react-native="$PWD/$D/stubs/react-native.js" \
  --alias:expo-constants="$PWD/$D/stubs/expo-constants.js" \
  --alias:@kingstinct/react-native-healthkit="$PWD/$D/stubs/healthkit.js" \
  --alias:@/src/utils/storage="$PWD/$D/stubs/storage.js" \
  --alias:@/src/lib/api="$PWD/$D/stubs/storage.js" \
  --alias:@/src/lib/sleep-aggregate="$PWD/src/lib/sleep-aggregate.ts" \
  --external:expo-* --external:react-native-health-connect >/dev/null
node "$D/test.cjs"
