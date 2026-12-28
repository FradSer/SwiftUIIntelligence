#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")/.."
# /tmp avoids inherited Finder metadata that can prevent ad-hoc test signing.
BUILD_DIR="${TMPDIR:-/tmp}/swiftuiintelligence-package-build"
export CLANG_MODULE_CACHE_PATH="$BUILD_DIR/ModuleCache"
export SWIFT_MODULECACHE_PATH="$BUILD_DIR/ModuleCache"

# The shared runtime and guide, and the example fixtures, must match their TypeScript sources.
node scripts/bundle.ts --check
node scripts/compile-demos.ts --check

# Compiler and runtime tests on Node (the same programs later run in JavaScriptCore).
node --experimental-strip-types --test tests/*.test.ts

# Swift package tests.
swift test --scratch-path "$BUILD_DIR" --disable-sandbox

# Replay the Node-recorded replies and events against JavaScriptCore, including hostile programs.
sh tests/swift.sh
