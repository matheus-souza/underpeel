#!/bin/sh
# Renders the README images from docs/brand/readme/source.html with a local Chrome or Chromium.
set -eu
cd "$(dirname "$0")/../docs/brand/readme"
chrome=${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}
profiles=$(mktemp -d); trap 'rm -rf "$profiles"' EXIT
shot() { # hash, height
  "$chrome" --headless=new --user-data-dir="$profiles/$1" --hide-scrollbars --default-background-color=00000000 \
    --allow-file-access-from-files --force-device-scale-factor=1.5 --window-size=1280,"$2" --virtual-time-budget=6000 \
    --screenshot="$PWD/$1.png" "file://$PWD/source.html#$1" >/dev/null 2>&1
}
shot banner 400 & a=$!
shot compare-en 540 & b=$!
shot compare-pt 540 & c=$!
wait $a; wait $b; wait $c
ls -l ./*.png
