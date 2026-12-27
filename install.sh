#!/bin/sh
# underpeel installer: downloads the package of this system from a release and installs the `underpeel` command in
# ~/.local. The package has its own Node and engine. It never uses sudo and never changes a file of your shell.
# Options, as environment variables:
#   UNDERPEEL_VERSION   version to install, such as 0.1.0 (default: the latest release)
#   UNDERPEEL_BASE_URL  another address for the releases
# `underpeel update` runs the copy of this file in its package, with UNDERPEEL_UPDATE as `yes` or `check`.
# All of the work is in functions, and the last line starts it: a cut download runs nothing.
set -eu

fail() {
  echo "underpeel: $1" >&2
  exit 1
}

has() { command -v "$1" >/dev/null 2>&1; }

detect_system() {
  case $(uname -s) in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    MINGW* | MSYS* | CYGWIN*) fail "Windows is not supported. Run this inside WSL (Windows Subsystem for Linux)." ;;
    *) fail "there is no package for $(uname -s). underpeel runs on Linux, WSL and macOS." ;;
  esac
  case $(uname -m) in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "there is no package for the $(uname -m) processor, only for x64 and arm64." ;;
  esac
  # A shell under Rosetta says x86_64 on an Apple processor.
  if [ "$os-$arch" = darwin-x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then
    arch=arm64
  fi
  if [ "$os" = linux ] && ! getconf GNU_LIBC_VERSION >/dev/null 2>&1; then
    if ldd --version 2>&1 | grep -qi musl || ls /lib/ld-musl-* >/dev/null 2>&1; then
      fail "this Linux uses musl, as Alpine does. The package needs glibc: use Ubuntu, Debian, Fedora or alike."
    fi
  fi
}

# Puts one file of a release in the work folder. `tag` is empty for the latest release.
fetch() { # tag name
  if [ -n "$1" ]; then url=$base/download/$1/$2; else url=$base/latest/download/$2; fi
  status=0 http=''
  if has curl; then
    http=$(curl -fsSL -o "$work/$2" -w '%{http_code}' "$url") || status=$?
    write_error=23
  else
    wget -q -O "$work/$2" "$url" || status=$?
    write_error=3
  fi
  [ "$status" != 0 ] || return 0
  [ "$status" != "$write_error" ] ||
    fail "cannot write the download in $work. Free disk space, or set TMPDIR to a folder with space, and run this again."
  # curl gives the HTTP code. Its exit status for a 404 is 22 or, on macOS over HTTP/2, 56. wget gives only 8.
  case $status:$http in
    *:40[134] | 8:) ;;
    *) fail "cannot download $url (error $status${http:+, HTTP $http}).
Check your network and your proxy (HTTPS_PROXY), and run this again." ;;
  esac
  # A private repository answers 404 without a login. The GitHub CLI has one.
  if [ "$base" = "$releases" ] && has gh && gh auth status </dev/null >/dev/null 2>&1; then
    gh release download ${1:+"$1"} --repo "$repository" --pattern "$2" --dir "$work" --clobber </dev/null && return
  fi
  fail "cannot download $url
There is no such release, or the repository is private. Check the version.
With access to a private repository, run \`gh auth login\` and run this again."
}

sum_of() {
  if has sha256sum; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

check_version() {
  case $version in
    *[!0-9A-Za-z.+-]*) fail "not a version: $version" ;;
    [0-9]*) ;;
    *) fail "not a version: $version" ;;
  esac
}

clean() {
  [ -z "$work" ] || rm -rf "$work"
  [ -z "$staging" ] || rm -rf "$staging"
  # An interruption between the two moves: the folder that was there goes back.
  if [ -n "$old" ] && [ -d "$old" ]; then
    if [ -e "$target" ]; then rm -rf "$old"; else mv "$old" "$target"; fi
  fi
  [ -z "$locked" ] || rm -rf "$lock"
}

# The temporary folders of this installer end in the number of a process.
ours() {
  case ${1##*.} in '' | *[!0-9]*) return 1 ;; esac
  [ -d "$1" ] && [ ! -h "$1" ]
}

busy() {
  fail "another installation runs (process ${1:-unknown}). Wait for it, and run this again.
If no installation runs, remove $lock and run this again."
}

# One installation at a time. The lock has the number of its process: a dead process does not keep it.
take_lock() {
  mkdir -p "$share" 2>/dev/null && [ -w "$share" ] || fail "cannot write $share. Check its permissions, and run this again."
  if ! mkdir "$lock" 2>/dev/null; then
    [ -d "$lock" ] || fail "cannot write $lock. Check the permissions and the free disk space, and run this again."
    owner=$(cat "$lock/pid" 2>/dev/null || true)
    # The number is written right after the folder.
    [ -n "$owner" ] || { sleep 1; owner=$(cat "$lock/pid" 2>/dev/null || true); }
    if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then busy "$owner"; fi
    mv "$lock" "$lock.dead.$$" 2>/dev/null || busy
    rm -rf "$lock.dead.$$"
    mkdir "$lock" 2>/dev/null || busy
  fi
  locked=yes
  echo $$ >"$lock/pid"
}

main() {
  repository=matheus-souza/underpeel
  # The file that says this installer created a version folder.
  marker=.underpeel-install
  releases=https://github.com/$repository/releases
  base=${UNDERPEEL_BASE_URL:-$releases}
  base=${base%/}
  work='' staging='' old='' target='' locked=''

  case ${HOME:-} in /*) ;; *) fail "HOME is not set to a folder." ;; esac
  share=$HOME/.local/share/underpeel
  bin=$HOME/.local/bin
  link=$bin/underpeel
  lock=$share/.lock

  detect_system
  has curl || has wget || fail "curl or wget is needed. Install one and run this again."
  has sha256sum || has shasum || fail "sha256sum or shasum is needed to check the download."
  { has tar && has gzip; } || fail "tar and gzip are needed. Install them and run this again."

  trap clean EXIT
  trap 'exit 1' HUP INT TERM
  take_lock
  # Extractions that a dead run left. With the lock, no other run uses them.
  for left in "$share"/.new.* "$share"/.lock.dead.*; do
    if ours "$left" && { [ -f "$left/$marker" ] || [ -f "$left/pid" ]; }; then rm -rf "$left"; fi
  done
  for left in "$link".new.*; do
    [ ! -h "$left" ] || case $(readlink "$left") in "$share"/*) rm -f "$left" ;; esac
  done

  # Only a command that this installer created is replaced.
  previous=''
  if [ -h "$link" ]; then
    current=$(readlink "$link")
    case $current in
      "$share"/*/bin/underpeel)
        previous=${current#"$share"/}
        previous=${previous%%/*}
        ;;
      *) fail "$link is a link that this installer did not create. Remove it and run this again.
If npm created it: npm uninstall -g underpeel" ;;
    esac
  elif [ -e "$link" ]; then
    fail "$link exists and this installer did not create it. Move it and run this again."
  fi

  work=$(mktemp -d) || fail "cannot create a temporary folder. Free disk space, or set TMPDIR, and run this again."

  version=${UNDERPEEL_VERSION:-}
  version=${version#v}
  if [ -n "$version" ]; then
    check_version
    fetch "v$version" checksums.txt
  else
    fetch '' checksums.txt
    version=$(sed -n "s/^[0-9a-f]*  *\*\{0,1\}underpeel-\(.*\)-$os-$arch\.tar\.gz\$/\1/p" "$work/checksums.txt" | head -n 1)
    [ -n "$version" ] || fail "the release has no checksum for $os-$arch. Nothing was installed."
    check_version
  fi
  if [ -n "${UNDERPEEL_UPDATE:-}" ]; then
    if [ "$version" = "$previous" ]; then
      echo "underpeel: $version is installed already"
      return
    fi
    if [ "$UNDERPEEL_UPDATE" = check ]; then
      echo "underpeel: $version is available, and ${previous:-no version} is installed. Run: underpeel update"
      return
    fi
  fi
  archive=underpeel-$version-$os-$arch.tar.gz
  expected=$(awk -v name="$archive" '$2 == name || $2 == "*" name { print $1; exit }' "$work/checksums.txt")
  [ -n "$expected" ] || fail "checksums.txt has no checksum for $archive. Nothing was installed."

  target=$share/$version
  if [ -e "$target" ] && [ ! -f "$target/$marker" ]; then
    fail "$target exists and this installer did not create it. Move it and run this again."
  fi

  echo "underpeel: downloading $version for $os-$arch"
  fetch "v$version" "$archive"
  [ "$(sum_of "$work/$archive")" = "$expected" ] ||
    fail "the SHA-256 of $archive is wrong. Nothing was installed. Run this again."

  mkdir -p "$share" "$bin"
  staging=$share/.new.$$
  rm -rf "$staging"
  mkdir "$staging"
  : >"$staging/$marker"
  tar -xzof "$work/$archive" -C "$staging" || fail "cannot extract $archive. Check the free disk space."
  "$staging/bin/underpeel" --help </dev/null >/dev/null ||
    fail "the package does not run on this computer (Linux needs glibc 2.28 or newer). Nothing was changed."

  # The same version again: the old folder leaves only when the new one is ready.
  old=$share/.old.$$
  if [ -d "$target" ]; then
    mv "$target" "$old"
  fi
  mv "$staging" "$target" || fail "cannot write $target. Check its permissions and the free disk space, and run this again."
  staging=''
  ln -s "$target/bin/underpeel" "$link.new.$$"
  mv -f "$link.new.$$" "$link"

  # The folder of this run, and those that dead runs left.
  for left in "$share"/.old.*; do
    if ours "$left" && [ -f "$left/$marker" ]; then rm -rf "$left"; fi
  done

  # Keeps this version and the one before it. Only folders that this installer marked are removed.
  if [ -n "$previous" ] && [ "$previous" != "$version" ]; then
    for folder in "$share"/*; do
      [ -f "$folder/$marker" ] || continue
      case ${folder##*/} in
        "$version" | "$previous") ;;
        *) rm -rf "$folder" ;;
      esac
    done
  fi

  echo "underpeel: installed $version in $link"
  found=$(command -v underpeel || true)
  command=underpeel
  case ":${PATH:-}:" in
    *":$bin:"*)
      if [ -n "$found" ] && [ "$found" != "$link" ]; then
        echo "underpeel: another underpeel comes first in your PATH: $found. Remove it to use this one."
      fi
      ;;
    *)
      command=$link
      case ${SHELL:-} in
        */fish) line='fish_add_path ~/.local/bin' ;;
        *) line='export PATH="$HOME/.local/bin:$PATH"' ;;
      esac
      echo "$bin is not in your PATH. Add this line to your shell profile, then open a new terminal:"
      echo "  $line"
      ;;
  esac
  [ -n "${UNDERPEEL_UPDATE:-}" ] || echo "Next: $command init -g"
}

main "$@"
