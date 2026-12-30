#!/usr/bin/env bash
# The Rust that the tests are run with, and with `desktop` also what the desktop app is built against.
#   rust.sh [desktop] [rustup options...]
set -euo pipefail
if [ "${1:-}" = desktop ]; then
    shift
    sudo apt-get update -qq
    sudo apt-get install -y -qq libgtk-3-dev libwebkit2gtk-4.1-dev > /dev/null
fi
rustup toolchain install 1.98.1 --profile minimal "$@"
rustup default 1.98.1
rustc --version
