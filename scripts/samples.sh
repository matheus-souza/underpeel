#!/bin/sh
# Downloads the public .fig files that the end-to-end tests read. They stay out of Git.
# Source: Figma Community files kept as fixtures by gridaco/grida.
set -eu
cd "$(dirname "$0")/../samples" 2>/dev/null || { mkdir -p "$(dirname "$0")/../samples"; cd "$(dirname "$0")/../samples"; }
base=https://media.githubusercontent.com/media/gridaco/grida/main/fixtures/test-fig/community
get() { # local name, remote name
  [ -f "$1" ] || { curl -fsSL --max-time 90 -o "$1.part" "$base/$2" && mv "$1.part" "$1"; }
}
get simple-design-system.fig 1380235722331273046-figma-simple-design-system.fig &
a=$!
get auto-layout-playground.fig 784448220678228461-figma-auto-layout-playground.fig &
b=$!
wait $a; wait $b
sha256sum -c ../scripts/samples.sha256 2>/dev/null || shasum -a 256 -c ../scripts/samples.sha256
