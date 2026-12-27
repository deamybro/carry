# CARRY v0.3 checkpoint · 27 December 2026

## Real user test
Owner reports laptop ↔ phone web transfers succeeded in both directions. Owner also reports interruption leaves neither wallet with a spendable balance. This is a user-reported physical-device test, not an independently witnessed hardware-attestation test. The earlier release already retains exact signed packets; the v0.3 UI exposes them explicitly so this state is not silent.

## Local and published
- 9 Node test cases passed, including interrupted handoff, structured-clone reload, exact resend, cryptographic acknowledgment, receipt tampering rejection, duplicate rejection, and onward transfer using the unconsumed ownership key.
- Playwright offline three-context transfer, return to A, page reload, signed delivery receipts, actual fork test and one-page three-phone demonstration passed.
- Production build passed. Public web deployment succeeded at https://carry-offline-money-v02.mebostellamaris.chatgpt.site (source site commit d7cd84a40fd66eb0ecab0b1b6add1718504dafab).
- The app remains a local-money simulation; a receipt is acknowledgment, not final settlement or proof of secure hardware. An old v0.2 request has no receipt key, but its signed packet can still be resent exactly.
- No new APK compiled. Android, Rust and Stellar compilers unavailable. Do not uninstall the old APK.
- The original reserve testnet receipts remain unchanged. New market contract is WRITTEN, not compiled, tested, deployed or UI-integrated.

## Recovery behavior
1. Before signing, review exact note and recipient key. Changing the request invalidates review.
2. Signing locks the note. Persist the journal and signed packet before display.
3. If QR delivery fails: sender Transfers → Resend exact packet. Receiver uses the original request (saved) and verifies all packet parts. No second spend.
4. Receiver may send a cryptographic acknowledgment. It uses an independent software key committed to by the original request challenge; it does not use the one-time ownership key. It proves an acknowledgment was signed, not that a malicious device durably persisted it.
5. If receiver actually received the note and sender retries, duplicate verification adds zero value; receiver can reopen their receipt.
6. If signing failed before a packet was persisted, recovery can attempt the original intent only. Native failure after the one-time key was consumed can require future on-chain recovery. No offline cancel or automatic refund; lack of acknowledgment is not proof of non-delivery.
7. If every record is lost, no protocol can infer the actual offline recipient. Keep escrow unresolved rather than mint a duplicate or refund a previous holder without evidence.

## Next
Run market host tests and compile WASM using Rust and matching SDK; add separate devnet/testnet deployment script and certificate service; integrate exact market signing format in Android & browser demo, deploy on testnet and verify. Real app remains gated on independent attestation and secure-hardware device qualification.
