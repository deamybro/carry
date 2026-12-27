//! Throwaway experiment: a note that belongs to a key which can sign ONCE. The chip is simulated here; the contract is real code.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token::TokenClient, xdr::ToXdr, Address, Bytes, BytesN, Env, Vec};
#[contracterror] #[derive(Clone, Copy, Debug, PartialEq)] pub enum No { NoNote = 1, TooManyHops = 2, Closed = 3, TooEarly = 4, SameClaim = 5, Expired = 6, WeakTrail = 7 }
#[contracttype] #[derive(Clone)] pub struct Hop { pub next: BytesN<65>, pub device: u32, pub chip: bool, pub cert: BytesN<64>, pub sig: BytesN<64> }
#[contracttype] #[derive(Clone)] pub struct Note { pub value: i128, pub key: BytesN<65>, pub device: u32, pub chip: bool, pub back: Address, pub expiry: u64, pub paid: bool }
#[contracttype] #[derive(Clone)] pub struct Claim { pub path: Vec<(BytesN<32>, u32)>, pub to: Address }
#[contracttype] pub enum K { Coin, Checker, N(u32), Bond(u32), First(u32), Until(u32), Extra(u32), Cheat(u32), Home(u32), Stuck(u32) }
pub const HOPS: u32 = 5;
#[contract] pub struct Carry;
#[contractimpl] impl Carry {
    pub fn __constructor(e: Env, coin: Address, checker: BytesN<32>) { let s = e.storage().instance(); s.set(&K::Coin, &coin); s.set(&K::Checker, &checker); }
    fn coin(e: &Env) -> TokenClient<'_> { TokenClient::new(e, &e.storage().instance().get(&K::Coin).unwrap()) }
    pub fn cert_words(e: Env, key: BytesN<65>, device: u32, chip: bool) -> Bytes { let mut b = Bytes::from_slice(&e, b"one-time key"); b.append(&e.current_contract_address().to_xdr(&e)); b.append(&key.into()); b.append(&device.to_xdr(&e)); b.append(&chip.to_xdr(&e)); b }
    fn certified(e: &Env, key: &BytesN<65>, device: u32, chip: bool, cert: &BytesN<64>) { let c: BytesN<32> = e.storage().instance().get(&K::Checker).unwrap(); e.crypto().ed25519_verify(&c, &Self::cert_words(e.clone(), key.clone(), device, chip), cert); }
    pub fn bond(e: Env, who: Address, device: u32, n: i128) { who.require_auth(); Self::coin(&e).transfer(&who, &e.current_contract_address(), &n); let s = e.storage().persistent(); let had: i128 = s.get(&K::Bond(device)).unwrap_or(0); s.set(&K::Bond(device), &(had + n)); }
    pub fn load(e: Env, who: Address, id: u32, value: i128, key: BytesN<65>, device: u32, chip: bool, cert: BytesN<64>, expiry: u64) { who.require_auth(); Self::certified(&e, &key, device, chip, &cert); assert!(!e.storage().persistent().has(&K::N(id))); Self::coin(&e).transfer(&who, &e.current_contract_address(), &value); e.storage().persistent().set(&K::N(id), &Note { value, key, device, chip, back: who, expiry, paid: false }); }
    pub fn start(e: Env, id: u32) -> BytesN<32> { e.crypto().sha256(&(e.current_contract_address(), id).to_xdr(&e)).to_bytes() }
    pub fn words(e: Env, prev: BytesN<32>, next: Bytes) -> BytesN<32> { let mut b: Bytes = prev.into(); b.append(&next); e.crypto().sha256(&b).to_bytes() }
    /// the last holder brings the whole trail. His own key's single use is "pay me at this address".
    pub fn claim(e: Env, id: u32, hops: Vec<Hop>, to: Address, last: BytesN<64>) -> Result<i128, No> {
        let s = e.storage().persistent(); let n: Note = s.get(&K::N(id)).ok_or(No::NoNote)?; let now = e.ledger().timestamp(); let n_value = n.value;
        if hops.len() > HOPS { return Err(No::TooManyHops) } if now > n.expiry { return Err(No::Expired) }
        let (mut key, mut dev, mut h) = (n.key.clone(), n.device, Self::start(e.clone(), id)); let mut path = Vec::new(&e); let mut strong = n.chip;
        for x in hops.iter() { Self::certified(&e, &x.next, x.device, x.chip, &x.cert); let mut b: Bytes = h.into(); b.append(&x.next.clone().into()); let m = e.crypto().sha256(&b); e.crypto().secp256r1_verify(&key, &m, &x.sig); h = m.to_bytes(); path.push_back((h.clone(), dev)); key = x.next; dev = x.device; strong &= x.chip; }
        let mut b: Bytes = h.into(); b.append(&to.clone().to_xdr(&e)); let m = e.crypto().sha256(&b); e.crypto().secp256r1_verify(&key, &m, &last); path.push_back((m.to_bytes(), dev));
        match s.get::<_, Claim>(&K::First(id)) {
            None => { s.set(&K::First(id), &Claim { path, to }); s.set(&K::Until(id), &n.expiry); if strong { let mut n = n; n.paid = true; s.set(&K::N(id), &n); Self::coin(&e).transfer(&e.current_contract_address(), &s.get::<_, Claim>(&K::First(id)).unwrap().to, &n.value) } Ok(n_value) }
            Some(f) => { if now > s.get(&K::Until(id)).unwrap() { return Err(No::Closed) } if f.path == path { return Err(No::SameClaim) }
                // the first place where the two trails split names the phone that signed twice
                let mut i = 0; while i < f.path.len() && i < path.len() && f.path.get(i) == path.get(i) { i += 1 } let bad = path.get(i).ok_or(No::SameClaim)?.1; s.set(&K::Cheat(bad), &true);
                // the cheat may not cash his own copy: the person he paid goes first
                if path.len() == i + 1 { return Err(No::Closed) } if f.path.len() == i + 1 && !n.paid { s.set(&K::First(id), &Claim { path, to }); return Ok(n.value) }
                let mut ex: Vec<BytesN<32>> = s.get(&K::Extra(id)).unwrap_or(Vec::new(&e)); let me = path.last().unwrap().0; if ex.contains(&me) { return Err(No::SameClaim) } ex.push_back(me); s.set(&K::Extra(id), &ex);
                let pot: i128 = s.get(&K::Bond(bad)).unwrap_or(0); let pay = pot.min(n.value); s.set(&K::Bond(bad), &(pot - pay)); if pay > 0 { Self::coin(&e).transfer(&e.current_contract_address(), &to, &pay) } Ok(pay) } } }
    /// the address a phone may be paid at when it is not able to sign any more (set before going offline)
    pub fn home(e: Env, device: u32, to: Address) { let s = e.storage().persistent(); to.require_auth(); assert!(!s.has(&K::Home(device))); s.set(&K::Home(device), &to) }
    /// STUCK MONEY: the chip used its one signature, then the phone died before saving it. The holder shows the trail that ends with him.
    /// Nothing is paid now. If somebody further down the trail claims before the time limit, that person is paid and this counts for nothing.
    pub fn stuck(e: Env, id: u32, hops: Vec<Hop>) -> Result<(), No> { let s = e.storage().persistent(); let n: Note = s.get(&K::N(id)).ok_or(No::NoNote)?; if n.paid { return Err(No::Closed) } if e.ledger().timestamp() > n.expiry { return Err(No::Expired) } if hops.len() > HOPS { return Err(No::TooManyHops) }
        let (mut key, mut dev, mut h, mut strong) = (n.key.clone(), n.device, Self::start(e.clone(), id), n.chip); for x in hops.iter() { Self::certified(&e, &x.next, x.device, x.chip, &x.cert); let mut b: Bytes = h.into(); b.append(&x.next.clone().into()); let m = e.crypto().sha256(&b); e.crypto().secp256r1_verify(&key, &m, &x.sig); h = m.to_bytes(); key = x.next; dev = x.device; strong &= x.chip } if !strong { return Err(No::WeakTrail) }
        let had: Option<(u32, u32)> = s.get(&K::Stuck(id)); if had.map(|x| hops.len() > x.0).unwrap_or(true) { s.set(&K::Stuck(id), &(hops.len(), dev)) } Ok(()) }
    pub fn finish(e: Env, id: u32) -> Result<(), No> { let s = e.storage().persistent(); let mut n: Note = s.get(&K::N(id)).ok_or(No::NoNote)?; if n.paid { return Err(No::Closed) } let now = e.ledger().timestamp(); let to = match s.get::<_, Claim>(&K::First(id)) { Some(c) => { if now <= s.get(&K::Until(id)).unwrap() { return Err(No::TooEarly) } c.to } None => { if now <= n.expiry { return Err(No::TooEarly) } match s.get::<_, (u32, u32)>(&K::Stuck(id)) { Some((_, d)) => s.get(&K::Home(d)).unwrap_or(n.back.clone()), None => n.back.clone() } } }; n.paid = true; s.set(&K::N(id), &n); Self::coin(&e).transfer(&e.current_contract_address(), &to, &n.value); Ok(()) }
    pub fn cheat(e: Env, device: u32) -> bool { e.storage().persistent().has(&K::Cheat(device)) }
}
#[cfg(test)] mod test { extern crate std; use super::*; use std::{println, vec::Vec as V, cell::Cell}; use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey}; use ed25519_dalek::Signer; use soroban_sdk::{testutils::{Address as _, Ledger}, token::StellarAssetClient};
    const DAY: u64 = 86_400;
    /// `chip` = the secure chip enforces one use (simulated). Without it a copied phone keeps signing.
    struct Key { k: SigningKey, dev: u32, chip: bool, used: Cell<bool> }
    struct W { e: Env, id: Address, coin: Address, ck: ed25519_dalek::SigningKey }
    impl W { fn new() -> W { let e = Env::default(); e.mock_all_auths(); e.ledger().with_mut(|l| { l.timestamp = 100 * DAY; l.min_persistent_entry_ttl = 9_000_000; l.max_entry_ttl = 9_500_000; }); let coin = e.register_stellar_asset_contract_v2(Address::generate(&e)).address(); let ck = ed25519_dalek::SigningKey::from_bytes(&[5; 32]); let id = e.register(Carry, (coin.clone(), BytesN::from_array(&e, &ck.verifying_key().to_bytes()))); W { e, id, coin, ck } }
        fn c(&self) -> CarryClient<'_> { CarryClient::new(&self.e, &self.id) }
        fn rich(&self) -> Address { let a = Address::generate(&self.e); StellarAssetClient::new(&self.e, &self.coin).mint(&a, &1000); a }
        fn bal(&self, a: &Address) -> i128 { TokenClient::new(&self.e, &self.coin).balance(a) }
        fn key(&self, seed: u8, dev: u32, chip: bool) -> Key { Key { k: SigningKey::from_bytes(&[seed; 32].into()).unwrap(), dev, chip, used: Cell::new(false) } }
        fn pk(&self, k: &Key) -> BytesN<65> { let p = k.k.verifying_key().to_encoded_point(false); let mut a = [0u8; 65]; a.copy_from_slice(p.as_bytes()); BytesN::from_array(&self.e, &a) }
        fn cert(&self, k: &Key) -> BytesN<64> { let w: V<u8> = self.c().cert_words(&self.pk(k), &k.dev, &k.chip).iter().collect(); BytesN::from_array(&self.e, &self.ck.sign(&w).to_bytes()) }
        fn sign(&self, k: &Key, m: &BytesN<32>) -> Option<BytesN<64>> { if k.chip && k.used.get() { return None } k.used.set(true); let s: Signature = k.k.sign_prehash(&m.to_array()).unwrap(); let s = s.normalize_s().unwrap_or(s); let mut a = [0u8; 64]; a.copy_from_slice(&s.to_bytes()); Some(BytesN::from_array(&self.e, &a)) }
        fn pass(&self, h: &mut BytesN<32>, from: &Key, to: &Key) -> Option<Hop> { let m = self.c().words(h, &self.pk(to).into()); let sig = self.sign(from, &m)?; *h = m; Some(Hop { next: self.pk(to), device: to.dev, chip: to.chip, cert: self.cert(to), sig }) }
        fn end(&self, h: &BytesN<32>, k: &Key, to: &Address) -> Option<BytesN<64>> { let m = self.c().words(h, &to.clone().to_xdr(&self.e)); self.sign(k, &m) }
        fn load(&self, id: u32, who: &Address, k: &Key) { self.c().load(who, &id, &100, &self.pk(k), &k.dev, &k.chip, &self.cert(k), &(self.e.ledger().timestamp() + 30 * DAY)); }
        fn hops(&self, v: V<Hop>) -> Vec<Hop> { let mut o = Vec::new(&self.e); for x in v { o.push_back(x) } o }
        fn days(&self, d: u64) { self.e.ledger().with_mut(|l| l.timestamp += d * DAY) } }
    #[test] fn stuck_money() { println!(); let go = || { let w = W::new(); let ada = w.rich(); let k: V<Key> = (1..=3).map(|i| w.key(i, i as u32, true)).collect(); w.load(1, &ada, &k[0]); let bob = Address::generate(&w.e); w.c().home(&2, &bob); let mut h = w.c().start(&1); let p1 = w.pass(&mut h, &k[0], &k[1]).unwrap(); (w, ada, bob, k, h, p1) };
        { let (w, ada, _bob, _k, _h, _p) = go(); w.days(31); w.c().finish(&1); assert_eq!(w.bal(&ada), 1000); println!("   before: Bob's phone dies while signing -> his 100 goes back to ADA, who already spent it. That was a real gap."); }
        { let (w, ada, bob, _k, _h, p) = go(); w.c().stuck(&1, &w.hops(std::vec![p])); assert!(w.c().try_finish(&1).is_err()); w.days(31); w.c().finish(&1); assert_eq!((w.bal(&bob), w.bal(&ada)), (100, 900)); assert!(w.c().try_finish(&1).is_err()); println!("   now: Bob reports it, waits for the time limit, and gets his 100. Paid once only."); }
        { let (w, ada, bob, k, mut h, p) = go(); let p2 = w.pass(&mut h, &k[1], &k[2]).unwrap(); let cyn = Address::generate(&w.e); let l = w.end(&h, &k[2], &cyn).unwrap(); w.c().stuck(&1, &w.hops(std::vec![p.clone()])); w.c().claim(&1, &w.hops(std::vec![p.clone(), p2]), &cyn, &l); assert_eq!((w.bal(&cyn), w.bal(&bob), w.bal(&ada)), (100, 0, 900)); w.days(31); assert!(w.c().try_finish(&1).is_err()); assert!(w.c().try_stuck(&1, &w.hops(std::vec![p])).is_err()); println!("   Bob lies: he paid Cyn but says 'stuck'. Cyn claims in time: Cyn 100, Bob 0."); }
        { let (w, _ada, bob, k, mut h, p) = go(); let cyn = Address::generate(&w.e); w.c().home(&3, &cyn); let p2 = w.pass(&mut h, &k[1], &k[2]).unwrap(); w.c().stuck(&1, &w.hops(std::vec![p.clone(), p2])); w.c().stuck(&1, &w.hops(std::vec![p])); w.days(31); w.c().finish(&1); assert_eq!((w.bal(&cyn), w.bal(&bob)), (100, 0)); println!("   Bob and Cyn both say 'stuck': the longer trail wins, whatever the order."); }
        { let (w, _ada, bob, _k, _h, p) = go(); w.days(31); assert!(w.c().try_stuck(&1, &w.hops(std::vec![p])).is_err()); assert_eq!(w.bal(&bob), 0); println!("   Report after the time limit: refused."); } }
    #[test] fn one_tag_two_payers() { println!(); let w = W::new(); let (ada, abe) = (w.rich(), w.rich()); let (a, b, c) = (w.key(1, 1, true), w.key(2, 2, true), w.key(3, 3, true)); w.load(1, &ada, &a); w.load(2, &abe, &b); let shop = Address::generate(&w.e); let mut h1 = w.c().start(&1); let p1 = w.pass(&mut h1, &a, &c).unwrap(); let mut h2 = w.c().start(&2); let _p2 = w.pass(&mut h2, &b, &c).unwrap(); let l = w.end(&h1, &c, &shop).unwrap(); w.c().claim(&1, &w.hops(std::vec![p1]), &shop, &l); assert!(w.end(&h2, &c, &shop).is_none()); assert_eq!(w.bal(&shop), 100); println!("   shop shows the SAME tag to two payers: it cashes 100, and the second 100 is locked, because the tag is used up. No new money appears."); }
}
