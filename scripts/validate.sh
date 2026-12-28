#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/test-package.sh
BUILD_DIR="${TMPDIR:-/tmp}/swiftuiintelligence-demo-build"
xcodebuild -project Example/SwiftUIIntelligenceDemo.xcodeproj -scheme SwiftUIIntelligenceDemo \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$BUILD_DIR" \
  CODE_SIGNING_ALLOWED=NO build
