# Current evidence
- Android attestation source: https://developer.android.com/privacy-and-security/security-key-attestation
- ASN.1 authorization list and tag 405: https://source.android.com/docs/security/features/keystore/attestation
- Installed QR encoder: node_modules/qrcode/lib/browser.js; scan implementation: node_modules/jsqr.
- Node test command: npm test.
- Production bundle command: npm run build.
- Browser test command: start static HTTP server on loopback in same shell, CARRY_TEST_PORT=<port> node tests/browser.mjs. Test contexts go offline explicitly.
- Build environment check: bash scripts/check-build-env.sh.
- Original testnet contract and transaction receipts remain in EVIDENCE.md and testnet-evidence.json. They verify the previous reserve only, not the current market architecture.

## Observed results (27 December 2026)
- npm test: 8 passed, 0 failed. Includes actual raster QR decode of every five-hop frame.
- npm run build: success.
- CARRY_TEST_PORT=4182 node tests/browser.mjs: PASS: offline three-context two-hop transfer, return to A, offline reload, actual fork test, offline one-page 3-phone demonstration.
- Environment check: MISSING cargo, rustc, stellar, javac, ANDROID_JAR, Android build-tools/apksigner.
- No new APK signature verification, no real phone test, no market-contract test or deployment this turn.
