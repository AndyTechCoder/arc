#!/usr/bin/env bash
# The app can exit before its last helper releases the read-only disk.
# Wait for a normal eject. An installed-app check must never run with
# the original bundle still mounted.
set -eu
mountpoint="${1:?missing mount point}"
for delay in 1 1 2 3 5; do
  if hdiutil detach "$mountpoint"; then
    exit 0
  else
    status=$?
  fi
  if [[ "$status" != 16 ]]; then exit "$status"; fi
  echo "Installer is still busy. Retrying eject in $delay s."
  sleep "$delay"
done
hdiutil detach "$mountpoint"
