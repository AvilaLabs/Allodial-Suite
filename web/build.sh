#!/bin/sh
# Builds the engine for the browser, as web/engine.wasm. libsecp256k1 is written in C, so this needs a clang
# that knows WebAssembly. Give one with CLANG=/path/to/clang if it isn't found. Mail has an engine of its own, which is built last.
set -e
cd "$(dirname "$0")/.."
for c in "$CLANG" clang "$HOME"/Android/Sdk/ndk/*/toolchains/llvm/prebuilt/*/bin/clang; do
    if [ -n "$c" ] && command -v "$c" >/dev/null && "$c" --print-targets 2>/dev/null | grep -q wasm32; then
        found=$c
        break
    fi
done
[ -n "$found" ] || { echo "No clang that knows WebAssembly was found." >&2; exit 1; }
CC_wasm32_unknown_unknown=$found AR_wasm32_unknown_unknown=$(dirname "$(command -v "$found")")/llvm-ar \
    cargo build --release --target wasm32-unknown-unknown -p suite-engine
cp "${CARGO_TARGET_DIR:-target}"/wasm32-unknown-unknown/release/suite_engine.wasm web/engine.wasm
ls -l web/engine.wasm
# A guest in a meeting gets this one, which knows nothing of files.
CC_wasm32_unknown_unknown=$found AR_wasm32_unknown_unknown=$(dirname "$(command -v "$found")")/llvm-ar \
    cargo build --release --target wasm32-unknown-unknown -p meet-engine
cp "${CARGO_TARGET_DIR:-target}"/wasm32-unknown-unknown/release/meet_engine.wasm web/meet/engine.wasm
ls -l web/meet/engine.wasm
sh mail/build.sh
