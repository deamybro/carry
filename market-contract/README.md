# CARRY demo market contract (draft, uncompiled)

This is a separate testnet/simulation domain. It never accepts the live hardware-attestation trust domain and must not be deployed or presented as production money. The original reserve is unchanged in `../contracts`.

## Intended behavior

- Immutable jointly authorized market device registrations, unique payout address in a bounded market of up to eight devices.
- Checker signs tags with demo-only scope, market, device, P-256 key and expiry; contract verifies Ed25519 certificate. The checker is a trusted simulator. No independent Android attestation here.
- Each note locks principal and reserves one note-value from each eligible device's existing collateral. The eligible set is frozen at issuance. Total outstanding reservations limit online load, and underfunded/flagged devices are excluded.
- Five signed hops; final signature must use last tag and exact registered payout. First valid terminal claim pays principal. Reports are accepted until seven days after the one-day spend period.
- A stuck report requires the registered payout account's auth and verified trail, after spend expiry. It is delayed, and a valid terminal signature takes priority. Only a unique maximal prefix-compatible stuck trail can recover after the window. No claim or conflicting stuck branches leave principal in unresolved escrow (status 3). A claimant may lie about being stuck; an offline successor must claim within the window.
- Subsequent valid terminal trails prove divergence and flag signer devices. Compensation is grouped by first divergence against the paid path, paid only from that device's reserved bond, capped at one note-value, split among distinct victim device IDs. It does not undo principal. Other observed divergence points are flagged but not independently compensated. Bounded market and claim set limit resources. This is not unlimited loss insurance.
- Persistent entries have TTL extension. Restoration/maintenance and actual resource costs need testnet validation. Do not delete note IDs / spent markers.
- Cross-note reuse of a receiving tag before connectivity, certificate revocation, lost all evidence, fairness under colluding recipients, multiple nested fork economics and partial collateral coverage remain risks. No production claim; separate hardware gate remains required.

## Run when the toolchain is available

```sh
cd market-contract
cargo test --locked -- --nocapture
rustup target add wasm32v1-none
cargo build --locked --release --target wasm32v1-none
```

Source tests cover delayed recovery, terminal override, downstream fork attribution, collateral withdrawal lock, forged terminal signatures, unresolved escrow, and replay/closure. These Rust tests were authored but NOT run. No market WASM artifact exists in this checkpoint. Use the Stellar testnet only and verify all observed transaction hashes before making claims. The web demo has a different protocol scope/format and is not integrated with this draft yet.

## v0.4 cooperative cancellation
The current receiving tag can sign a domain-separated terminal cancellation (action 3), paying the immediately previous holder's immutable registered Stellar address. It cannot be signed with the previous sender's key. The note must have at least one verified hop; the same principal cannot be paid twice. A conflicting terminal signature is treated as fork evidence. This is an online cash-out/refund, not reactivating the same spent note offline. The 45-minute timeout only releases an unsigned local review; it does not alter signed ownership or accelerate the contract's dispute window. Two more host tests cover the timeout and recipient-authorized cancellation; not executed yet.

After successful Rust tests and Wasm compilation, the separate script may be run with explicit opt-in:
```sh
npm ci
CARRY_TESTNET_RUN=1 node scripts/market-testnet.mjs
```
This script creates disposable testnet accounts via Friendbot and attempts contract deployment, joint market admission, collateral, normal claim and cooperative refund, checking rejection of old-owner authorization and replay at simulation. It contains no personal wallet seed, and no new receipt exists until a real transaction completes. The script has only been syntax/API-export checked, not run against Stellar. No mainnet path is provided.
