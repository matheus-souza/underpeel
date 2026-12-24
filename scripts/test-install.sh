#!/bin/sh
# Runs the installer on the current commit, in a temporary npm prefix.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone --quiet --bare . "$work/repo.git"
git -C "$work/repo.git" fetch --quiet "$PWD" HEAD
git -C "$work/repo.git" update-ref refs/heads/install-test FETCH_HEAD
export npm_config_prefix="$work/prefix"
mkdir -p "$work/prefix/lib"
UNDERPEEL_REPO="file://$work/repo.git" UNDERPEEL_REF=install-test sh install.sh
"$work/prefix/bin/underpeel" --help >/dev/null
# The installed package brings the skill. A temporary home keeps the real agent folders untouched.
mkdir -p "$work/home"
HOME="$work/home" "$work/prefix/bin/underpeel" init -g --agent claude >/dev/null
grep -q '^name: underpeel$' "$work/home/.claude/skills/underpeel/SKILL.md"
echo "install: ok"
