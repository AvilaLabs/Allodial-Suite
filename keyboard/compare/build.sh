#!/usr/bin/env bash
# Builds the field and the fingers that try keyboards in an emulator, into OUT/fingers.apk.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_SDK:-$HOME/Android/Sdk}"
TOOLS="${BUILD_TOOLS:-$SDK/build-tools/36.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
export JAVA_HOME="${JDK:-$HOME/Android/jdk21}"
export PATH="$JAVA_HOME/bin:$PATH"
OUT="${OUT:-${CARGO_TARGET_DIR:-$HERE/../../target}/keyboard-fingers}"
rm -rf "$OUT/work"
mkdir -p "$OUT/work/classes"
cd "$OUT/work"
"$TOOLS/aapt2" link -o raw.apk -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" --debug-mode \
    --min-sdk-version 30 --target-sdk-version 35 --version-code 1 --version-name 1
javac --release 17 -Xlint:-options -cp "$PLATFORM" -d classes "$HERE"/src/org/avilalabs/fingers/*.java
"$TOOLS/d8" --min-api 30 --lib "$PLATFORM" --output . $(find classes -name '*.class')
zip -q raw.apk classes.dex
"$TOOLS/zipalign" 4 raw.apk aligned.apk
key="$OUT/fingers.keystore"
[ -e "$key" ] || keytool -genkeypair -keystore "$key" -storepass throwaway -alias try -keyalg EC -groupname secp256r1 \
    -validity 10000 -dname 'CN=throwaway' > /dev/null 2>&1
"$TOOLS/apksigner" sign --ks "$key" --ks-pass pass:throwaway --v4-signing-enabled false --out "$OUT/fingers.apk" aligned.apk
echo "$OUT/fingers.apk"
