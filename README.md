# CARRY
One PWA + Capacitor Android project for transferable offline notes. Development checkpoint, NOT a production wallet.

## Run
Node 22+ (tested with Node 24).
```sh
npm ci
npm test
npm run build
npx vite preview --host 127.0.0.1 --port 4174
```
For browser testing, in a second shell run `node tests/browser.mjs` (requires Chromium, bundled Linux test browser may not run everywhere). Deploy `dist/` to an HTTPS static host. Open online once and wait for service worker activation before disconnecting. Camera requires permission. Native APK bundles the web build.

## Real local demo
1. Open three separate browser profiles/devices. Wallet A exports its lab trust anchor. B and C join that exact lab before issuing any notes. Manually verify the anchor; this is demo-only trust.
2. A issues a $5 demo note. B creates a receiving request and A signs a transfer to it. B verifies the signed note.
3. C creates a receiving request. B resends the received note to C while offline. No network is needed for signature validation. QR, copied packet or file can carry the packet. V2 splits long QR packets into numbered parts; legacy JSON input remains supported.
4. Attack lab creates genuine conflicting ECDSA signatures, detects a fork, and rejects amount tampering.

Amounts in the browser lab are cents of fictitious demo value. No deposits, reserves or blockchain settlement occur in the UI. Do not use real funds.

## APK
Install Android Studio and the SDK matching android/variables.gradle, JDK supported by the generated Capacitor Gradle project, and accept Android SDK licenses. Set ANDROID_HOME/ANDROID_SDK_ROOT. 
```sh
npm ci
npm run android
cd android
./gradlew assembleDebug
```
APK output: android/app/build/outputs/apk/debug/app-debug.apk. On Windows run gradlew.bat instead. Device tab runs a native Android 12+ single-use-key diagnostic. Native note keys are generated with Android Keystore and single-use requests; attestation certificates are collected, NOT independently verified. Do not label any note hardware-secured. The diagnostic and native path require physical-device testing. Bluetooth transport, certificate verification and background gossip are not implemented. QR/copy/file transfer are the shared transport.

## Stellar testnet
Reserve draft locks a single SAC asset on issuance, stores immutable note data in persistent storage, checks P-256 ownership signatures using the native Soroban host and marks a note consumed before releasing tokens. It uses a network/contract-derived domain. Redemption binds the final destination. Use SDK version in Cargo.toml and compatible Stellar CLI.
```sh
cd contracts
stellar contract build
cd ..
# funded disposable TESTNET account only:
export TESTNET_SECRET=...
node scripts/testnet.mjs
```
Script attempts upload, deploy, lock, two-hop redemption, replay rejection and records only successful transaction receipts. Defaults to native testnet XLM SAC; can specify TESTNET_ASSET. This script is separate from the local browser lab. Do not use mainnet credentials. The testnet certificate issuance service and web live funding/redeeming UI are not yet integrated.

## Security / remaining work
- No pure browser prevention of double-spending. A software key can fork. Detection requires conflicting evidence; no on-chain dispute payout yet.
- Signed ownership certificate requires a trusted issuer to check actual on-chain backing before issuance. The browser's lab issuer is not that service. Build and independently verify a production issuer and certified key inventory.
- Transfer and redemption use the same domain-separated current owner key; local journal locks before signing. Crash after signing but before persistence can strand value. Native journal recovery is limited to a durably saved signature; otherwise a stuck claim is still PLANNED.
- Real hardware support requires independent attestation (hardware-enforced usage count, trusted boot, cert chain, revocation), anti-replay and device tests. A feature flag is insufficient. Mixed software/hardware paths never gain retroactively verified status.
- Offline expiry uses local clocks, which are untrusted; enforce network deadlines at redemption when implementing safe recovery. No expiry reclaim implemented.
- Persistent ledger entries can archive. Plan restoration and TTL budgeting; never delete redeemed markers while claims can exist. No collateral, dispute window, slashing, or issuer-clawback protection.
- Browser storage is not a trusted security boundary. Do not load meaningful funds; no audit.
- Native APK builds and physical devices are separate verification gates. See evidence notes.

## Current checkpoint
See EVIDENCE.md and testnet-evidence.json for the actual results. The Soroban build and testnet proof succeeded. The previous alternative API 35 WebView APK was compiled and debug-signed; its build script is in scripts/build-shell-apk.sh. The Capacitor project is retained as the normal longer-term build path. Neither Android hardware behavior nor a production issuer was tested.

## 0.2 checkpoint (27 December 2026)
Read [status](docs/STATUS.md), [decisions](docs/DECISIONS.md), [protocol format](docs/FORMAT.md), [market plan](docs/MARKET_PLAN.md) and [evidence](docs/EVIDENCE.md). This is a new source checkpoint, **not a new APK or deployment**. All UI balances are simulated. The three-phone demo is local and is not connected to the existing reserve. For a real Android update use the shell route from scripts/build-shell-apk.sh; the Capacitor plugin is legacy and does not have the upgraded diagnostic. The new shell requires compilation with Android API 35 and a compatible JDK, and must be retested physically. The original signed APK remains a separate previous checkpoint. Use the same private debug signing key if upgrading in place; never include it in public source.

## v0.3 recovery update
See [v0.3 status](docs/STATUS-v03.md) and the separate [Soroban demo market draft](market-contract/README.md). A signed transfer remains locked, with exact packet available from Transfers; receiver acknowledgment is bound to an independent receipt key. The market contract uses a separate test-only domain and is not compiled, deployed or integrated yet.

## v0.4 — Safe 45-minute review expiry
See [status](docs/STATUS-v04.md) and [demo market](market-contract/README.md). GitHub Actions build workflow is in `.github/workflows/carry-build.yml`. The market smoke test is opt-in and unexecuted. Signed transfers do not auto-refund; the cooperative on-chain cancellation requires a current recipient signature.
