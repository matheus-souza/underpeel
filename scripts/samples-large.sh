#!/bin/sh
# Downloads the large .fig files that only `npm run validate` reads. CI does not run this.
# Source: fixtures kept by open-pencil/open-pencil. They stay out of Git.
set -eu
mkdir -p "$(dirname "$0")/../samples"
cd "$(dirname "$0")/../samples"
base=https://github.com/open-pencil/open-pencil/raw/master/tests/fixtures
[ -f material3.fig ] || { curl -fsSL --max-time 600 -o material3.fig.part "$base/material3.fig" && mv material3.fig.part material3.fig; }
sum='75c99e40a4a0e62db6e8f1127ef586369cc6737bd8c9f6369191ce7431f43519  material3.fig'
echo "$sum" | { sha256sum -c - 2>/dev/null || shasum -a 256 -c -; }
