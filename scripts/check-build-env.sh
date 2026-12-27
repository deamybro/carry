#!/usr/bin/env bash
set -eu
for cmd in node npm java; do command -v "$cmd" >/dev/null || echo "MISSING $cmd"; done
for cmd in cargo rustc stellar javac; do command -v "$cmd" >/dev/null || echo "MISSING $cmd"; done
[ -f "${ANDROID_JAR:-/not-set}" ] || echo "MISSING ANDROID_JAR"
[ -x "${ANDROID_BUILD_TOOLS:-/not-set}/apksigner" ] || echo "MISSING Android build-tools/apksigner"
