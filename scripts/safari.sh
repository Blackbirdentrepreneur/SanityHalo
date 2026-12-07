#!/bin/sh
# Build Halo for Safari and create the Xcode project in safari/ (macOS and iOS apps).
# Needs Xcode (the full app, not only the Command Line Tools) and Bun.
# Run once: sh scripts/safari.sh. After that, `bun run build:safari` and Run in Xcode pick up changes,
# because the project points at dist-safari/ instead of copying it.
set -e
cd "$(dirname "$0")/.."
bun scripts/build.ts --safari
if [ -d safari ]; then
  echo "safari/ already exists. Open safari/Sanity Halo/Sanity Halo.xcodeproj in Xcode."
  exit 0
fi
xcrun safari-web-extension-converter dist-safari \
  --project-location safari \
  --app-name "Sanity Halo" \
  --bundle-identifier com.sanityquery.halo \
  --swift \
  --no-open \
  --no-prompt
echo "Done. Open safari/Sanity Halo/Sanity Halo.xcodeproj in Xcode."
