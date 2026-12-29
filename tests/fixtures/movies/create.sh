#!/usr/bin/env bash
# Optional regeneration of silent color sweeps for the playback tests.
# Only this script needs FFmpeg with libvpx. Fixtures are checked in.
set -euo pipefail
cd "$(dirname "$0")"

make_clip() {
  local name="$1" dimensions="$2" seconds="$3"
  ffmpeg -v error -f lavfi \
    -i "nullsrc=s=$dimensions:r=12:d=$seconds,geq=lum=126:cb='128+68*sin(N*PI/9)':cr='128+68*cos(N*PI/9)'" \
    -an -c:v libvpx -threads 1 -g 6 -flags:v +bitexact -fflags +bitexact \
    -map_metadata -1 "$name.webm"
}

make_clip hues 160x96 1.5
make_clip long 160x96 6
make_clip wide 640x384 4.5
