//! Experimental full-cover circles. Testnet only; software keys, no chip guarantee.
#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, token, Address, Bytes, BytesN, Env, Vec};

const MAX_MEMBERS: u32 = 8;
const MAX_HOPS: u32 = 5;
const MAX_TAGS: u32 = 128;

#[contracttype]
#[derive(Clone, Debug)]
pub struct Circle {
    pub organizer: Address,
    pub members: Vec<Address>,
    pub sealed: bool,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Member {
    pub bond: i128,
    pub reserved: i128,
    pub flagged: bool,
    pub tags: Vec<BytesN<65>>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Tag {
    pub device: u32,
    pub key: BytesN<65>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Hop {
    pub next: Tag,
    pub challenge: BytesN<32>,
    pub sig: BytesN<64>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Step {
    pub digest: BytesN<32>,
    pub device: u32,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Claim {
    pub device: u32,
    pub trail: Vec<Step>,
    // None = principal; Some = proven first divergent signer.
    pub culprit: Option<u32>,
}
#[contracttype]
#[derive(Clone, Debug)]
pub struct Note {
    pub circle: u32,
    pub value: i128,
    pub reserve_each: i128,
    pub initial: Tag,
    pub spend_by: u64,
    pub claim_by: u64,
    pub members: u32,
    pub claims: Vec<Claim>,
    pub cleared: Vec<u32>,
    // 0 open, 1 principal paid, 2 closed, 3 unresolved principal held.
    pub status: u32,
}
#[contracttype]
#[derive(Clone)]
enum Key {
    Asset, Scope, Windows, Circle(u32), Member(u32,u32),
    Tag(u32,BytesN<65>), Note(BytesN<32>), Initial(BytesN<65>),
    NoteCount(u32), NoteIndex(u32,u32),
}

#[contract]
pub struct FullCover;

fn touch(e: &Env, k: &Key) {
    let max = e.storage().max_ttl();
    e.storage().persistent().extend_ttl(k, max/2, max);
    e.storage().instance().extend_ttl(max/2, max);
}
fn put<T: soroban_sdk::IntoVal<Env,soroban_sdk::Val>>(e: &Env,k: &Key,v: &T) {
    e.storage().persistent().set(k,v);
    touch(e,k);
}
fn circle(e: &Env,c: u32) -> Circle {
    let k=Key::Circle(c); let v=e.storage().persistent().get(&k).unwrap(); touch(e,&k); v
}
fn member(e: &Env,c: u32,d: u32) -> Member {
    let k=Key::Member(c,d); let v=e.storage().persistent().get(&k).unwrap(); touch(e,&k); v
}
fn note(e: &Env,id: &BytesN<32>) -> Note {
    let k=Key::Note(id.clone()); let v=e.storage().persistent().get(&k).unwrap(); touch(e,&k); v
}
fn scope(e: &Env) -> BytesN<32> { e.storage().instance().get(&Key::Scope).unwrap() }
fn windows(e: &Env) -> (u64,u64) { e.storage().instance().get(&Key::Windows).unwrap() }
fn payout(e: &Env,c: u32,d: u32) -> Address { circle(e,c).members.get(d).unwrap() }
fn transfer(e: &Env,from: &Address,to: &Address,amount: i128) {
    let asset: Address=e.storage().instance().get(&Key::Asset).unwrap();
    token::Client::new(e,&asset).transfer(from,to,&amount);
}
fn append<const N: usize>(e: &Env,b: &mut Bytes,v: &BytesN<N>) {
    b.append(&Bytes::from_array(e,&v.to_array()));
}
fn verify_tag(e: &Env,n: &Note,t: &Tag) {
    assert!(t.device<n.members,"not in note circle");
    let k=Key::Tag(n.circle,t.key.clone());
    let owner: Option<u32>=e.storage().persistent().get(&k);
    assert!(owner==Some(t.device),"tag not registered by owner");
    touch(e,&k);
}
fn genesis(e: &Env,id: &BytesN<32>,n: &Note) -> BytesN<32> {
    let mut b=Bytes::from_slice(e,b"CARRY/full-cover-genesis/v1");
    append(e,&mut b,&scope(e)); append(e,&mut b,id);
    b.extend_from_array(&n.circle.to_be_bytes());
    append(e,&mut b,&n.initial.key);
    e.crypto().sha256(&b).to_bytes()
}
fn header(e: &Env,id: &BytesN<32>,parent: &BytesN<32>,hop: u32,action: u8) -> Bytes {
    let mut b=Bytes::from_slice(e,b"CARRY/full-cover/v1");
    append(e,&mut b,&scope(e)); append(e,&mut b,id); append(e,&mut b,parent);
    b.extend_from_array(&hop.to_be_bytes()); b.push_back(action); b
}
fn hop_words(e: &Env,id: &BytesN<32>,p: &BytesN<32>,i: u32,t: &Tag,ch: &BytesN<32>) -> Bytes {
    let mut b=header(e,id,p,i,1); append(e,&mut b,&t.key);
    b.extend_from_array(&t.device.to_be_bytes()); append(e,&mut b,ch); b
}
fn path(e: &Env,id: &BytesN<32>,n: &Note,hops: &Vec<Hop>) -> (Tag,BytesN<32>,Vec<Step>,Vec<u32>) {
    assert!(hops.len()<=MAX_HOPS,"hop limit");
    let mut owner=n.initial.clone(); verify_tag(e,n,&owner);
    let mut parent=genesis(e,id,n);
    let mut trail=Vec::new(e); let mut seen=Vec::new(e); seen.push_back(owner.device);
    for (idx,h) in hops.iter().enumerate() {
        verify_tag(e,n,&h.next);
        assert!(!seen.contains(&h.next.device),"member already seen note");
        let digest=e.crypto().sha256(&hop_words(e,id,&parent,idx as u32+1,&h.next,&h.challenge));
        e.crypto().secp256r1_verify(&owner.key,&digest,&h.sig);
        parent=digest.to_bytes(); trail.push_back(Step{digest:parent.clone(),device:owner.device});
        owner=h.next; seen.push_back(owner.device);
    }
    (owner,parent,trail,seen)
}
fn divergence(a:&Vec<Step>,b:&Vec<Step>)->Option<u32> {
    for k in 0..a.len().min(b.len()) {
        let x=a.get(k).unwrap(); let y=b.get(k).unwrap();
        if x.digest!=y.digest { assert!(x.device==y.device,"different signer at shared prefix"); return Some(x.device); }
    }
    None
}

#[contractimpl]
impl FullCover {
    // Constructor sets immutable asset and clocks. No upgrade or admin withdrawal.
    pub fn __constructor(e:Env,asset:Address,spend:u64,dispute:u64){
        assert!(spend>0&&spend<=86_400&&dispute>0&&dispute<=604_800,"clock bounds");
        let mut b=Bytes::from_slice(&e,b"CARRY/full-cover-scope/v1");
        append(&e,&mut b,&e.ledger().network_id());
        b.append(&e.current_contract_address().to_string().to_bytes());
        e.storage().instance().set(&Key::Asset,&asset);
        e.storage().instance().set(&Key::Scope,&e.crypto().sha256(&b).to_bytes());
        e.storage().instance().set(&Key::Windows,&(spend,dispute));
    }
    pub fn get_scope(e:Env)->BytesN<32>{scope(&e)}
    pub fn get_windows(e:Env)->(u64,u64){windows(&e)}
    pub fn get_circle(e:Env,c:u32)->Circle{circle(&e,c)}
    pub fn get_member(e:Env,c:u32,d:u32)->Member{member(&e,c,d)}
    pub fn get_note(e:Env,id:BytesN<32>)->Note{note(&e,&id)}
    pub fn note_count(e:Env,c:u32)->u32{e.storage().persistent().get(&Key::NoteCount(c)).unwrap_or(0)}
    pub fn note_ids(e:Env,c:u32,start:u32,limit:u32)->Vec<BytesN<32>>{
        assert!(limit<=32,"page limit");
        let end=Self::note_count(e.clone(),c).min(start.checked_add(limit).unwrap());
        let mut ids=Vec::new(&e);
        for i in start..end {let k=Key::NoteIndex(c,i);ids.push_back(e.storage().persistent().get(&k).unwrap());touch(&e,&k);}
        ids
    }
    pub fn create(e:Env,c:u32,organizer:Address){
        organizer.require_auth(); assert!(!e.storage().persistent().has(&Key::Circle(c)),"circle exists");
        put(&e,&Key::Circle(c),&Circle{organizer,members:Vec::new(&e),sealed:false});
    }
    pub fn admit(e:Env,c:u32,owner:Address)->u32{
        let mut m=circle(&e,c);m.organizer.require_auth();owner.require_auth();
        assert!(!m.sealed&&m.members.len()<MAX_MEMBERS&&!m.members.contains(&owner),"admission closed or duplicate");
        let d=m.members.len();m.members.push_back(owner);
        put(&e,&Key::Circle(c),&m);
        put(&e,&Key::Member(c,d),&Member{bond:0,reserved:0,flagged:false,tags:Vec::new(&e)});d
    }
    // Owner registers each key; each key has exactly one member in this circle.
    pub fn my_tags(e:Env,c:u32,d:u32,keys:Vec<BytesN<65>>){
        payout(&e,c,d).require_auth(); let mut m=member(&e,c,d);
        assert!(!keys.is_empty()&&m.tags.len()+keys.len()<=MAX_TAGS,"tag count");
        for key in keys.iter(){
            assert!(key.to_array()[0]==4,"uncompressed P256 key");
            let k=Key::Tag(c,key.clone());
            assert!(!e.storage().persistent().has(&k),"key already registered");
            put(&e,&k,&d);m.tags.push_back(key);
        }
        put(&e,&Key::Member(c,d),&m);
    }
    pub fn deposit(e:Env,c:u32,d:u32,amount:i128){
        assert!(amount>0,"positive deposit"); let owner=payout(&e,c,d); owner.require_auth();
        let mut m=member(&e,c,d);m.bond=m.bond.checked_add(amount).unwrap();
        put(&e,&Key::Member(c,d),&m);transfer(&e,&owner,&e.current_contract_address(),amount);
    }
    pub fn withdraw(e:Env,c:u32,d:u32,amount:i128){
        let owner=payout(&e,c,d);owner.require_auth();let mut m=member(&e,c,d);
        assert!(amount>0&&amount<=m.bond-m.reserved,"collateral reserved");
        m.bond-=amount;put(&e,&Key::Member(c,d),&m);transfer(&e,&e.current_contract_address(),&owner,amount);
    }
    // Entire sealed circle is collateralized. A failed reservation is atomic.
    pub fn load(e:Env,c:u32,id:BytesN<32>,value:i128,initial:Tag){
        let mut m=circle(&e,c);let size=m.members.len();
        assert!((3..=MAX_MEMBERS).contains(&size)&&value>0,"circle or value");
        let owner=payout(&e,c,initial.device);owner.require_auth();
        let k=Key::Note(id.clone());let ik=Key::Initial(initial.key.clone());
        assert!(!e.storage().persistent().has(&k)&&!e.storage().persistent().has(&ik),"note or initial key reused");
        let held=value.checked_mul(i128::from(size-1)).unwrap();
        let (spend,dispute)=windows(&e);let spend_by=e.ledger().timestamp().checked_add(spend).unwrap();
        let n=Note{circle:c,value,reserve_each:held,initial,spend_by,claim_by:spend_by.checked_add(dispute).unwrap(),
            members:size,claims:Vec::new(&e),cleared:Vec::new(&e),status:0};
        verify_tag(&e,&n,&n.initial);
        for d in 0..size {
            let mut md=member(&e,c,d);
            assert!(!md.flagged&&!md.tags.is_empty()&&md.bond-md.reserved>=held,"insufficient qualified collateral");
            md.reserved+=held;put(&e,&Key::Member(c,d),&md);
        }
        m.sealed=true;put(&e,&Key::Circle(c),&m);put(&e,&k,&n);put(&e,&ik,&true);
        let i=Self::note_count(e.clone(),c);put(&e,&Key::NoteIndex(c,i),&id);put(&e,&Key::NoteCount(c),&i.checked_add(1).unwrap());
        transfer(&e,&owner,&e.current_contract_address(),value);
    }
    pub fn transfer_words(e:Env,id:BytesN<32>,hops:Vec<Hop>,next:Tag,challenge:BytesN<32>)->Bytes{
        let n=note(&e,&id);let(_,p,_,seen)=path(&e,&id,&n,&hops);
        assert!(n.status<=1&&hops.len()<MAX_HOPS&&!seen.contains(&next.device),"not spendable");
        verify_tag(&e,&n,&next);hop_words(&e,&id,&p,hops.len()+1,&next,&challenge)
    }
    pub fn claim_words(e:Env,id:BytesN<32>,hops:Vec<Hop>)->Bytes{
        let n=note(&e,&id);let(t,p,_,_)=path(&e,&id,&n,&hops);
        let mut b=header(&e,&id,&p,hops.len()+1,2);
        b.append(&payout(&e,n.circle,t.device).to_string().to_bytes());b
    }
    // Any courier can submit the terminal P256 signature. Only the payout address is paid.
    // First valid terminal claim receives principal; each distinct later claimant gets the note value
    // from a cryptographically proven first divergent signer, never merely a reported accusation.
    pub fn claim(e:Env,id:BytesN<32>,hops:Vec<Hop>,sig:BytesN<64>){
        let mut n=note(&e,&id);
        assert!(n.status<=1&&e.ledger().timestamp()<=n.claim_by,"claim window closed");
        let(t,p,mut trail,_)=path(&e,&id,&n,&hops);
        assert!(!n.cleared.contains(&t.device)&&!n.claims.iter().any(|c|c.device==t.device),"already claimed or waived");
        let to=payout(&e,n.circle,t.device);let mut b=header(&e,&id,&p,hops.len()+1,2);
        b.append(&to.to_string().to_bytes());let digest=e.crypto().sha256(&b);
        e.crypto().secp256r1_verify(&t.key,&digest,&sig);trail.push_back(Step{digest:digest.to_bytes(),device:t.device});
        if let Some(first)=n.claims.get(0){
            let d=divergence(&first.trail,&trail).expect("no conflicting terminal evidence");
            assert!(d!=t.device,"self compensation");
            let mut bad=member(&e,n.circle,d);bad.flagged=true;put(&e,&Key::Member(n.circle,d),&bad);
            n.claims.push_back(Claim{device:t.device,trail,culprit:Some(d)});
            put(&e,&Key::Note(id),&n);
        }else{
            n.status=1;n.claims.push_back(Claim{device:t.device,trail,culprit:None});
            put(&e,&Key::Note(id),&n);transfer(&e,&e.current_contract_address(),&to,n.value);
        }
    }
    // Explicit, irreversible waiver for this note only. Cannot waive for someone else.
    pub fn all_clear(e:Env,id:BytesN<32>,d:u32){
        let mut n=note(&e,&id);assert!(n.status==1&&d<n.members,"not payable");
        payout(&e,n.circle,d).require_auth();
        if !n.cleared.contains(&d){n.cleared.push_back(d);put(&e,&Key::Note(id),&n);}
    }
    // Claims accepted through claim_by inclusive; close strictly after, or unanimously waived.
    // Reserve covers at most N-1 distinct claims per culpable member, including cheat-first.
    pub fn close(e:Env,id:BytesN<32>){
        let mut n=note(&e,&id);
        assert!(n.status<=1&&(e.ledger().timestamp()>n.claim_by||(n.status==1&&n.cleared.len()==n.members)),"claim window remains");
        let mut payments=Vec::<(Address,i128)>::new(&e);
        for d in 0..n.members{
            let mut m=member(&e,n.circle,d);let mut charged=0i128;
            for c in n.claims.iter(){
                if c.culprit==Some(d){charged=charged.checked_add(n.value).unwrap();payments.push_back((payout(&e,n.circle,c.device),n.value));}
            }
            assert!(charged<=n.reserve_each&&m.reserved>=n.reserve_each,"reservation invariant");
            m.bond-=charged;m.reserved-=n.reserve_each;assert!(m.bond>=m.reserved&&m.reserved>=0,"bond invariant");
            put(&e,&Key::Member(n.circle,d),&m);
        }
        // No terminal proof: principal stays escrowed, never refunded merely on silence.
        n.status=if n.status==1{2}else{3};put(&e,&Key::Note(id),&n);
        for(to,value)in payments.iter(){transfer(&e,&e.current_contract_address(),&to,value);}
    }
}

#[cfg(test)]
mod tests;
