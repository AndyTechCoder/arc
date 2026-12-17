#!/usr/bin/env bash
# Only run this in an isolated macOS CI session. Limit the optional screenshot
# to the launched application's own window. Never capture the entire desktop.
set -euo pipefail
[[ "$(uname -s)" = Darwin && "${GITHUB_ACTIONS:-}" = true ]] || exit 2
kind="${1:-packaged}"
arch="$(uname -m)"
if [[ "$arch" = x86_64 ]]; then arch=x64; fi
stage="$(mktemp -d)"
mkdir -p "$stage/mount" test-results
pid=""
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
    for i in {1..20}; do if ! kill -0 "$pid" 2>/dev/null; then break; fi; sleep 0.2; done
  fi
  hdiutil detach "$stage/mount" -quiet || true
}
trap cleanup EXIT
if [[ "$kind" = reference ]]; then
  app=Arc
  image="$stage/Arc.dmg"
  curl --fail --location --silent --show-error --retry 2 \
    'https://releases.arc.net/release/Arc-1.177.0-92859.dmg' -o "$image"
  echo "02ec223dea91c36d30c72399ed1abb32478b4ec3c20ddd18f89cd347803a7a69  $image" | shasum -a 256 -c -
else
  app="Arc Rebuilt"
  images=(release/*-mac-"$arch".dmg)
  image="${images[0]}"
fi
hdiutil attach -readonly -nobrowse -mountpoint "$stage/mount" "$image"
bundle="$stage/mount/$app.app"
codesign --verify --deep --strict --verbose=2 "$bundle"
swiftc scripts/window-check.swift -o "$stage/window-check"
"$bundle/Contents/MacOS/$app" >"$stage/launch.log" 2>&1 &
pid=$!
if ! "$stage/window-check" "$pid" >"$stage/window"; then
  tail -c 2000 "$stage/launch.log"
  exit 1
fi
read -r window width height <"$stage/window"
echo "Observed $app window at ${width} x ${height} in $arch disk image."
if [[ "$kind" = reference || "${COMPARE_LAUNCH:-}" = true ]]; then
  node scripts/window-frames.mjs "$window" "$kind"
else
  # Allow the last staggered letters and arrow to settle even when the
  # runner has animations enabled.
  sleep 9
fi
kill -0 "$pid"
if [[ "$kind" = packaged ]]; then
  bash scripts/mac-terms.sh "$bundle" "$stage"
fi
if [[ "$window" =~ ^[1-9][0-9]*$ ]]; then
  capture="test-results/$kind-native.png"
  if screencapture -x -o -l "$window" "$capture"; then
    valid=false
    if node scripts/verify-welcome.mjs "$capture" "" "$width" "$height"; then
      valid=true
    elif [[ "$kind" = packaged ]]; then
      exit 1
    fi
    if [[ "$valid" = true && ( "$kind" = reference || "${COMPARE_LAUNCH:-}" = true ) ]]; then
      swiftc scripts/welcome-continue.swift -o "$stage/continue"
      "$stage/continue" "$pid" "$window" "$width" "$height" "$bundle/Contents/MacOS/$app"
      node scripts/window-frames.mjs "$window" "$kind" continue
      "$stage/window-check" "$pid" >"$stage/after"
      read -r after _ _ <"$stage/after"
      if [[ "$after" =~ ^[1-9][0-9]*$ ]]; then
        screencapture -x -o -l "$after" "test-results/$kind-continue.png"
      fi
    fi
  elif [[ "$kind" = packaged ]]; then
    echo "Failed to capture the packaged app's window."
    exit 1
  fi
fi
kill -0 "$pid"
