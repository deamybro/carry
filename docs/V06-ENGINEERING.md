# CARRY v0.6 experimental engineering audit

Base: v0.5.1 main c80febbd175c2c797823f16de32b990b9450bc44. Separate deployment and branch only; no migration of the existing contract. This is a testnet-only simulated device domain, not hardware-secured money.

| Capability | v0.5.1 | v0.6 change |
| --- | --- | --- |
| Delegated issuance | Each loader authorizes their own funding | Head pre-escrows budget; distinct operator authorized for issue_grant only; cap, immutable allowed members, starting device, issuance deadline and hop limit |
| Exposure | Note value reserved per eligible member | Strict allowlist; every member must be fully reserved before a grant note exists; budget, reservations and note creation atomic |
| Programmable notes | Fixed five hops, eligible snapshot and windows | Immutable per-note hop limit enforced in contract; signed receipt binds policy, payout addresses, load tx and scope; offline verifier rejects unknown member, changed receipt and extra hop |
| Fraud | Terminal forks identify first divergence and compensate within reserve | Permissionless report_fork verifies conflicting signed outgoing paths, flags signer, records proof indicator; no payout without terminal claimant evidence |
| Interrupted transfer | Receiver-authorized return; unsigned stuck prefix had delayed payout | Never pay an unsigned prefix, even after expiry; unresolved principal held; signed packet retry or explicit recipient surrender |
| Device security | Organizer-certified software keys; diagnostic not verified | Unchanged; no hardware claim |

## Invariants and limits

- Each issued note has exactly one principal held by contract until first valid terminal claim. Grant funding and issuing are atomic in separate invocations. Revocation refunds unused budget only. Existing notes cannot be revoked remotely.
- For each member, reserved <= bond. Each grant locks value times the number of admitted recipients as collateral; this is intentionally conservative and capital-intensive. Compensation is capped at one note-value per culpable member, split between distinct eligible victims with submitted terminal evidence. Total victim losses can exceed compensation. First terminal claim wins principal, not proof of real-world chronological ownership; nested forks are not guaranteed fully compensated.
- Transfer-only fork proof is meaningful cryptographic evidence of conflicting signed actions, not proof of loss. Reporting flags a device for future issuance, not an instant refund or slashing payment. Offline devices cannot know later revocation or later reports. No automatic 45-minute refunds after signing; silence is ambiguous.
- A signed policy receipt is a trusted organizer assertion over confirmed on-chain state, **not a light-client inclusion proof**. The offline time check depends on local clock; spend deadlines cannot be proven from offline signatures alone. On-chain settlement enforces claim window and hop/member constraints. Allowed membership is grant-level and immutable; no arbitrary programmable code in offline notes. 
- Software keys can be copied, reused across notes and forked. Independent Android KeyMint attestation chain, trusted roots, verified hardware enforcement of usageCountLimit=1, key provisioning per note, revocation, secure clock, and real-device multi-hop tests are not completed. Browser notes never qualify as verified hardware. Never use real funds.
- Persistent ledger entries and instance TTL need upkeep and restoration. Archive recovery, keeper and unresolved principal governance are not implemented. Existing notes from older WASM cannot be imported because policy is missing; fresh deployment only.

## Stellar resources

- [Protocol 27 delegated authentication](https://developers.stellar.org/docs/build/smart-contracts/example-contracts/delegate-auth): useful for a custom smart-account signer policy. Here the operator uses require_auth with a stored prepaid mandate. This is **application-level delegation**, not implementation of Protocol 27's delegated authentication mechanism.
- [Protocol 30](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide): official current protocol reference. Native Soroban P-256 verification, SAC and atomic transaction rollback are the relevant primitives; ML-DSA, ZK and muxed contract addresses are not needed for this proof.
- [Storage](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage): persistent entries can be archived; a live operator must maintain TTL.
- [Bank of England offline experiment](https://www.bankofengland.co.uk/report/2025/digital-pound-experiment-report-offline-payments): onward offline transfer is not globally novel; the research contribution here is programmable treasury issuance and transparently bounded collateral with Stellar adjudication.

## Reproduce

From repository root, Node 24, Rust stable and Stellar CLI 30.0.1:
```sh
npm ci
npm test
node --test tests/grant-wire.test.mjs
(cd market-contract && cargo test --locked && stellar contract build --locked)
CARRY_TESTNET_RUN=1 node scripts/market-testnet.mjs
```

The script generates disposable testnet accounts and writes market-testnet-evidence.json with confirmed transaction hashes and separate simulation rejections. The new grant wire module is a CLI/test harness, not wired to v0.5.1's installed APK or hosted web UI. The testnet script uses test XLM, not live USDC. The new Rust tests require CI compilation; no new live hashes are claimed until CI returns evidence.
