#!/usr/bin/env bash
# Builds the app with the tools of the Android SDK, the NDK and Rust. It downloads nothing.
#
#   build.sh [phone|emulator]     both kinds of processor if nothing is given
#
# The app is signed with a key that is made here and is only good for trying it out. OUT says where everything goes.
# Only a build for the emulator alone can be debugged. With such a one on a real phone, a cable would be enough to read the notes.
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
debug=()
case "${1:-both}" in
    phone) kinds="arm64-v8a:aarch64-linux-android" ;;
    emulator) kinds="x86_64:x86_64-linux-android" debug=(--debug-mode) ;;
    both) kinds="arm64-v8a:aarch64-linux-android x86_64:x86_64-linux-android" ;;
    *) echo "build.sh [phone|emulator]"; exit 1 ;;
esac
rm -rf "$OUT/work"
mkdir -p "$OUT/work"/{gen,classes,dex,apk/lib,apk/licenses}
cd "$OUT/work"

# the resources, and R.java
"$TOOLS/aapt2" compile --dir "$HERE/res" -o res.zip
"$TOOLS/aapt2" link -o base.apk -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" --java gen "${debug[@]}" \
    --min-sdk-version 30 --target-sdk-version 36 --version-code 1 --version-name 0.0.1 res.zip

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
        "$CARGO_TARGET_DIR/$target/release/libmessages_phone.a" -lm -ldl -o "apk/lib/${k%:*}/libmessages.so"
done

# together
cp base.apk raw.apk
cp dex/classes.dex apk/
cp "$HERE/inter-LICENSE.txt" "$HERE/../../LICENSE" apk/licenses/
cp "$HERE/../words/LICENSE.txt" apk/licenses/words-LICENSE.txt
find apk -exec touch -t 202001010000 {} +
(cd apk && find lib -type f | sort | zip -q -X -0 ../raw.apk -@ && find classes.dex licenses -type f | sort | zip -q -X -9 ../raw.apk -@)
"$TOOLS/zipalign" -P 16 4 raw.apk aligned.apk
key="$OUT/try-out.keystore"
[ -e "$key" ] || keytool -genkeypair -keystore "$key" -storepass throwaway -alias try -keyalg EC -groupname secp256r1 \
    -validity 10000 -dname 'CN=throwaway' > /dev/null 2>&1
"$TOOLS/apksigner" sign --ks "$key" --ks-pass pass:throwaway --v4-signing-enabled false --out "$OUT/messages.apk" aligned.apk
"$TOOLS/aapt2" dump badging "$OUT/messages.apk" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/may use: \1/p"
ls -l "$OUT/messages.apk" | awk '{print $9, $5}'
