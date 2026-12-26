#!/usr/bin/env bash
# Android Health Connect sync test -- health.ts bundled for node with a fake
# react-native-health-connect that behaves like the real v3 library (rejects
# "...Record" names, requires initialize(), pages results).
# Usage: bash tests/health-connect-android/run.sh   (from the frontend directory)
set -euo pipefail
cd "$(dirname "$0")/../.."
D=tests/health-connect-android
npx esbuild src/lib/health.ts --bundle --platform=node --format=cjs \
  --outfile="$D/health.cjs" \
  --alias:react-native="$PWD/$D/stubs/react-native.js" \
  --alias:expo-constants="$PWD/$D/stubs/expo-constants.js" \
  --alias:@kingstinct/react-native-healthkit="$PWD/$D/stubs/healthkit.js" \
  --alias:react-native-health-connect="$PWD/$D/stubs/health-connect.js" \
  --alias:@/src/utils/storage="$PWD/$D/stubs/storage.js" \
  --alias:@/src/lib/api="$PWD/$D/stubs/storage.js" \
  --alias:@/src/lib/sleep-aggregate="$PWD/src/lib/sleep-aggregate.ts" \
  --external:expo-* >/dev/null
node "$D/test.cjs"
