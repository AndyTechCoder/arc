#!/usr/bin/env bash
# Download, verify, and install the signed reference Arc build used in CI.
set -euo pipefail

version=Arc-1.178.2-93916
url="https://releases.arc.net/release/${version}.dmg"
sha=4fc4d200b4d82759a9fb6dff550ba59260648d80104e117d391de9ee96f131a4
stage="${ARC_REFERENCE_STAGE:-$(mktemp -d)}"
mount="$stage/mount"
image="$stage/Arc.dmg"
app_name=Arc

mkdir -p "$mount"
cleanup() {
  hdiutil detach "$mount" -quiet 2>/dev/null || true
}
trap cleanup EXIT

echo "Downloading $url"
curl --fail --location --silent --show-error --retry 2 "$url" -o "$image"
echo "$sha  $image" | shasum -a 256 -c -
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
codesign --verify --deep --strict "$mount/$app_name.app"
ditto "$mount/$app_name.app" "/Applications/$app_name.app"
echo "Installed /Applications/$app_name.app ($version)."