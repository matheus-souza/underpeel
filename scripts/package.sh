#!/bin/sh
# Builds the package of one system: underpeel, its production dependencies, the skill, a Node and the engine.
# Use: sh scripts/package.sh [linux-x64|linux-arm64|darwin-x64|darwin-arm64]. The default is this computer.
# Run `npm ci` first. Options, as environment variables:
#   UNDERPEEL_OUT           folder for the package (default: dist-package)
#   UNDERPEEL_NODE          a local `node` of the pinned version, in place of the download
#   UNDERPEEL_NODE_LICENSE  its license (default: LICENSE beside its `bin` folder)
#   UNDERPEEL_ENGINE_DIR    a local folder with `figlens` and `figlens-embed`, in place of the download
set -eu

# The version of Node in the package. The sums of its archives are in scripts/node.sha256.
node_version=24.23.0

fail() { echo "package: $1" >&2; exit 1; }
sum_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}
# Stops when `file` does not have the sum that `list` gives for its name.
check_sum() { # file list
  expected=$(awk -v name="${1##*/}" '$2 == name || $2 == "*" name { print $1 }' "$2")
  [ -n "$expected" ] && [ "$(sum_of "$1")" = "$expected" ] || fail "${1##*/} does not match its SHA-256"
}

cd "$(dirname "$0")/.."
case $(uname -s) in Linux) os=linux ;; Darwin) os=darwin ;; *) os=unknown ;; esac
case $(uname -m) in x86_64 | amd64) arch=x64 ;; aarch64 | arm64) arch=arm64 ;; *) arch=unknown ;; esac
host=$os-$arch
target=${1:-$host}
case $target in linux-x64 | linux-arm64 | darwin-x64 | darwin-arm64) ;; *) fail "no package for $target" ;; esac

version=$(node -p 'require("./package.json").version')
engine_version=$(node -p 'require("./node_modules/@runkids/figlens/package.json").version') || fail 'run `npm ci` first'
out=${UNDERPEEL_OUT:-dist-package}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
stage=$work/stage
mkdir -p "$stage/bin" "$stage/lib" "$stage/app/engine" "$stage/licenses" "$work/node" "$work/engine" "$out"

# The sums of the engine are in scripts/engine.sha256. A version without them stops before any download.
if [ -z "${UNDERPEEL_ENGINE_DIR:-}" ]; then
  archive=$(node -p 'require("./node_modules/@runkids/figlens/target.js").asset(...process.argv[1].split("-"), process.argv[2]).archive' "$target" "$engine_version")
  release=https://github.com/runkids/figlens/releases/download/v$engine_version
  awk -v name="$archive" '$2 == name { found = 1 } END { exit !found }' scripts/engine.sha256 ||
    fail "scripts/engine.sha256 has no sum for $archive. Copy its line from $release/SHA256SUMS to that file."
fi

if [ -n "${UNDERPEEL_NODE:-}" ]; then
  node_bin=$UNDERPEEL_NODE
  node_license=${UNDERPEEL_NODE_LICENSE:-$(dirname "$node_bin")/../LICENSE}
else
  name=node-v$node_version-$target
  curl -fsSL -o "$work/node/$name.tar.gz" "https://nodejs.org/dist/v$node_version/$name.tar.gz"
  check_sum "$work/node/$name.tar.gz" scripts/node.sha256
  tar -xzf "$work/node/$name.tar.gz" -C "$work/node" "$name/bin/node" "$name/LICENSE"
  node_bin=$work/node/$name/bin/node
  node_license=$work/node/$name/LICENSE
fi
cp "$node_bin" "$stage/lib/node"
cp "$node_license" "$stage/licenses/node-LICENSE"

if [ -n "${UNDERPEEL_ENGINE_DIR:-}" ]; then
  engine=$UNDERPEEL_ENGINE_DIR
else
  curl -fsSL -o "$work/engine/$archive" "$release/$archive"
  check_sum "$work/engine/$archive" scripts/engine.sha256
  tar -xzf "$work/engine/$archive" -C "$work/engine" figlens figlens-embed
  engine=$work/engine
fi
cp "$engine/figlens" "$engine/figlens-embed" "$stage/app/engine/"
chmod 755 "$stage/lib/node" "$stage/app/engine/figlens" "$stage/app/engine/figlens-embed"
# A local file can be of another version. Only a program of this system can say its own.
if [ "$target" = "$host" ]; then
  [ "$("$stage/lib/node" --version)" = "v$node_version" ] || fail "the Node is not version $node_version"
  "$stage/app/engine/figlens" --version | grep -qF "$engine_version" || fail "the engine is not version $engine_version"
fi

rm -rf dist
npm run --silent build
# `underpeel update` runs this installer.
cp -R dist skills package.json install.sh "$stage/app/"
# The Rust program of the cut. Without it, the one in Node makes the cut.
cutter=native/bin/$target/underpeel-cut
if [ -x "$cutter" ]; then
  mkdir -p "$stage/app/native/bin/$target"
  cp "$cutter" "$stage/app/native/bin/$target/"
  cp native/LICENSES "$stage/licenses/underpeel-cut-LICENSES"
elif [ -n "${CI:-}" ]; then fail "no $cutter: run sh scripts/native.sh"
else echo "package: note: no $cutter, so the cut runs in Node" >&2
fi
# The production dependencies, as npm installed them here.
npm ls --omit=dev --all --parseable | tail -n +2 >"$work/dependencies"
while IFS= read -r folder; do
  inside=${folder#"$PWD"/}
  mkdir -p "$stage/app/$(dirname "$inside")"
  cp -R "$folder" "$stage/app/$inside"
done <"$work/dependencies"

cp scripts/launcher.sh "$stage/bin/underpeel"
chmod 755 "$stage/bin/underpeel"
cp LICENSE ACKNOWLEDGMENTS.md licenses/* "$stage/licenses/"

file=$out/underpeel-$version-$target.tar.gz
# macOS tar would add a `._` file for each extended attribute.
COPYFILE_DISABLE=1 tar -C "$stage" -czf "$file" .
echo "$file"
