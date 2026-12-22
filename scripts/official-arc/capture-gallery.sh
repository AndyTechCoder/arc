#!/usr/bin/env bash
# Capture window screenshots of the signed Arc app where accessible without an
# account. Full in-browser UI requires an existing Arc session on this Mac.
set -euo pipefail

out="${1:-docs/screenshots/reference-arc}"
mkdir -p "$out"
swift_bin="${ARC_SWIFT_BIN:-swift}"
script_dir="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$script_dir/../.." && pwd)"
cd "$repo_root"

if ! [[ -d /Applications/Arc.app ]]; then
  echo "Install Arc first: bash scripts/official-arc/install.sh" >&2
  exit 1
fi

killall Arc 2>/dev/null || true
sleep 1
open --env ARC_E2E_TESTS=1 -a Arc
sleep 8

"$swift_bin" "$repo_root/scripts/window-check.swift" "$(pgrep -x Arc | head -1)" >"$out/.window" 2>"$out/.window.log" || true
if [[ -f "$out/.window" ]]; then
  read -r wid width height <"$out/.window"
  if [[ "$wid" =~ ^[0-9]+$ ]]; then
    screencapture -x -o -l "$wid" "$out/welcome-window.png"
    echo "Captured welcome-window.png (${width}x${height})"
  fi
fi

screencapture -x "$out/desktop-with-arc.png"

osascript <<'APPLESCRIPT' || true
tell application "Arc" to activate
delay 0.5
tell application "System Events" to tell process "Arc"
  try
    click menu item "About Arc" of menu "Arc" of menu bar 1
  end try
end tell
APPLESCRIPT
sleep 1
screencapture -x "$out/about-arc.png"

python3 - "$out" <<'PY'
import json, sys
from datetime import datetime, timezone
from pathlib import Path

out = Path(sys.argv[1])
files = sorted(p.name for p in out.glob('*.png'))
manifest = {
    "arcVersion": "1.178.2 (93916)",
    "capturedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "note": "Arc 1.178.x blocks the main UI without an existing account. For parity screenshots of browsing UI, see docs/screenshots/ from Arc Rebuilt e2e runs.",
    "files": files,
}
(out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
PY

echo "Gallery output: $out"