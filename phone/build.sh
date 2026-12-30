#!/usr/bin/env bash
# Builds the app with the tools of the Android SDK, the NDK, Rust and Node. It downloads nothing. The engines of the page have to be
# there already, which web/build.sh makes.
#
#   build.sh phone       for a phone
#   build.sh emulator    for the emulator. This one can be looked into from outside, which the tests need
#
# The app is signed with a key that is made here and is only good for trying it out. KEY says where it is, and OUT where
# everything else goes. A later version only installs over an earlier one if it has the same key.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK:-$HOME/Android/Sdk}"
TOOLS="${BUILD_TOOLS:-$SDK/build-tools/36.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
NDK="${ANDROID_NDK:-$SDK/ndk/26.3.11579264}"
export JAVA_HOME="${JDK:-$HOME/Android/jdk21}"
export PATH="$JAVA_HOME/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HERE/../target}"
OUT="${OUT:-$CARGO_TARGET_DIR/phone}"
KEY="${KEY:-$HOME/.local/share/allodial-suite-try/suite-try.keystore}"
debug=()
set -- "${1:-phone}"
case "$1" in
    phone) kind="arm64-v8a" target="aarch64-linux-android" name="allodial-suite.apk" ;;
    emulator) kind="x86_64" target="x86_64-linux-android" name="allodial-suite-emulator.apk" debug=(--debug-mode) ;;
    *) echo "build.sh [phone|emulator]"; exit 1 ;;
esac
for engine in engine.wasm meet/engine.wasm mail/engine.wasm; do
    [ -s "$HERE/../web/$engine" ] || { echo "web/$engine isn't there. web/build.sh makes it." >&2; exit 1; }
done
rm -rf "$OUT/work"
mkdir -p "$OUT/work"/{gen,classes,dex,signs,apk/lib/$kind,apk/licenses}
cd "$OUT/work"

# the resources, and R.java
node "$HERE/icons.mjs" signs
"$TOOLS/aapt2" compile --dir "$HERE/res" -o res.zip
"$TOOLS/aapt2" compile --dir signs -o signs.zip
# A meeting in a test goes to a server on this computer, which has no certificate.
cp "$HERE/AndroidManifest.xml" .
[ "$1" != emulator ] || sed -i 's/usesCleartextTraffic="false"/usesCleartextTraffic="true"/' AndroidManifest.xml
"$TOOLS/aapt2" link -o base.apk -I "$PLATFORM" --manifest AndroidManifest.xml --java gen "${debug[@]}" \
    --min-sdk-version 30 --target-sdk-version 36 --version-code "${CODE:-1}" --version-name 0.0.1 res.zip signs.zip

# the code
javac --release 17 -Xlint:all,-serial,-options,-deprecation,-this-escape -XDsuppressNotes -Werror -cp "$PLATFORM" -d classes \
    $(find gen "$HERE/src" "$HERE/../handover/src" -name '*.java')
"$TOOLS/d8" --release --min-api 30 --lib "$PLATFORM" --output dex $(find classes -name '*.class')

# the library
clang="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin" cc="$clang/${target}30-clang" upper="$(echo "$target" | tr a-z- A-Z_)"
export "CC_${target//-/_}=$cc" "AR_${target//-/_}=$clang/llvm-ar" "CARGO_TARGET_${upper}_LINKER=$cc"
(cd "$HERE/native" && cargo build --offline --release --target "$target")
echo '{ global: Java_*; local: *; };' > exports
"$cc" -O2 -fPIC -Wall -Wextra -shared -Wl,--version-script=exports -Wl,--gc-sections -Wl,-z,max-page-size=16384 \
    -Wl,--no-undefined -Wl,--build-id=none -s "$HERE/native/shim.c" "$CARGO_TARGET_DIR/$target/release/libsuite_phone.a" -lm -ldl \
    -o "apk/lib/$kind/libsuite.so"

# together
cp base.apk raw.apk
cp dex/classes.dex apk/
cp "$HERE/../LICENSE" apk/licenses/
find apk -exec touch -t 202001010000 {} +
(cd apk && find lib -type f | zip -q -X -0 ../raw.apk -@ && find classes.dex licenses -type f | sort | zip -q -X -9 ../raw.apk -@)
"$TOOLS/zipalign" -P 16 4 raw.apk aligned.apk
if [ ! -e "$KEY" ]; then
    mkdir -p "$(dirname "$KEY")"
    keytool -genkeypair -keystore "$KEY" -storepass throwaway -alias try -keyalg EC -groupname secp256r1 -validity 10000 -dname 'CN=throwaway' > /dev/null 2>&1
fi
"$TOOLS/apksigner" sign --ks "$KEY" --ks-pass pass:throwaway --v4-signing-enabled false --out "$OUT/$name" aligned.apk
"$TOOLS/aapt2" dump badging "$OUT/$name" | sed -n "s/^uses-permission[^:]*: name='\([^']*\)'.*/may use: \1/p"
"$TOOLS/apksigner" verify --print-certs "$OUT/$name" | sed -n 's/.*certificate SHA-256 digest: /signed with: /p'
ls -l "$OUT/$name" | awk '{print $9, $5}'
rm -rf "$OUT/work"
