# CARRY evidence — 27 December 2026

## Verified
- Node protocol suite: passed (P-256 signing, multi-hop transfer, certificate tampering, scope and expiration, wrong owner, repeated message vs conflicting fork).
- Chromium three-context test: two transfers while all contexts offline; sender and intermediary balance $0, final recipient $5; offline reload and actual fork detection passed. Uses copied packets, not physically scanned QR codes or phones.
- Vite production build: passed.
- Soroban reserve: compiled WASM with Rust 1.101.0, soroban-sdk 25.3.1.
- Stellar testnet proof: compiled contract deployed; testnet native XLM SAC locked and released after two transfers; replay was rejected at simulation (not an included failed transaction). See testnet-evidence.json. This proof uses a script and software keys, not APK hardware.
- API 35 standalone Android WebView shell compiled and debug-signed; apksigner verified v2/v3 signature schemes. APK has the same web assets and a native single-use P-256 key bridge. No physical phone test performed.

## Not verified or incomplete
- Hosted production URL, browser live funding/redemption, issuance authority, on-chain fraud adjudication, bonding, Bluetooth/gossip, independently validated hardware attestation, native app runtime, real QR camera, recovery/TTL operations are missing or unverified. The browser test is a lab, not a financial wallet.
- Capacitor's Gradle build failed due to environment network/SDK restrictions; the packaged APK instead uses a minimal Android WebView wrapper serving bundled assets from a restricted local HTTPS origin. It is not a release-signed APK. Do not use real assets.

## APK build fallback
Use API 35 platform and build-tools, and JDK or ECJ compiler:
```sh
export ANDROID_JAR=/path/to/android-35/android.jar
export ANDROID_BUILD_TOOLS=/path/to/35.0.0
# ECJ_JAR is required only if javac is unavailable.
./scripts/build-shell-apk.sh
```
Output is android-shell/out/CARRY-debug.apk. Keep signing keys private; a new debug signature requires uninstalling an old differently signed package before updating.
