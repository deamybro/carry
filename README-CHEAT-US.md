# CARRY — Cheat us: full-cover testnet experiment (v0.7 polish)

CARRY explores cash-like offline payments backed by Stellar. A copied note can fork offline; the new contract does not pretend otherwise. It reserves enough collateral to compensate distinct registered claimants in a bounded circle, even if the cheater redeems first. This branch is experimental and uses test XLM only.

## Run the judge demo

```sh
git clone https://github.com/deamybro/carry.git
cd carry
git switch polish
npm ci
npm run dev
```

Open the printed local URL and choose **Cheat us · live Stellar testnet demo**. No real wallet or secrets required. Choose **Pay all three with the same note** (fraud) or **Pay honestly · three hops**. Prepare the circle online, disconnect networking for the local signing phase, reconnect to settle, and inspect/download evidence. Keep the tab open; the disposable keys are in memory. An explicit recorded fallback does not execute new transactions. Judges can verify the deployed testnet contract at [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDZI3MCHH5MKCHNNFGFUNAPNMUQVBXIUECFH5GJN4JL2SUUU32CUIN4G).

## What the chain enforces

- Fresh test-only circle with four authorized identities and distinct registered P-256 tags. Wallet signs the note's network/contract scope, note ID, previous digest, hop, recipient and challenge; claims bind the terminal payout address.
- 0.01 test XLM principal plus 0.03 test XLM per member (0.12 total bond) reserved before issuance. For N members and value V, reserve V × (N−1) per member, independent for each active note. This is intentionally capital intensive (13V for a four-member circle including principal).
- First valid terminal claim receives principal. Subsequent distinct registered claims are attributed to the first divergence; full face-value compensation comes from the responsible allocated bond. Replay and premature closing are rejected; early close requires all members' authenticated waivers after claims. At close the final balances, bond reservations and fraud flag are checked through RPC.
- Claim deadline enforced by the contract; actual offline signing time is not cryptographically provable. The demo enforces the spend deadline locally. This is bounded to the admitted circle, not arbitrary strangers or global offline cash.

## Tests and verification

- [Rust and original web CI](https://github.com/deamybro/carry/actions/runs/52365399991): 8 existing Rust host tests, 5 full-cover host tests, 19 JS tests and WASM build passed.
- [Original live contract test](https://github.com/deamybro/carry/actions/runs/52365733495): 32 successful testnet transactions, 3 rejected simulations; three victims fully compensated despite the cheater redeeming first.
- [Interactive browser CI](https://github.com/deamybro/carry/actions/runs/52376526206): mobile-width Chromium; repo tests/build, offline signing (`context.setOffline(true)`), then live testnet settlement. See the run for evidence JSON and screenshots.
- [Fraud run 1 — final settlement](https://stellar.expert/explorer/testnet/tx/a6bf4371bcb3b5d7cce3d150edc87f53cb70e62f4179c32f7683cfd929c817e3).
- [Fraud run 2 — final settlement](https://stellar.expert/explorer/testnet/tx/ad880a01ca874d302ed58e892ad9ba25e1f6ec367e54d3dd3f6b74f5c5d75e94).
- [APK/Web build](https://github.com/deamybro/carry/actions/runs/52376812183): signed debug APK with launcher icon, package `org.carry.cash.polish`, version `0.7.0-polish` installs alongside the original. It bundles this web demo. Static web distribution is ready to host; the new version is not publicly deployed.

## What is not verified / implemented

Four **simulated phones in one browser**, not independent physical devices or attested hardware. Software P-256 keys can be reused; the contract provides bounded compensation, not prevention. The previous QR wallet is a separate mode, not integrated with this full-cover contract. Independent authenticated snapshots, durable acceptance deduplication, hardware-backed signing, safely recovering interrupted transfers, and physical-device integration remain work. Offline timestamp claims cannot be trusted and settlement needs connectivity before expiration. No unconditional cancellation/refund on a local timer: the sender could sign, then recover money before the rightful receiver claims. Unclaimed principal recovery and TTL archival require further engineering. Members must preserve evidence, accept at most one copy per note, and not waive before checking claims. Delegated issuance from the earlier grant contract is separate, not wired to full-cover circles. No production security audit. No mainnet deployment, merge or hackathon submission.

## Local verification

`npm test && npm run build` runs software tests and produces `dist/`. Run the optional browser test against Vite preview port 4174 with `node tests/full-cover-browser.mjs`. Add `CARRY_LIVE=1` only to explicitly run the disposable testnet scenario. The Rust build and deployment procedure is in `full-cover-contract/README.md`.
