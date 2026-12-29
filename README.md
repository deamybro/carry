# CARRY — cash that can move without internet

> **Hackathon judges: this `polish` branch is the v0.8 submission candidate.** Use the local quickstart and the two clearly labelled testnet modes below. The historical hosted v0.2 demo, legacy simulated wallet and earlier v0.5 contract are different experiments. Testnet only.

## v0.8 — Independent offline wallets (current polish branch)

**Verified on Stellar testnet:** [30 JS tests, offline browser regression, and four independent live wallets](https://github.com/deamybro/carry/actions/runs/52412074903). Four isolated Chromium profiles independently funded and registered software P-256 keys, read the sealed circle and backed note from RPC, disconnected, transferred A → B → C → D, reloaded, rejected a duplicate, and recovered the original signed packet. A alone reconnected and submitted D's payout proof. The claim went to D; all four later waived, closed the note and released every reservation. **21 confirmed transactions**, separate from the 66 earlier v0.7 live fraud/honest transactions. [Claim transaction](https://stellar.expert/explorer/testnet/tx/92e3d3e458d0120d8b4b22cae92f6acc474d6489c7713634daf06b376321095e) · [Closure transaction](https://stellar.expert/explorer/testnet/tx/acfb0f38c34714c27d1fda06544f0315ecde58bcc7c8f966264e9b057dc99c1a) · [Live evidence + screenshots](https://github.com/deamybro/carry/actions/runs/52412074903/artifacts/18097688711).

**How to run (current version):** use Node 24 and run:

```sh
git clone --branch polish https://github.com/deamybro/carry.git
cd carry
npm ci && npm run build && npm run preview -- --port 4174
```

Open http://localhost:4174/ in four independent browser profiles, or install the separate **CARRY Devices** debug APK on Android. [Corrected APK and web build](https://github.com/deamybro/carry/actions/runs/52412113576). Static web hosting requires HTTPS for service worker and camera access; the public v0.2 demo below is NOT this version. No deployment of this new web build is claimed.

- **Offline market · independent devices** is the current live testnet wallet experiment.
- **Cheat us · live Stellar testnet demo** is the adversarial security lab (four simulated devices); it also offers recorded evidence if new testnet transactions cannot run.
- The generic Wallet / Send / Receive and 3-phone demo use legacy simulated value; they are not the current v0.8 contract.

Permanent evidence: [v0.8 independent wallets](full-cover-devices-evidence.json), [v0.7 fraud and honest scenarios](full-cover-browser-evidence.json). Deployed full-cover contract: `CDZI3MCHH5MKCHNNFGFUNAPNMUQVBXIUECFH5GJN4JL2SUUU32CUIN4G`.

1. Select **Offline market · independent devices**. A creates a circle online. Others process its invitation, return join requests, receive organizer approvals, then process the exact approvals to register their own software keys.
2. Each deposits 0.03 test XLM (disposable accounts use Friendbot). A loads 0.01 test XLM. Everyone refreshes their independently fetched Stellar snapshot while online. Four members reserve 0.03 each for one 0.01 note.
3. Disconnect. Recipient creates an offline receive request; sender reviews and signs; recipient processes signed packet. Repeat through three hops. Use QR, copied packet or file. Reload and replay to verify persistence and deduplication.
4. Final holder prepares claim; any connected member can courier the exact signed claim. It cannot redirect payout. Reconnect and refresh. Only after confirmed claims, members may knowingly waive remaining claims; close when eligible and verify released reservations.

**Security scope:** the full-cover contract compensates distinct registered claims within the pre-funded circle, not arbitrary strangers. Software WebCrypto keys are nonextractable in browser API but are not hardware-attested or guaranteed single-use. The offline snapshot relies on trusted RPC and can become stale; the contract adjudicates conflicting claims. A signed transfer cannot safely expire into a refund after 45 minutes; only an unsigned draft expires. The signed packet remains recoverable for its original recipient. Offline time cannot be cryptographically proved. Independent physical Android testing, delegated issuance integrated into full-cover, robust TTL/archival and an external audit remain unverified or unfinished. Test XLM only, no mainnet. The v0.7 **Cheat us** adversarial experiment below is separately verified; v0.8 integrated test exercised honest transfer, not independent-device fraud.



## v0.7 polish: full-cover testnet experiment

**[Run the new Cheat us demo, verify live transactions, and review its limitations](README-CHEAT-US.md).** The new browser experiment passed two intentional fork scenarios and an honest three-hop scenario: [CI and screenshots](https://github.com/deamybro/carry/actions/runs/52376526206), [complete live browser transaction evidence](full-cover-browser-evidence.json), and [testnet APK/Web build](https://github.com/deamybro/carry/actions/runs/52376812183). Uses four simulated devices, software keys and test XLM only; it is not a verified physical-device or hardware-backed test. The original wallet is separate.
CARRY is a prototype for transferring signed digital payment notes from phone to phone while the internet is unavailable. It is intended for market traders, travelers and communities with unreliable connectivity. **Testnet and simulated value only; do not use real funds.**

## v0.5: integrated Stellar testnet market (experimental)

The new **Stellar testnet** tab creates disposable testnet wallets, deploys the verified Soroban WASM, jointly enrolls market members, locks 0.1 test XLM notes, and supports offline forwarding plus online redemption or recipient-authorized return. The separate local lab still uses simulated dollars. No existing wallet or secrets are required. [Live integration workflow](https://github.com/deamybro/carry/actions/workflows/carry-v05.yml); [current status](docs/STATUS-v05.md). Inspect CI before assuming every integration test passed.

1. Open the tab on A and B (optionally C). Create a testnet wallet on each while online. A creates a market; B creates a join request, A approves it, B accepts the returned invitation and funds collateral. Repeat for C if available. Friendbot supplies free testnet XLM.
2. A locks 0.1 test XLM after members are admitted and bonded. Disconnect. B creates a receive request, A reviews and signs, then B verifies and receives. Repeat B → C offline. A signed note stays locked; unsigned reviews expire after 45 minutes.
3. Reconnect the current holder and redeem on Stellar, or authorize return to the previous holder. Verify the transaction link. Never infer non-delivery from silence.

The organizer certifies tags and signs backing receipts after reading confirmed contract state; offline recipients trust this organizer, not a Stellar light-client proof. Software keys can fork, collateral compensation is bounded, and v0.5 physical Android testing and independent hardware attestation are still required. Eight devices, five hops, three certified receiving tags per member, 24-hour spend window and seven-day dispute window. Testnet only.

## Historical v0.2/v0.5 demos and artifacts (not v0.8)

- [Historical v0.2 web demo — simulated value](https://carry-offline-money-v02.mebostellamaris.chatgpt.site) (open while online once, then disconnect).
- [Verified GitHub Actions build #5](https://github.com/deamybro/carry/actions/runs/52164793836): web, debug APK, WASM and testnet receipt JSON artifacts.
- Android: download the debug APK artifact and extract the APK. A different debug signing certificate prevents upgrading an older installation in place. Preserve old demo data before uninstalling. Android hardware enforcement is not independently verified.

## Legacy demo quickstart

Use the v0.8 quickstart above for the current submission. The following commands also expose the older experiments:

```sh
npm ci && npm run build && npx vite preview --host 0.0.0.0 --port 4174
```

Run `npm test` (30 tests in the current polish CI). For v0.8, the CI workflow runs `node tests/full-cover-devices-browser.mjs` against the Vite preview server. The legacy hosted demo is not the current testnet build.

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
- The legacy simulated wallet is **not connected to testnet settlement**. The v0.8 independent-device tab and separate v0.7 adversarial lab do use the full-cover testnet contract. They must not be confused with the legacy local demo.
- Interrupted signed packets may require recovery; never silently reissue principal. No production key-loss guarantee. Production TTL restoration and settlement operations still need review.
- Unaudited research prototype; do not deposit valuable assets.

Earlier status and architecture records: [v0.4](docs/STATUS-v04.md), [v0.3](docs/STATUS-v03.md), [market plan](docs/MARKET_PLAN.md), [wire format](docs/FORMAT.md). These are historical checkpoints and may predate the successful testnet run above.

