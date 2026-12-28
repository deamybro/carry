# CARRY — cash that can move without internet


## v0.7 polish: full-cover testnet experiment

**[Run the new Cheat us demo, verify live transactions, and review its limitations](README-CHEAT-US.md).** The new browser experiment passed two intentional fork scenarios and an honest three-hop scenario: [CI and screenshots](https://github.com/deamybro/carry/actions/runs/52376526206), [complete live browser transaction evidence](full-cover-browser-evidence.json), and [testnet APK/Web build](https://github.com/deamybro/carry/actions/runs/52376812183). Uses four simulated devices, software keys and test XLM only; it is not a verified physical-device or hardware-backed test. The original wallet is separate.
CARRY is a prototype for transferring signed digital payment notes from phone to phone while the internet is unavailable. It is intended for market traders, travelers and communities with unreliable connectivity. **Testnet and simulated value only; do not use real funds.**

## v0.5: integrated Stellar testnet market (experimental)

The new **Stellar testnet** tab creates disposable testnet wallets, deploys the verified Soroban WASM, jointly enrolls market members, locks 0.1 test XLM notes, and supports offline forwarding plus online redemption or recipient-authorized return. The separate local lab still uses simulated dollars. No existing wallet or secrets are required. [Live integration workflow](https://github.com/deamybro/carry/actions/workflows/carry-v05.yml); [current status](docs/STATUS-v05.md). Inspect CI before assuming every integration test passed.

1. Open the tab on A and B (optionally C). Create a testnet wallet on each while online. A creates a market; B creates a join request, A approves it, B accepts the returned invitation and funds collateral. Repeat for C if available. Friendbot supplies free testnet XLM.
2. A locks 0.1 test XLM after members are admitted and bonded. Disconnect. B creates a receive request, A reviews and signs, then B verifies and receives. Repeat B → C offline. A signed note stays locked; unsigned reviews expire after 45 minutes.
3. Reconnect the current holder and redeem on Stellar, or authorize return to the previous holder. Verify the transaction link. Never infer non-delivery from silence.

The organizer certifies tags and signs backing receipts after reading confirmed contract state; offline recipients trust this organizer, not a Stellar light-client proof. Software keys can fork, collateral compensation is bounded, and v0.5 physical Android testing and independent hardware attestation are still required. Eight devices, five hops, three certified receiving tags per member, 24-hour spend window and seven-day dispute window. Testnet only.

## Try it

- [Live web demo](https://carry-offline-money-v02.mebostellamaris.chatgpt.site) (open while online once, then disconnect).
- [Verified GitHub Actions build #5](https://github.com/deamybro/carry/actions/runs/52164793836): web, debug APK, WASM and testnet receipt JSON artifacts.
- Android: download the debug APK artifact and extract the APK. A different debug signing certificate prevents upgrading an older installation in place. Preserve old demo data before uninstalling. Android hardware enforcement is not independently verified.

## How to run

Node 22+; tested with Node 24. Clone this repository, then:

```sh
npm ci && npm run build && npx vite preview --host 0.0.0.0 --port 4174
```

Run `npm test` for the 14 JavaScript tests. `node tests/browser.mjs` runs the offline Chromium regression (requires Chromium). On a phone, use the hosted HTTPS demo for service worker/camera support.

### Offline demo

1. Open separate browser profiles or devices. Wallet A exports the lab trust anchor. B and C join the same lab before issuing notes. Manually verify the anchor; this is local demo trust, not real asset issuance.
2. A issues a $5 simulated note; B creates a receive request. A reviews and signs a transfer, then B verifies it. QR, copied packet or file carries the signed evidence.
3. B can forward the note to C, even while all devices are offline. No internet is needed for note signature validation. The attack lab generates real conflicting software signatures and detects forks.
4. An unsigned review can be discarded or expires after 45 minutes. Starting a different review abandons the unsigned draft. A signed note cannot safely be automatically refunded: retry the original saved packet or obtain a recipient-authorized return. Absence of an acknowledgment is not proof of non-delivery.

## Stellar: independently runnable on-chain protocol

The older reserve contract and evidence live in `contracts/` and `testnet-evidence.json`. The new `market-contract/` uses Soroban native P-256 verification, domain-separated ownership chains, immutable payout accounts, joint admission authorization, SAC token collateral, replay protection and a bounded evidence/dispute window. Current ownership can authorize redemption or cancellation to the verified previous holder; the former owner's signature cannot recover principal. A stuck report has a delayed resolution window; absent or conflicting evidence may leave principal escrowed rather than create money.

The newer market testnet proof uses **disposable software keys, simulated device certificates and testnet XLM**. It is not the same as the local browser note format; the v0.5 market interface integrates these functions with an organizer-trusted testnet receipt model; the older local lab remains independent.

### Verified 27 December 2026

- GitHub Actions: all 3 jobs passed; 12 JavaScript tests, 6 Rust host tests, WASM compilation, debug APK compilation/signature verification. Local offline browser regression and two-way physical browser transfer also exercised.
- Contract: `CCCKAXQNGB63GCEFN2NASDMITARGORNFDQDNSUV66FZ45AKAK6FVE5GK`
- Deployment transaction: `4b613ba15a193a3d8fce0a56b7b3dd3fdb1df87f1f20abb1360bd1ba3245f548`
- Current recipient redemption: `0fbf1e48e8aad71f3066b66b689fb402b4a7ae3463651ecc2faa6f5f252c12af`
- Recipient-authorized cancellation: `9607b3cad163a80c5837f7dbcea1975868ecbc044b4a344847ec7e370b890606`
- 11 successful transaction receipts plus 3 rejected simulations (claim replay, prior owner cancellation, cancellation replay) in the [market evidence artifact](https://github.com/deamybro/carry/actions/runs/52164793836/artifacts/17997552648). Delayed disputes and collateral slashing were host-tested, not time-traveled on live testnet.

### Reproduce the market deployment

Use Rust stable, Stellar CLI 30.0.1 and testnet access. No existing wallet or secret required; the test generates disposable testnet accounts and uses Friendbot.

```sh
cd market-contract
cargo test --locked
stellar contract build --locked
cd ..
npm ci
CARRY_TESTNET_RUN=1 node scripts/market-testnet.mjs
```

The script writes `market-testnet-evidence.json`. Do not use mainnet. See [market contract notes](market-contract/README.md) and [workflow](.github/workflows/carry-build.yml).

### Android build

Use JDK 17, Android platform 35 and build-tools 35.0.0; then run:

```sh
npm ci
export ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
export ANDROID_BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
bash scripts/build-shell-apk.sh
```

Output: `android-shell/out/CARRY-debug.apk`. The lightweight WebView shell is the tested build route; the older Capacitor project is retained as source. The native Android diagnostic requests one-time use and collects certificates, but independent hardware attestation is unfinished.

## Limitations and remaining work

- The browser uses reusable software keys. Offline double spending cannot be prevented universally; the attack lab detects a fork when evidence meets. The market contract bounds compensation through pledged collateral; it is not a universal insurance guarantee. No Bluetooth gossip yet.
- Real independent hardware attestation, device revocation, trusted certificate issuance and physical testing of the new APK remain incomplete. A software-key test must not be advertised as hardware-secured.
- UI is currently a local demo and **not connected to testnet balances or the new market's settlement**. The new contract's workflow is reproducible separately.
- Interrupted signed packets may require recovery; never silently reissue principal. No production key-loss guarantee. Production TTL restoration and settlement operations still need review.
- Unaudited research prototype; do not deposit valuable assets.

Earlier status and architecture records: [v0.4](docs/STATUS-v04.md), [v0.3](docs/STATUS-v03.md), [market plan](docs/MARKET_PLAN.md), [wire format](docs/FORMAT.md). These are historical checkpoints and may predate the successful testnet run above.

