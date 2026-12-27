#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_JAR:?Set ANDROID_JAR to API 35 android.jar}"
: "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to the build-tools directory}"
cd "$(dirname "$0")/.."
T="$ANDROID_BUILD_TOOLS"; OUT="$(pwd)/android-shell/out"; mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/assets/public"
npm run build
cp -R dist/. "$OUT/assets/public/"
if command -v javac >/dev/null; then
 javac -source 8 -target 8 -classpath "$ANDROID_JAR" -d "$OUT/classes" android-shell/src/org/carry/cash/MainActivity.java
else
 : "${ECJ_JAR:?JDK or ECJ compiler required}"
 java -jar "$ECJ_JAR" -8 -bootclasspath "$ANDROID_JAR" -proc:none -d "$OUT/classes" android-shell/src/org/carry/cash/MainActivity.java
fi
(cd "$OUT/classes"; zip -q -r "$OUT/classes.jar" .)
"$T/d8" --lib "$ANDROID_JAR" --min-api 26 --output "$OUT/dex" "$OUT/classes.jar"
"$T/aapt" package -f -M android-shell/AndroidManifest.xml -I "$ANDROID_JAR" -A "$OUT/assets" -F "$OUT/unsigned.apk"
(cd "$OUT/dex"; "$T/aapt" add "$OUT/unsigned.apk" classes.dex)
"$T/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ ! -f "$OUT/debug.jks" ]; then keytool -genkeypair -keystore "$OUT/debug.jks" -storepass android -keypass android -alias androiddebugkey -dname "CN=CARRY debug" -keyalg RSA -keysize 2048 -validity 3650; fi
"$T/apksigner" sign --ks "$OUT/debug.jks" --ks-pass pass:android --key-pass pass:android --out "$OUT/CARRY-debug.apk" "$OUT/aligned.apk"
"$T/apksigner" verify --verbose "$OUT/CARRY-debug.apk"
