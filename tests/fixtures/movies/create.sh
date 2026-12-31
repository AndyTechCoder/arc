#!/usr/bin/env bash
# Optional regeneration of color sweeps for the playback tests.
# Only this script needs FFmpeg with libvpx, libopus and libx264. Fixtures are checked in.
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

# Add a quiet test tone so Chromium reports an audible video.
ffmpeg -v error -i long.webm -f lavfi -i 'sine=frequency=250:sample_rate=16000:duration=6' \
  -af volume=0.1 -c:v copy -c:a libopus -b:a 8k -fflags +bitexact -flags:a +bitexact \
  -map_metadata -1 playing.webm

# Quick Look uses a silent H.264 sample with known colors and aspect ratio.
ffmpeg -v error -f lavfi -i "color=c=0x44b066:s=160x96:r=12:d=1.5,drawbox=x=0:y=0:w=52:h=96:c=0xfcc240:t=fill" \
  -an -c:v libx264 -pix_fmt yuv420p -threads 1 -g 6 -flags:v +bitexact -fflags +bitexact \
  -map_metadata -1 orchard.mp4
