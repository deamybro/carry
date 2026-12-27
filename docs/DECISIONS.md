# Design decisions
- Preserve the existing testnet reserve protocol and evidence unchanged. No new contract IDs or deployment claims.
- The V2 QR transport is binary and unsigned as a transport; the signed payload remains CARRY/v1. Every reconstructed note is verified. Fragment checksum is for accidental corruption only.
- An incoming returning note must extend the exact outgoing intent recorded for the last local spend and be received against a new owned request. Signature bytes are not the identity of an intent. Historical entries unavailable from older installations fail closed.
- Before signing, persist the intended recipient and note lock. After signing, persist the signature and then show the QR. In native code, the exact same message retrieves its prior signature, never invokes the key again. A crash between use and durable signature storage is marked stuck; recovery requires future on-chain adjudication.
- A local DER diagnostic reads the Android extension only to classify candidates. It does not trust or validate the Android certificate chain. No real offline spending is enabled.
- Preserve the old Capacitor source as legacy; the Android WebView shell is the route for the next diagnostic APK. The old Capacitor bridge lacks the new native journal and local attestation parsing.
- The attached brief sets the real-hardware gate before the full app. Do not bypass it just to make the deadline.
