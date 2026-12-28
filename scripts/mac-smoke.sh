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
mounted=0
stop_app() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
    for i in {1..20}; do if ! kill -0 "$pid" 2>/dev/null; then break; fi; sleep 0.2; done
  fi
  if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
    wait "$pid" 2>/dev/null || true
    pid=""
  fi
}
cleanup() {
  stop_app
  if [[ "$mounted" = 1 ]]; then hdiutil detach "$stage/mount" -quiet || true; fi
}
trap cleanup EXIT
if [[ "$kind" = reference ]]; then
  app=Arc
  image="$stage/Arc.dmg"
  curl --fail --location --silent --show-error --retry 2 \
    'https://releases.arc.net/release/Arc-1.178.2-93916.dmg' -o "$image"
  echo "4fc4d200b4d82759a9fb6dff550ba59260648d80104e117d391de9ee96f131a4  $image" | shasum -a 256 -c -
else
  app="Arc Rebuilt"
  images=(release/*-mac-"$arch".dmg)
  image="${images[0]}"
fi
hdiutil attach -readonly -nobrowse -mountpoint "$stage/mount" "$image"
mounted=1
bundle="$stage/mount/$app.app"
codesign --verify --deep --strict --verbose=2 "$bundle"
if [[ "$kind" = packaged ]]; then
  native_arch="$(uname -m)"
  lipo "$bundle/Contents/MacOS/$app" -verify_arch "$native_arch"
  tile="$bundle/Contents/PlugIns/ArcRebuilt.docktileplugin"
  codesign --verify --strict "$tile"
  lipo "$tile/Contents/MacOS/ArcRebuiltDockTile" -verify_arch "$native_arch"
  node_modules/.bin/electron scripts/verify-switch.cjs "$bundle/Contents/Resources/app.asar"
fi
swiftc scripts/window-check.swift -o "$stage/window-check"
if [[ "$kind" = reference ]]; then
  "$bundle/Contents/MacOS/$app" -AppleInterfaceStyle Dark >"$stage/launch.log" 2>&1 &
else
  "$bundle/Contents/MacOS/$app" >"$stage/launch.log" 2>&1 &
fi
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
  sleep 10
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
    about=""
    if [[ "$kind" = reference && "$width" = 1280 && "$height" = 800 ]]; then
      swiftc scripts/inspect-settings.swift -o "$stage/about"
      about="$("$stage/about" "$pid" "$window" "$bundle/Contents/MacOS/$app")"
      if [[ -z "$about" ]]; then about=unavailable; fi
      if [[ "$about" =~ ^[1-9][0-9]*$ ]]; then
        screencapture -x -o -l "$about" "test-results/reference-settings.png"
      fi
    fi
    # Leave an open About window alone. The introduction check is only
    # valid when its original arrow is visible.
    if [[ -z "$about" && "$valid" = true && ( "$kind" = reference || "${COMPARE_LAUNCH:-}" = true ) ]]; then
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
if [[ "$kind" = packaged ]]; then
  python3 scripts/verify-installer.py "$stage/mount"
  # Exercise the install path, too. Use a disposable Applications folder
  # and detach first so no resource can fall back to the mounted copy.
  mkdir -p "$stage/Applications"
  copy="$stage/Applications/$app.app"
  ditto "$bundle" "$copy"
  stop_app
  if [[ -n "$pid" ]]; then echo "The mounted app did not quit."; exit 1; fi
  bash scripts/detach-image.sh "$stage/mount"
  mounted=0
  codesign --verify --deep --strict "$copy"
  "$copy/Contents/MacOS/$app" >"$stage/installed.log" 2>&1 &
  pid=$!
  if ! "$stage/window-check" "$pid" >"$stage/installed"; then
    tail -c 2000 "$stage/installed.log"
    exit 1
  fi
  read -r window width height <"$stage/installed"
  echo "Observed installed $app at ${width} x ${height} on $arch after ejecting the installer."
  sleep 10
  kill -0 "$pid"
  capture="test-results/installed-native.png"
  screencapture -x -o -l "$window" "$capture"
  node scripts/verify-welcome.mjs "$capture" "" "$width" "$height"
fi
