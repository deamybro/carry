# Current format (demo lab and original reserve)
All integers are unsigned big endian. P-256 uncompressed public keys are 65 bytes; signatures are raw 64-byte r||s, normalized to low-s. Scope is 32 bytes. Note ID and parent hash are 32 bytes.
- Genesis: SHA256(ASCII CARRY/genesis/v1 || scope || noteID || initial public key).
- Transfer: ASCII CARRY/v1 || scope || noteID || parent || hop:u32 || action:01 || next public key || random challenge:32. The next parent is SHA256(message).
- Redemption: identical header with action:02, target is a 56-byte Stellar G/C address, and challenge is 32 zero bytes.
- Lab issuance certificate: ASCII CARRY/issue/v1 || scope || noteID || initial owner || amount:u64 || expiry:u64 || maxHops:u32. Local lab authority is not trusted on-chain.
- CARRY2 transport: prefix CARRY2: followed by URL-safe base64, no padding. Tag byte 1 anchor (scope, issuer), 2 request (scope, recipient key, challenge), 3 note (scope, note ID, owner, amount:u64, expiry:u64, maxHops:u8, issuance signature, chain count:u8; each hop parent, next key, challenge, signature). Hop index implicit. Maximum 5 hops. Long packets split into C2F:<16 hex digest prefix>:<1-based index>:<count>:<segment>. Verify checksum and all signed data after assembly.
- Future certified market version must use a separate domain and independent attestation signer. Do not reuse the demo scope or claim it verifies device certificates.
