#!/bin/sh
# Builds the program that cuts a .fig, for this computer, into native/bin/<system>. It needs Rust: https://rustup.rs
# On Linux it is static, so it also runs on a system with an older or another libc.
set -eu
cd "$(dirname "$0")/../native"
case $(uname -s) in Linux) os=linux system=unknown-linux-musl ;; Darwin) os=darwin system=apple-darwin ;; *) echo "native: no build for this system" >&2; exit 1 ;; esac
case $(uname -m) in x86_64 | amd64) arch=x64 cpu=x86_64 ;; aarch64 | arm64) arch=arm64 cpu=aarch64 ;; *) echo "native: no build for this processor" >&2; exit 1 ;; esac
target=$cpu-$system
if command -v rustup >/dev/null 2>&1; then rustup target add "$target"; fi
# The programs run on macOS 11 and later, whatever the version of the computer that builds them.
MACOSX_DEPLOYMENT_TARGET=11.0 cargo build --release --locked --target "$target"
mkdir -p "bin/$os-$arch"
cp "${CARGO_TARGET_DIR:-target}/$target/release/underpeel-cut" "bin/$os-$arch/"
echo "native/bin/$os-$arch/underpeel-cut"
