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
# Package CARRY branding as a fallback vector and an adaptive launcher icon.
RES="$OUT/launcher-res"
mkdir -p "$RES/drawable" "$RES/mipmap-anydpi" "$RES/mipmap-anydpi-v26" "$RES/values"
cat > "$RES/values/launcher.xml" <<'XML'
<resources><color name="carry_launcher_background">#172B26</color></resources>
XML
cat > "$RES/mipmap-anydpi/ic_launcher.xml" <<'XML'
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="128" android:viewportHeight="128">
    <path android:fillColor="#172B26" android:pathData="M0,0h128v128h-128z"/>
    <path android:fillColor="#00000000" android:strokeColor="#DCF6A4" android:strokeWidth="10" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="M92,36H58a28,28 0,1 0,0 56h34M70,52l16,12 -16,12"/>
</vector>
XML
cat > "$RES/drawable/carry_launcher_foreground.xml" <<'XML'
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="128" android:viewportHeight="128">
    <group android:pivotX="64" android:pivotY="64" android:scaleX="0.70" android:scaleY="0.70">
        <path android:fillColor="#00000000" android:strokeColor="#DCF6A4" android:strokeWidth="10" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="M92,36H58a28,28 0,1 0,0 56h34M70,52l16,12 -16,12"/>
    </group>
</vector>
XML
cat > "$RES/mipmap-anydpi-v26/ic_launcher.xml" <<'XML'
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/carry_launcher_background"/>
    <foreground android:drawable="@drawable/carry_launcher_foreground"/>
</adaptive-icon>
XML
sed -e 's|android:versionCode="5"|android:versionCode="6"|' -e 's|android:versionName="0.5.0"|android:versionName="0.5.1"|' -e 's|<application android:label="CARRY"|<application android:label="CARRY" android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher"|' android-shell/AndroidManifest.xml > "$OUT/AndroidManifest.xml"
"$T/aapt" package -f -M "$OUT/AndroidManifest.xml" -S "$RES" -I "$ANDROID_JAR" -A "$OUT/assets" -F "$OUT/unsigned.apk"
(cd "$OUT/dex"; "$T/aapt" add "$OUT/unsigned.apk" classes.dex)
"$T/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ ! -f "$OUT/debug.jks" ]; then keytool -genkeypair -keystore "$OUT/debug.jks" -storepass android -keypass android -alias androiddebugkey -dname "CN=CARRY debug" -keyalg RSA -keysize 2048 -validity 3650; fi
"$T/apksigner" sign --ks "$OUT/debug.jks" --ks-pass pass:android --key-pass pass:android --out "$OUT/CARRY-debug.apk" "$OUT/aligned.apk"
"$T/apksigner" verify --verbose "$OUT/CARRY-debug.apk"

# Fail if the packaged launcher icon is missing.
"$T/aapt" dump badging "$OUT/CARRY-debug.apk" | tee "$OUT/apk-badging.txt"
grep -q 'application-icon-' "$OUT/apk-badging.txt"
grep -q 'ic_launcher' "$OUT/apk-badging.txt"
