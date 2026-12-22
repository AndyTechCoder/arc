#!/usr/bin/env bash
# Isolate the official Arc client's remote server-response checks from the rest
# of the keep-alive workflow. Pins LaunchDarkly force-sign-out and update flags,
# disables Sparkle auto-updates, and optionally blocks only flag/update hosts.
#
# Run with Arc quit. Does not touch Firebase (account deletion) or backups.
# Based on community documentation: https://github.com/ciankellyy/keep-arc-alive
set -euo pipefail

bundle_id=company.thebrowser.Browser
flags=(
  'arc-force-sign-out-enabled=false'
  'auto-updates-enabled=false'
)
dry_run=0
block_network=0
unblock_network=0
emergency_launch=0

usage() {
  cat <<'EOF'
Usage: isolate-server-check.sh [options]

  --flags-only        Write transientFeatureFlagOverrides and disable auto-update
                      prefs (default when no network option is passed).
  --block-network     Append scripts/official-arc/network-blocklist.txt to /etc/hosts
                      (requires sudo). Pair with --flags-only for full isolation.
  --unblock-network   Remove a prior keep-arc-alive hosts block (requires sudo).
  --dry-run           Print commands without changing the system.
  --emergency-launch  Quit Arc and relaunch with ARC_E2E_TESTS=1 (may work on older
                      builds only; 1.178.x often still requires sign-in).
  -h, --help          Show this help.

This script intentionally does not modify backups, Firebase firewall rules, or
Dia-related settings. See docs/keep-arc-server-check.md.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --flags-only) shift ;;
    --block-network) block_network=1; shift ;;
    --unblock-network) unblock_network=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    --emergency-launch) emergency_launch=1; shift ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

root="$(cd "$(dirname "$0")" && pwd)"
block_file="$root/network-blocklist.txt"
marker_begin='# >>> keep-arc-alive: block Arc updates + remote flags'
marker_end='# <<< keep-arc-alive'

join_flags() {
  local IFS='|'
  echo "${flags[*]}"
}

run() {
  if [[ "$dry_run" = 1 ]]; then
    printf '+'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

apply_flags() {
  local joined
  joined="$(join_flags)"
  echo "Pinning LaunchDarkly overrides: $joined"
  run defaults write "$bundle_id" transientFeatureFlagOverrides -string "$joined"
  run defaults write "$bundle_id" SUEnableAutomaticChecks -bool false
  run defaults write "$bundle_id" SUAutomaticallyUpdate -bool false
  run defaults write "$bundle_id" shouldAutomaticallyUpdateArc -bool false
  if [[ "$dry_run" = 0 ]]; then
    defaults read "$bundle_id" transientFeatureFlagOverrides || true
  fi
}

apply_hosts() {
  [[ -f "$block_file" ]] || {
    echo "Missing $block_file" >&2
    exit 1
  }
  if [[ "$dry_run" = 1 ]]; then
    echo "Would append hosts block from $block_file"
    return
  fi
  if grep -Fq "$marker_begin" /etc/hosts 2>/dev/null; then
    echo "Hosts block already present."
    return
  fi
  sudo cp /etc/hosts "/etc/hosts.before-arc-$(date +%Y%m%d%H%M%S)"
  {
    echo ""
    echo "$marker_begin"
    cat "$block_file"
    echo "$marker_end"
  } | sudo tee -a /etc/hosts >/dev/null
  sudo dscacheutil -flushcache
  sudo killall -HUP mDNSResponder 2>/dev/null || true
  echo "Appended Arc flag/update hosts block to /etc/hosts."
}

remove_hosts() {
  if [[ "$dry_run" = 1 ]]; then
    echo "Would remove hosts block between markers in /etc/hosts"
    return
  fi
  if ! grep -Fq "$marker_begin" /etc/hosts 2>/dev/null; then
    echo "No keep-arc-alive hosts block found."
    return
  fi
  sudo python3 - "$marker_begin" "$marker_end" <<'PY'
import sys
from pathlib import Path

begin, end = sys.argv[1:3]
path = Path("/etc/hosts")
lines = path.read_text().splitlines()
out, skip = [], False
for line in lines:
    if line.strip() == begin:
        skip = True
        continue
    if line.strip() == end:
        skip = False
        continue
    if not skip:
        out.append(line)
path.write_text("\n".join(out).rstrip() + "\n")
PY
  sudo dscacheutil -flushcache
  sudo killall -HUP mDNSResponder 2>/dev/null || true
  echo "Removed keep-arc-alive hosts block."
}

if pgrep -xq Arc 2>/dev/null; then
  echo "Quit Arc first (⌘Q), then run this script again." >&2
  exit 1
fi

if [[ "$unblock_network" = 1 ]]; then
  remove_hosts
  exit 0
fi

apply_flags
[[ "$block_network" = 1 ]] && apply_hosts

if [[ "$emergency_launch" = 1 ]]; then
  run open --env ARC_E2E_TESTS=1 -a Arc
fi

echo "Server-response isolation applied (flags$([[ "$block_network" = 1 ]] && echo ' + network block' || echo ' only'))."