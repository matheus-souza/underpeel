#!/bin/sh
# underpeel installer: builds the current version from source and installs the `underpeel` command.
# Options, as environment variables:
#   UNDERPEEL_REF    branch or tag to install (default: main)
#   UNDERPEEL_REPO   Git address to install from (default: GitHub, through gh when it is available)
set -eu

fail() { echo "underpeel: $1" >&2; exit 1; }

for tool in git node npm; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is needed. Install it and run this again."
done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' \
  || fail "Node.js 22.18 or newer is needed. You have $(node --version)."

# The real folder that npm uses, for example under nvm or /usr/local.
root=$(npm root -g)
probe=$root
while [ ! -d "$probe" ]; do probe=$(dirname "$probe"); done
[ -w "$probe" ] || fail "npm cannot write to $root. Use a Node.js from nvm, or set a prefix: npm config set prefix ~/.local"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
ref=${UNDERPEEL_REF:-main}

echo "underpeel: downloading $ref"
if [ -n "${UNDERPEEL_REPO:-}" ]; then
  git clone --quiet --depth 1 --branch "$ref" "$UNDERPEEL_REPO" "$work/src"
elif command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh repo clone matheus-souza/underpeel "$work/src" -- --quiet --depth 1 --branch "$ref"
else
  git clone --quiet --depth 1 --branch "$ref" https://github.com/matheus-souza/underpeel.git "$work/src"
fi

echo "underpeel: building"
cd "$work/src"
npm ci --ignore-scripts --silent
package=$(npm pack --silent --pack-destination "$work" | tail -n 1)

echo "underpeel: installing"
npm install --global --silent "$work/$package"

bin=$(npm prefix -g)/bin
[ -x "$bin/underpeel" ] || fail "the installation did not create $bin/underpeel"
echo "underpeel: installed in $bin"
case ":$PATH:" in
  *":$bin:"*) echo "Next: underpeel --help" ;;
  *) echo "Add $bin to your PATH, then run: underpeel --help" ;;
esac
