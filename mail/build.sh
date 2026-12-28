#!/bin/sh
# Builds what Mail runs in its workers, as web/mail/engine.wasm. `ring` has parts written in C, so this needs a clang that knows
# WebAssembly. Give one with CLANG=/path/to/clang if it isn't found, and add the target once with
#   rustup target add wasm32-wasip1
#
# `mail/build.sh tried` makes web/mail/engine-tried.wasm for the tests. It also trusts an authority that is made here, in the folder
# MAIL_TEST, and whose key is nowhere else. That one is never given out.
set -e
cd "$(dirname "$0")/.."
for c in "$CLANG" clang "$HOME"/Android/Sdk/ndk/*/toolchains/llvm/prebuilt/*/bin/clang; do
    if [ -n "$c" ] && command -v "$c" >/dev/null && "$c" --print-targets 2>/dev/null | grep -q wasm32; then
        found=$c
        break
    fi
done
[ -n "$found" ] || { echo "No clang that knows WebAssembly was found." >&2; exit 1; }
name=engine
if [ "$1" = tried ]; then
    name=engine-tried
    shift
    sh mail/tests/authority.sh "${MAIL_TEST:=/dev/shm/allodial-mail/ca}"
    export MAIL_TEST_CA="$MAIL_TEST/ca.der"
    set -- --features tried "$@"
fi
CC_wasm32_wasip1=$found AR_wasm32_wasip1=$(dirname "$(command -v "$found")")/llvm-ar \
    cargo build --release --target wasm32-wasip1 -p allodial-mail "$@"
cp "${CARGO_TARGET_DIR:-target}"/wasm32-wasip1/release/allodial_mail.wasm web/mail/$name.wasm
ls -l web/mail/$name.wasm
