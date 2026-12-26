#!/usr/bin/env bash
# Compile tiny clients of our actual bundle. None of them are run, and
# the test never needs permission to control another app.
set -euo pipefail
bundle="$1"
folder="$2"
plist="$bundle/Contents/Info.plist"
plutil -extract OSAScriptingDefinition raw "$plist"
plutil -extract NSAppleScriptEnabled raw "$plist"
sdef "$bundle" >"$folder/terminology.sdef"
for term in 'class name="space"' 'class name="tab"' 'command name="focus"'; do
  if ! grep -Fq "$term" "$folder/terminology.sdef"; then
    echo "Missing $term from the packaged dictionary"
    exit 1
  fi
done
failed=0
sample() {
  local code="$1"
  local file="$folder/$code.applescript"
  shift
  echo "Checking $code"
  {
    echo "tell application \"$bundle\""
    printf '    %s\n' "$@"
    echo 'end tell'
  } > "$file"
  if ! osacompile -o "$folder/$code.scpt" "$file"; then
    cat "$file"
    failed=1
  fi
}
sample spaces 'set spaceTitles to title of every space of front window'
sample address 'set currentURL to URL of active tab of front window'
sample create 'tell front window to make new tab with properties {URL:"https://example.com/"}'
sample position 'tell front window' 'set adjacent to make new tab at after active tab with properties {URL:"https://example.net/"}' 'set location of adjacent to "pinned"' 'end tell'
sample endOfSpace 'tell front window to make new tab at end of tabs of active space with properties {URL:"https://example.net/", location:"unpinned"}'
sample history 'tell active tab of front window to go back'
sample focus 'focus space 1 of front window'
sample find 'tell front window' 'set matchingTabs to every tab whose URL contains "example.com"' 'if (count of matchingTabs) > 0 then select item 1 of matchingTabs' 'end tell'
sample navigating 'tell front window' 'focus space "Work"' 'set newPage to make new tab with properties {URL:"https://example.org/"}' 'return {id of newPage, URL of newPage}' 'end tell'
sample window 'make new window with properties {incognito:true}'
sample little 'make new tab with properties {URL:"https://example.com/"}'
exit "$failed"
