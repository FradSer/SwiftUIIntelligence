#!/bin/sh
# Compile test replies with Node, then let the Swift package run the same programs in JavaScriptCore.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
case $# in
0)
	cache=$(mktemp -d "${TMPDIR:-/tmp}/swiftuiintelligence.XXXXXX")
	trap 'rm -rf "$cache"' EXIT HUP INT TERM
	;;
1)
	cache=$1
	mkdir -m 700 "$cache"
	;;
*)
	echo "Usage: sh tests/swift.sh [NEW_OUTPUT_DIRECTORY]" >&2
	exit 2
	;;
esac
export CLANG_MODULE_CACHE_PATH="$cache/clang"
export SWIFT_MODULECACHE_PATH="$cache/modules"
# From macOS 27 on, SwiftUI needs macros that only Xcode has. The Command Line Tools also bring the SDK of macOS 26.
tools=$(xcode-select -p)
if [ ! -d "$tools/Platforms" ] && [ -d "$tools/SDKs/MacOSX26.sdk" ]; then export SDKROOT="$tools/SDKs/MacOSX26.sdk"; fi
node --experimental-strip-types "$root/tests/cases.ts" "$cache/cases.json"
package() {
	command=$1; shift
	swift "$command" --package-path "$root" --scratch-path "$cache/build" --cache-path "$cache/cache" \
		--config-path "$cache/config" --security-path "$cache/security" --disable-sandbox "$@"
}
package build
package run --skip-build SwiftUIIntelligenceChecks "$cache/cases.json"
