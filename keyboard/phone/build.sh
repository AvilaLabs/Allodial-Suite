#!/usr/bin/env bash
# Builds the app with the tools of the Android SDK, the NDK and Rust. It downloads nothing.
#
#   build.sh [phone|emulator]     both kinds of processor if nothing is given
#
# It needs the language in WORDS, which keyboard/data/SOURCES.md says how to make, or takes it from keyboard/data. The app is signed with KEY, which is
# made here if it isn't there and is only good for trying the app out. OUT says where everything goes.
# With TRY=1 the settings let you change what is still being tried out, and the app can be looked into with the tools for that.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK:-$HOME/Android/Sdk}"
TOOLS="${BUILD_TOOLS:-$SDK/build-tools/36.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
NDK="${ANDROID_NDK:-$SDK/ndk/26.3.11579264}"
export JAVA_HOME="${JDK:-$HOME/Android/jdk21}"
export PATH="$JAVA_HOME/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HERE/../../target}"
OUT="${OUT:-$CARGO_TARGET_DIR/keyboard-phone}"
WORDS="${WORDS:-$HERE/../data/en_US.words}"
[ -e "$WORDS" ] || { echo "there is no language at $WORDS"; exit 1; }
case "${1:-both}" in
    phone) kinds="arm64-v8a:aarch64-linux-android" ;;
    emulator) kinds="x86_64:x86_64-linux-android" ;;
    both) kinds="arm64-v8a:aarch64-linux-android x86_64:x86_64-linux-android" ;;
    *) echo "build.sh [phone|emulator]"; exit 1 ;;
esac
rm -rf "$OUT/work"
mkdir -p "$OUT/work"/{gen,classes,dex,apk/lib,apk/assets/licenses}
cd "$OUT/work"

# the resources, and R.java
"$TOOLS/aapt2" compile --dir "$HERE/res" -o res.zip
"$TOOLS/aapt2" link -o base.apk -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" --java gen \
    --min-sdk-version 30 --target-sdk-version 36 --version-code 1 --version-name 0.0.1 ${TRY:+--debug-mode} res.zip

# the code
javac --release 17 -Xlint:all,-serial,-options,-deprecation,-this-escape -XDsuppressNotes -Werror -cp "$PLATFORM" -d classes \
    $(find gen "$HERE/src" -name '*.java')
"$TOOLS/d8" --release --min-api 30 --lib "$PLATFORM" --output dex $(find classes -name '*.class')

# the library
clang="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin"
for k in $kinds; do
    target="${k#*:}" cc="$clang/${k#*:}30-clang"
    name="$(echo "$target" | tr a-z- A-Z_)"
    export "CC_${target//-/_}=$cc" "AR_${target//-/_}=$clang/llvm-ar" "CARGO_TARGET_${name}_LINKER=$cc"
    (cd "$HERE/native" && cargo build --offline --release --target "$target")
    mkdir -p "apk/lib/${k%:*}"
    echo '{ global: Java_*; local: *; };' > exports
    "$cc" -O2 -fPIC -Wall -Wextra -shared -Wl,--version-script=exports -Wl,--gc-sections -Wl,-z,max-page-size=16384 \
        -Wl,--no-undefined -Wl,--build-id=none -s "$HERE/native/shim.c" \
        "$CARGO_TARGET_DIR/$target/release/libkeyboard_phone.a" -lm -ldl -o "apk/lib/${k%:*}/libkeyboard.so"
done

# Together. The language isn't pressed together, so that the phone can map it as it lies there.
cp base.apk raw.apk
cp dex/classes.dex apk/
cp "$HERE"/*-LICENSE.txt "$HERE/../../LICENSE" apk/assets/licenses/
cp "$HERE/assets/emoji.txt" apk/assets/
cp "$WORDS" apk/assets/en_US.words
find apk -exec touch -t 202001010000 {} +
(cd apk && find lib assets/en_US.words -type f | sort | zip -q -X -0 ../raw.apk -@ \
    && find classes.dex assets -type f ! -name '*.words' | sort | zip -q -X -9 ../raw.apk -@)
"$TOOLS/zipalign" -P 16 4 raw.apk aligned.apk
key="${KEY:-$OUT/try-out.keystore}"
[ -e "$key" ] || keytool -genkeypair -keystore "$key" -storepass throwaway -alias try -keyalg EC -groupname secp256r1 \
    -validity 10000 -dname 'CN=throwaway' > /dev/null 2>&1
"$TOOLS/apksigner" sign --ks "$key" --ks-pass pass:throwaway --v4-signing-enabled false --out "$OUT/keyboard.apk" aligned.apk
"$TOOLS/aapt2" dump badging "$OUT/keyboard.apk" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/may use: \1/p"
ls -l "$OUT/keyboard.apk" | awk '{print $9, $5}'
