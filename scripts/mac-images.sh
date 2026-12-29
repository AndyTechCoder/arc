#!/usr/bin/env bash
# Run through npm run package:mac so the local electron-builder is on PATH.
# dmgbuild can lose a race with Finder while detaching its temporary image.
# Let it create a fresh image for just this architecture. Never eject a device
# by a number from the error message, which might already have been reused.
set -euo pipefail

log=$(mktemp "${TMPDIR:-/tmp}/arc-images.XXXXXX")
trap 'rm -f -- "$log"' EXIT
build_image() {
  local target=$1 delay
  local -a status
  for delay in 5 15 0; do
    if electron-builder --publish never --mac dmg "--$target" 2>&1 | tee "$log"; then
      return 0
    else
      status=("${PIPESTATUS[@]}")
    fi
    if (( status[1] != 0 )); then return "${status[1]}"; fi
    if (( delay == 0 )) || ! grep -Eq 'DMGError: Unable to detach device cleanly: hdiutil: .*eject .* - Resource busy' "$log"; then
      return "${status[0]}"
    fi
    echo "Temporary image is still busy. Retrying $target in $delay seconds."
    sleep "$delay"
  done
}

# Both images use the same Finder volume name.
build_image arm64
build_image x64
