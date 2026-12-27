# CARRY checkpoint — 27 December 2026
Real-hardware gate: **BLOCKED**. The phone owner's original diagnostic reported one successful signature, then failure, and hardwareFeature=false. This does not establish hardware-backed enforcement. The updated diagnostic source exports attestation and checks local usageCountLimit, including concurrent signatures and repeated runs. It is not compiled in this session. A candidate is not a verified PASS. Independent certificate chain, challenge, revocation and boot / application identity checks are still required.

## Demo-only implementation
- TESTED LOCALLY: compact CARRY2 binary packets and multi-part QR collector, with legacy JSON input.
- TESTED LOCALLY: valid A → B → A → B returns, duplicate rejection and signed-outgoing-prefix enforcement.
- TESTED LOCALLY: five-hop packet codec, mixed-frame rejection, duplicate/out-of-order frames, tamper rejection, original three-context offline browser transfer.
- WRITTEN: native persistent intent / signature journal and local diagnostic upgrade, not compiled or device-tested here.
- SIMULATED: browser and Android protocol-lab notes, no live funding or hardware guarantee. Three-phone simulator uses real local cryptographic operations and simulated wallet lock, not hardware. The separate wallet tab keeps its local journal.
- WORKS ON TESTNET (previous checkpoint only): basic reserve contract, issuance and two-hop redemption. See original evidence. No upgraded market/deposit contract has been deployed.
- BLOCKED: Rust reference tests and native Android compilation; this session lacks cargo, rustc, Stellar CLI, Android API jar, Android build-tools, and javac.

## Next gate
Build updated shell APK using the local debug signing key from the earlier build if preserving installed data. Do not clear the app or uninstall on the phone to get an update. Test on both physical phones and one eligible device if available. Stop before implementing the real-market admission/settlement system until qualification is verified. For the hackathon, the separate demo-only path can be presented honestly, but the prototype is not a complete implementation of the build brief.
- Final run: all 8 Node test cases passed, including raster QR encode/decode for five hops. Expanded browser test passed returning the note to A and executing the three-phone simulation while offline.
