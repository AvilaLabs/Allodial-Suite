#!/usr/bin/env bash
# Builds the app with the tools of the Android SDK, the NDK and Rust. It downloads nothing.
#
#   build.sh [phone|emulator|closed]     both kinds of processor if nothing is given
#
# The app is signed with a key that is made here and is only good for trying it out. OUT says where everything goes.
# Only `emulator` makes one that can be debugged. With such a one on a real phone, a cable would be enough to read the notes.
# SERVER is the code of the server that the app uses by itself. Without it the app asks for one at its first start.
# LINK is where the page for invitations is (messages/invite). Without it an invitation is sent as letters to paste.
# `closed` is for the emulator too, but as people get it, and shows which pages can't be in a picture of the screen.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK:-$HOME/Android/Sdk}"
TOOLS="${BUILD_TOOLS:-$SDK/build-tools/36.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
NDK="${ANDROID_NDK:-$SDK/ndk/26.3.11579264}"
export JAVA_HOME="${JDK:-$HOME/Android/jdk21}"
export PATH="$JAVA_HOME/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HERE/../../target}"
OUT="${OUT:-$CARGO_TARGET_DIR/messages-phone}"
# The keyboard is built from where it is, and what only its own app needs is left out.
KEYS="$HERE/../../keyboard"
debug=() fail=false faults=()
case "${1:-both}" in
    phone) kinds="arm64-v8a:aarch64-linux-android" ;;
    emulator) kinds="x86_64:x86_64-linux-android" debug=(--debug-mode) fail=true faults=(--features faults) ;;
    closed) kinds="x86_64:x86_64-linux-android" ;;
    both) kinds="arm64-v8a:aarch64-linux-android x86_64:x86_64-linux-android" ;;
    *) echo "build.sh [phone|emulator|closed]"; exit 1 ;;
esac
rm -rf "$OUT/work"
mkdir -p "$OUT/work"/{gen,classes,dex,apk/lib,apk/licenses,apk/assets}
cd "$OUT/work"

# the resources, and R.java
"$TOOLS/aapt2" compile --dir "$HERE/res" -o res.zip
"$TOOLS/aapt2" compile --dir "$KEYS/phone/res" -o keys.zip
"$TOOLS/aapt2" link -o base.apk -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" --java gen "${debug[@]}" \
    --min-sdk-version 30 --target-sdk-version 36 --version-code 1 --version-name 0.0.1 \
    --extra-packages org.avilalabs.allodialkeyboard --auto-add-overlay keys.zip -R res.zip

# the code, and whether it can be told to fail (CallFaults.java)
echo "package org.avilalabs.allodialmessages; final class Made { static final boolean TO_FAIL = $fail; private Made() { } }" \
    > gen/org/avilalabs/allodialmessages/Made.java
javac --release 17 -Xlint:all,-serial,-options,-deprecation,-this-escape -XDsuppressNotes -Werror -cp "$PLATFORM" -d classes \
    $(find gen "$HERE/src" "$HERE/../../handover/src" -name '*.java') \
    $(find "$KEYS/phone/src" -name '*.java' ! -name MainActivity.java ! -name Practice.java)
"$TOOLS/d8" --release --min-api 30 --lib "$PLATFORM" --output dex $(find classes -name '*.class')

# the library
clang="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin"
for k in $kinds; do
    target="${k#*:}" cc="$clang/${k#*:}30-clang"
    name="$(echo "$target" | tr a-z- A-Z_)"
    export "CC_${target//-/_}=$cc" "AR_${target//-/_}=$clang/llvm-ar" "CARGO_TARGET_${name}_LINKER=$cc"
    (cd "$HERE/native" && cargo build --offline --release --target "$target" "${faults[@]}")
    mkdir -p "apk/lib/${k%:*}"
    echo '{ global: Java_*; local: *; };' > exports
    "$cc" -O2 -fPIC -Wall -Wextra -shared -Wl,--version-script=exports -Wl,--gc-sections -Wl,-z,max-page-size=16384 \
        -Wl,--no-undefined -Wl,--build-id=none -s "$HERE/native/shim.c" \
        "$CARGO_TARGET_DIR/$target/release/libmessages_phone.a" -lm -ldl -o "apk/lib/${k%:*}/libmessages.so"
    (cd "$KEYS/phone/native" && cargo build --offline --release --target "$target")
    "$cc" -O2 -fPIC -Wall -Wextra -shared -Wl,--version-script=exports -Wl,--gc-sections -Wl,-z,max-page-size=16384 \
        -Wl,--no-undefined -Wl,--build-id=none -s "$KEYS/phone/native/shim.c" \
        "$CARGO_TARGET_DIR/$target/release/libkeyboard_phone.a" -lm -ldl -o "apk/lib/${k%:*}/libkeyboard.so"
done

# together
cp base.apk raw.apk
cp dex/classes.dex apk/
cp "$HERE/inter-LICENSE.txt" "$HERE/../../LICENSE" apk/licenses/
cp "$HERE/../words/LICENSE.txt" apk/licenses/words-LICENSE.txt
cp "$KEYS"/phone/{apache,unicode}-LICENSE.txt apk/licenses/
cp "$KEYS/phone/assets/emoji.txt" "$KEYS/data/en_US.words" apk/assets/
printf %s "${SERVER:-}" > apk/assets/server
printf %s "${LINK:-}" > apk/assets/link
cp "$HERE/../../web/first.js" apk/assets/ # what the pages of the first start say
find apk -exec touch -t 202001010000 {} +
(cd apk && find lib assets/en_US.words -type f | sort | zip -q -X -0 ../raw.apk -@ \
    && find classes.dex licenses assets/emoji.txt assets/first.js assets/server assets/link -type f | sort | zip -q -X -9 ../raw.apk -@)
"$TOOLS/zipalign" -P 16 4 raw.apk aligned.apk
key="$OUT/try-out.keystore"
[ -e "$key" ] || keytool -genkeypair -keystore "$key" -storepass throwaway -alias try -keyalg EC -groupname secp256r1 \
    -validity 10000 -dname 'CN=throwaway' > /dev/null 2>&1
"$TOOLS/apksigner" sign --ks "$key" --ks-pass pass:throwaway --v4-signing-enabled false --out "$OUT/messages.apk" aligned.apk
"$TOOLS/aapt2" dump badging "$OUT/messages.apk" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/may use: \1/p"
ls -l "$OUT/messages.apk" | awk '{print $9, $5}'
