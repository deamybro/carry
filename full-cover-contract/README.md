# CARRY — Full-cover circles (experimental)

Separate polish branch; preserves v0.5.1 and v0.6. Soroban SDK 30.1.0, Stellar CLI 30.0.1, testnet XLM only.

## Design

A sealed circle of 3–8 mutually admitted identities registers owner-authorized P-256 tags. Each note reserves its face value times (N−1) against **each member**, plus one escrowed principal. Ownership paths cannot revisit a member. Anyone may courier a signed terminal proof for the recorded payee. First valid claim receives principal; later distinct claims prove a divergent signer and receive their value from that member's allocated bond at close. An authenticated, irrevocable per-note waiver allows unanimous early close.

For four members and a 100-unit note, 300 units per member (1,200 total plus 100 principal) must be locked. Each active note consumes additional capacity. Released reserve remains in the bond until withdrawn.

## Limitations

Honest members must accept a note number at most once, protect keys, preserve a valid terminal proof, claim before expiry, and not waive compensation before settlement. Software signatures do not prevent offline forks. Local timestamps cannot prove actual offline signing time. Unclaimed principal stays escrowed if no terminal proof exists. TTL archive handling remains open. A member can reserve already-deposited collateral for a note, which may lock others' available bonds until close; explicit UX disclosure or additional consent is needed. Independent network snapshots, durable browser storage, per-note acceptance deduplication, hardware attestation, and the interactive browser demo are not yet integrated. The v0.6 delegated-grant mechanism is separate. No upgrade or admin withdrawal is implemented; this is not an audit or an unconditional loss guarantee.

## Run

From the repo root, install Rust stable and Stellar CLI 30.0.1:

```sh
cp market-contract/Cargo.lock full-cover-contract/Cargo.lock
cargo test --locked --manifest-path full-cover-contract/Cargo.toml
(cd full-cover-contract && stellar contract build --locked)
npm ci && npm test && npm run build
```

Explicitly opt into a fresh disposable testnet deployment:

```sh
CARRY_TESTNET_RUN=1 node scripts/full-cover-testnet.mjs
```

The harness computes signing bytes locally and compares them to the live contract before signing; this is not a real offline phone test. It records hashes in full-cover-testnet-evidence.json.

## Evidence

[Build CI](https://github.com/deamybro/carry/actions/runs/52365399991): 8 existing Rust tests, 5 full-cover host tests, 19 JS tests, WASM compile and web build passed. [Testnet verification](https://github.com/deamybro/carry/actions/runs/52365733495): inspect run and evidence artifact. No mainnet deployment, merge or hackathon submission.
