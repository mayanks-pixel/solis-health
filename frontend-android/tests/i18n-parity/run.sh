#!/usr/bin/env bash
# Proves every locale carries exactly the English key set.
# Usage: bash tests/i18n-parity/run.sh   (from the frontend directory)
set -euo pipefail
cd "$(dirname "$0")/../.."
npx esbuild tests/i18n-parity/entry.ts --bundle --platform=node --format=cjs \
  --outfile=tests/i18n-parity/bundle.cjs >/dev/null
node tests/i18n-parity/check.cjs
