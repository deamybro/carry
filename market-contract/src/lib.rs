//! SIMULATED device certificates only. Separate contract and domain from the production gate.
//! v0.6 experimental treasury grants; simulated device certificates, testnet only.
#![no_std]
use soroban_sdk::{contract,contractimpl,contracttype,token,Address,Bytes,BytesN,Env,Vec};

const SPEND:u64=86_400;
const DISPUTE:u64=7*86_400;
const MAX_DEVICES:u32=8;
const MAX_HOPS:u32=5;
#[contracttype]
#[derive(Clone)]
pub struct Market {pub head:Address,pub devices:Vec<u32>}
#[contracttype]
#[derive(Clone)]
pub struct Device {pub pay_to:Address,pub bond:i128,pub reserved:i128,pub flagged:bool}
#[contracttype]
#[derive(Clone)]
pub struct Tag {pub device:u32,pub key:BytesN<65>,pub until:u64,pub cert:BytesN<64>}
#[contracttype]
#[derive(Clone)]
pub struct Hop {pub next:Tag,pub challenge:BytesN<32>,pub sig:BytesN<64>}
#[contracttype]
#[derive(Clone)]
pub struct Step {pub digest:BytesN<32>,pub device:u32}
#[contracttype]
#[derive(Clone)]
pub struct Claim {pub trail:Vec<Step>,pub device:u32,pub terminal:bool}
#[contracttype]
#[derive(Clone)]
pub struct Note {
 pub market:u32,pub value:i128,pub initial:Tag,pub spend_by:u64,pub claim_by:u64,
 pub eligible:Vec<u32>,pub first:Vec<Claim>,pub others:Vec<Claim>,pub stuck:Vec<Claim>,
 // 0=open, 1=principal paid, 2=closed, 3=unresolved principal held.
 pub status:u32
}
/// Immutable, prepaid delegated issuance mandate: operator never gets treasury token authority.
#[contracttype]
#[derive(Clone)]
pub struct Grant {
 pub operator:Address,pub start:u32,pub allowed:Vec<u32>,pub remaining:i128,
 pub cap:i128,pub issue_by:u64,pub max_hops:u32,pub revoked:bool
}
#[contracttype]
#[derive(Clone)]
enum K {Asset,Checker,Scope,M(u32),D(u32,u32),N(BytesN<32>),Initial(BytesN<65>),G(u32,u32),Limit(BytesN<32>),Fork(BytesN<32>,u32)}
#[contract]
pub struct DemoMarket;

fn append<const N:usize>(e:&Env,b:&mut Bytes,x:&BytesN<N>){b.append(&Bytes::from_array(e,&x.to_array()));}
fn num(b:&mut Bytes,n:u32){b.extend_from_array(&n.to_be_bytes());}
fn scope(e:&Env)->BytesN<32>{e.storage().instance().get(&K::Scope).unwrap()}
fn asset(e:&Env)->Address{e.storage().instance().get(&K::Asset).unwrap()}
fn move_asset(e:&Env,from:&Address,to:&Address,amount:i128){if amount>0{token::Client::new(e,&asset(e)).transfer(from,to,&amount)}}
fn market(e:&Env,id:u32)->Market{let k=K::M(id);let m=e.storage().persistent().get(&k).unwrap();touch(e,&k);m}
fn device(e:&Env,m:u32,d:u32)->Device{let k=K::D(m,d);let x=e.storage().persistent().get(&k).unwrap();touch(e,&k);x}
fn put_device(e:&Env,m:u32,d:u32,x:&Device){let k=K::D(m,d);e.storage().persistent().set(&k,x);touch(e,&k)}
fn touch(e:&Env,k:&K){let max=e.storage().max_ttl();e.storage().persistent().extend_ttl(k,max/2,max);e.storage().instance().extend_ttl(max/2,max);}
fn read_note(e:&Env,id:&BytesN<32>)->Note{let k=K::N(id.clone());let n=e.storage().persistent().get(&k).unwrap();touch(e,&k);n}
fn put_note(e:&Env,id:&BytesN<32>,n:&Note){let k=K::N(id.clone());e.storage().persistent().set(&k,n);touch(e,&k)}
fn get_grant(e:&Env,m:u32,g:u32)->Grant{let k=K::G(m,g);let x=e.storage().persistent().get(&k).unwrap();touch(e,&k);x}
fn put_grant(e:&Env,m:u32,g:u32,x:&Grant){let k=K::G(m,g);e.storage().persistent().set(&k,x);touch(e,&k)}
fn hop_limit(e:&Env,id:&BytesN<32>)->u32{let k=K::Limit(id.clone());let x=e.storage().persistent().get(&k).unwrap();touch(e,&k);x}
fn cert_words(e:&Env,m:u32,d:u32,key:&BytesN<65>,until:u64)->Bytes{
 let mut b=Bytes::from_slice(e,b"CARRY/demo-tag/v1");append(e,&mut b,&scope(e));num(&mut b,m);num(&mut b,d);append(e,&mut b,key);b.extend_from_array(&until.to_be_bytes());b
}
fn check_tag(e:&Env,n:&Note,t:&Tag){assert!(n.eligible.contains(&t.device)&&t.until>=n.spend_by);
 let c:BytesN<32>=e.storage().instance().get(&K::Checker).unwrap();e.crypto().ed25519_verify(&c,&cert_words(e,n.market,t.device,&t.key,t.until),&t.cert);
}
fn genesis(e:&Env,id:&BytesN<32>,n:&Note)->BytesN<32>{
 let mut b=Bytes::from_slice(e,b"CARRY/demo-market-genesis/v1");append(e,&mut b,&scope(e));append(e,&mut b,id);num(&mut b,n.market);append(e,&mut b,&n.initial.key);e.crypto().sha256(&b).to_bytes()
}
fn words(e:&Env,id:&BytesN<32>,parent:&BytesN<32>,hop:u32,action:u8)->Bytes{
 let mut b=Bytes::from_slice(e,b"CARRY/demo-market/v1");append(e,&mut b,&scope(e));append(e,&mut b,id);append(e,&mut b,parent);num(&mut b,hop);b.push_back(action);b
}
fn verify_path(e:&Env,id:&BytesN<32>,n:&Note,hops:&Vec<Hop>)->(Tag,BytesN<32>,Vec<Step>){
 assert!(hops.len()<=hop_limit(e,id));check_tag(e,n,&n.initial);
 let mut t=n.initial.clone();let mut p=genesis(e,id,n);let mut trail=Vec::new(e);let mut seen=Vec::new(e);seen.push_back(t.key.clone());let mut seq=0;
 for h in hops.iter(){seq+=1;check_tag(e,n,&h.next);assert!(!seen.contains(&h.next.key));seen.push_back(h.next.key.clone());
  let mut b=words(e,id,&p,seq,1);append(e,&mut b,&h.next.key);num(&mut b,h.next.device);append(e,&mut b,&h.challenge);
  let digest=e.crypto().sha256(&b);e.crypto().secp256r1_verify(&t.key,&digest,&h.sig);p=digest.to_bytes();trail.push_back(Step{digest:p.clone(),device:t.device});t=h.next;
 }
 (t,p,trail)
}
fn equal(a:&Vec<Step>,b:&Vec<Step>)->bool{a.len()==b.len()&&prefix(a,b)}
fn prefix(a:&Vec<Step>,b:&Vec<Step>)->bool{a.len()<=b.len()&&(0..a.len()).all(|i|a.get(i).unwrap().digest==b.get(i).unwrap().digest)}
fn divergence(a:&Claim,b:&Claim)->Option<u32>{
 for i in 0..a.trail.len().min(b.trail.len()){let x=a.trail.get(i).unwrap();let y=b.trail.get(i).unwrap();if x.digest!=y.digest{assert!(x.device==y.device);return Some(x.device)}}None
}
fn flag(e:&Env,m:u32,d:u32){let mut x=device(e,m,d);x.flagged=true;put_device(e,m,d,&x)}
fn record_terminal(e:&Env,id:&BytesN<32>,n:&mut Note,c:Claim){
 if let Some(first)=n.first.get(0){
  assert!(!equal(&first.trail,&c.trail));let bad=divergence(&first,&c).unwrap();flag(e,n.market,bad);
  for o in n.others.iter(){if let Some(d)=divergence(&o,&c){flag(e,n.market,d)}}
  if c.device!=bad&&c.device!=first.device&&!n.others.iter().any(|o|o.device==c.device){assert!(n.others.len()<MAX_DEVICES);n.others.push_back(c)}
 }else{
  let to=device(e,n.market,c.device).pay_to;n.first.push_back(c);n.status=1;put_note(e,id,n);move_asset(e,&e.current_contract_address(),&to,n.value);return
 }
 put_note(e,id,n)
}
/// Principal is funded by load() or already held by a grant. A failed transaction
/// rolls back reservations, ID consumption and the grant budget together.
fn reserve_note(e:&Env,m:u32,id:&BytesN<32>,value:i128,initial:Tag,allowed:&Vec<u32>,max_hops:u32,strict:bool){
 assert!(value>0);let k=K::N(id.clone());assert!(!e.storage().persistent().has(&k));
 let ik=K::Initial(initial.key.clone());assert!(!e.storage().persistent().has(&ik));
 let mut eligible=Vec::new(e);
 for d in allowed.iter(){
  let mut x=device(e,m,d);let can=!x.flagged&&x.bond-x.reserved>=value;
  assert!(!strict||can);
  if can{x.reserved+=value;put_device(e,m,d,&x);eligible.push_back(d)}
 }
 let now=e.ledger().timestamp();
 let n=Note{market:m,value,initial,spend_by:now+SPEND,claim_by:now+SPEND+DISPUTE,eligible,first:Vec::new(e),others:Vec::new(e),stuck:Vec::new(e),status:0};
 check_tag(e,&n,&n.initial);
 e.storage().persistent().set(&ik,&true);touch(e,&ik);
 // Store even the default limit. Missing policy is never interpreted as an unrestricted grant.
 let lk=K::Limit(id.clone());e.storage().persistent().set(&lk,&max_hops);touch(e,&lk);
 put_note(e,id,&n);
}
#[contractimpl]
impl DemoMarket{
 pub fn __constructor(e:Env,coin:Address,checker:BytesN<32>){
  let mut b=Bytes::from_slice(&e,b"CARRY/demo-market-scope/v1");append(&e,&mut b,&e.ledger().network_id());b.append(&e.current_contract_address().to_string().to_bytes());
  let s=e.crypto().sha256(&b).to_bytes();e.storage().instance().set(&K::Asset,&coin);e.storage().instance().set(&K::Checker,&checker);e.storage().instance().set(&K::Scope,&s);
 }
 pub fn get_scope(e:Env)->BytesN<32>{scope(&e)}
 pub fn certificate(e:Env,m:u32,d:u32,key:BytesN<65>,until:u64)->Bytes{cert_words(&e,m,d,&key,until)}
 pub fn get_note(e:Env,id:BytesN<32>)->Note{read_note(&e,&id)}
 pub fn get_device(e:Env,m:u32,d:u32)->Device{device(&e,m,d)}
 pub fn market(e:Env,id:u32,head:Address){head.require_auth();let k=K::M(id);assert!(!e.storage().persistent().has(&k));e.storage().persistent().set(&k,&Market{head,devices:Vec::new(&e)});touch(&e,&k)}
 // joint authorization + immutable payout; no first-writer device-ID squat
 pub fn admit(e:Env,m:u32,d:u32,pay_to:Address){
  let mut mk=market(&e,m);mk.head.require_auth();pay_to.require_auth();assert!(mk.devices.len()<MAX_DEVICES&&!mk.devices.contains(&d));
  for other in mk.devices.iter(){assert!(device(&e,m,other).pay_to!=pay_to);}
  mk.devices.push_back(d);let k=K::M(m);e.storage().persistent().set(&k,&mk);touch(&e,&k);
  put_device(&e,m,d,&Device{pay_to,bond:0,reserved:0,flagged:false});
 }
 pub fn deposit(e:Env,m:u32,d:u32,value:i128){assert!(value>0);let mut x=device(&e,m,d);x.pay_to.require_auth();move_asset(&e,&x.pay_to,&e.current_contract_address(),value);x.bond+=value;put_device(&e,m,d,&x)}
 pub fn withdraw(e:Env,m:u32,d:u32,value:i128){assert!(value>0);let mut x=device(&e,m,d);x.pay_to.require_auth();assert!(value<=x.bond-x.reserved);x.bond-=value;put_device(&e,m,d,&x);move_asset(&e,&e.current_contract_address(),&x.pay_to,value)}
 // Self-funded legacy issuance. Treasury grants use the same collateral accounting.
 pub fn load(e:Env,m:u32,id:BytesN<32>,value:i128,initial:Tag){
  let mk=market(&e,m);let payer=device(&e,m,initial.device).pay_to;payer.require_auth();
  reserve_note(&e,m,&id,value,initial,&mk.devices,MAX_HOPS,false);
  move_asset(&e,&payer,&e.current_contract_address(),value);
 }
 /// Head escrows the full budget once. No delegation of arbitrary token transfers.
 pub fn create_grant(e:Env,m:u32,g:u32,operator:Address,start:u32,allowed:Vec<u32>,
                     budget:i128,cap:i128,issue_by:u64,max_hops:u32){
  let mk=market(&e,m);mk.head.require_auth();
  assert!(!e.storage().persistent().has(&K::G(m,g)));
  assert!(budget>0&&cap>0&&cap<=budget&&issue_by>e.ledger().timestamp());
  assert!(max_hops>0&&max_hops<=MAX_HOPS&&allowed.len()>0&&allowed.len()<=MAX_DEVICES&&allowed.contains(&start));
  let mut seen=Vec::new(&e);
  for d in allowed.iter(){assert!(mk.devices.contains(&d)&&!seen.contains(&d));if let Some(prev)=seen.last(){assert!(d>prev);}seen.push_back(d);}
  move_asset(&e,&mk.head,&e.current_contract_address(),budget);
  put_grant(&e,m,g,&Grant{operator,start,allowed,remaining:budget,cap,issue_by,max_hops,revoked:false});
 }
 pub fn get_grant(e:Env,m:u32,g:u32)->Grant{get_grant(&e,m,g)}
 pub fn get_limit(e:Env,id:BytesN<32>)->u32{read_note(&e,&id);hop_limit(&e,&id)}
 /// Delegate can only allocate prepaid principal to this start device and immutable policy.
 pub fn issue_grant(e:Env,m:u32,g:u32,actor:Address,id:BytesN<32>,value:i128,initial:Tag){
  let mut x=get_grant(&e,m,g);assert!(actor==x.operator);actor.require_auth();
  assert!(!x.revoked&&e.ledger().timestamp()<=x.issue_by&&value>0&&value<=x.cap&&value<=x.remaining&&initial.device==x.start);
  // All allowed devices must be fully collateralized; failure rolls back the entire issuance.
  reserve_note(&e,m,&id,value,initial,&x.allowed,x.max_hops,true);
  x.remaining-=value;put_grant(&e,m,g,&x);
 }
 /// Revocation affects only the unissued budget; existing notes and their reserves survive.
 pub fn revoke_grant(e:Env,m:u32,g:u32){
  let mk=market(&e,m);mk.head.require_auth();let mut x=get_grant(&e,m,g);assert!(!x.revoked);
  let value=x.remaining;x.remaining=0;x.revoked=true;put_grant(&e,m,g,&x);
  move_asset(&e,&e.current_contract_address(),&mk.head,value);
 }
 /// Any evidence courier can prove two different signed outgoing hops from the same prefix.
 /// This flags a device, does not release principal or create an unproven compensation claim.
 pub fn report_fork(e:Env,id:BytesN<32>,left:Vec<Hop>,right:Vec<Hop>)->u32{
  let n=read_note(&e,&id);assert!(n.status<=1&&e.ledger().timestamp()<=n.claim_by);
  let (a,_,at)=verify_path(&e,&id,&n,&left);let (b,_,bt)=verify_path(&e,&id,&n,&right);
  let d=divergence(&Claim{trail:at,device:a.device,terminal:false},&Claim{trail:bt,device:b.device,terminal:false}).unwrap();
  let k=K::Fork(id,d);e.storage().persistent().set(&k,&true);touch(&e,&k);flag(&e,n.market,d);d
 }
 pub fn has_fork(e:Env,id:BytesN<32>,d:u32)->bool{
  let k=K::Fork(id,d);if e.storage().persistent().has(&k){touch(&e,&k);true}else{false}
 }
 pub fn transfer_words(e:Env,id:BytesN<32>,hops:Vec<Hop>,next:Tag,challenge:BytesN<32>)->Bytes{
  let n=read_note(&e,&id);let (_,p,_)=verify_path(&e,&id,&n,&hops);assert!(hops.len()<hop_limit(&e,&id));check_tag(&e,&n,&next);let mut b=words(&e,&id,&p,hops.len()+1,1);append(&e,&mut b,&next.key);num(&mut b,next.device);append(&e,&mut b,&challenge);b
 }
 pub fn redemption_words(e:Env,id:BytesN<32>,hops:Vec<Hop>)->Bytes{
  let n=read_note(&e,&id);let (t,p,_)=verify_path(&e,&id,&n,&hops);let to=device(&e,n.market,t.device).pay_to;let mut b=words(&e,&id,&p,hops.len()+1,2);b.append(&to.to_string().to_bytes());b
 }
 // First valid terminal signature pays principal; later conflicting terminal claims register capped compensation.
 pub fn claim(e:Env,id:BytesN<32>,hops:Vec<Hop>,last:BytesN<64>){
  let mut n=read_note(&e,&id);assert!(n.status<=1&&e.ledger().timestamp()<=n.claim_by);
  let (t,p,mut trail)=verify_path(&e,&id,&n,&hops);let to=device(&e,n.market,t.device).pay_to;
  let mut b=words(&e,&id,&p,hops.len()+1,2);b.append(&to.to_string().to_bytes());let digest=e.crypto().sha256(&b);e.crypto().secp256r1_verify(&t.key,&digest,&last);trail.push_back(Step{digest:digest.to_bytes(),device:t.device});
  record_terminal(&e,&id,&mut n,Claim{trail,device:t.device,terminal:true});
 }
 // The receiving ownership key explicitly surrenders principal to the verified previous
 // holder's immutable payout address. Nothing can be inferred from silence or a timer.
 pub fn cancel_words(e:Env,id:BytesN<32>,hops:Vec<Hop>)->Bytes{
  let n=read_note(&e,&id);let (_,p,trail)=verify_path(&e,&id,&n,&hops);let prior=trail.last().unwrap().device;
  let mut b=words(&e,&id,&p,hops.len()+1,3);b.append(&device(&e,n.market,prior).pay_to.to_string().to_bytes());b
 }
 pub fn cancel(e:Env,id:BytesN<32>,hops:Vec<Hop>,last:BytesN<64>){
  let mut n=read_note(&e,&id);assert!(n.status<=1&&e.ledger().timestamp()<=n.claim_by&&!hops.is_empty());
  let (t,p,mut trail)=verify_path(&e,&id,&n,&hops);let prior=trail.last().unwrap().device;
  let to=device(&e,n.market,prior).pay_to;
  let mut b=words(&e,&id,&p,hops.len()+1,3);b.append(&to.to_string().to_bytes());
  let digest=e.crypto().sha256(&b);e.crypto().secp256r1_verify(&t.key,&digest,&last);
  trail.push_back(Step{digest:digest.to_bytes(),device:t.device});
  record_terminal(&e,&id,&mut n,Claim{trail,device:prior,terminal:true});
 }

 // A stuck report proves a trail + registered payout authorization, not loss of the key.
 // Terminal redemption always takes precedence. No unsigned prefix receives an instant payment.
 pub fn stuck(e:Env,id:BytesN<32>,hops:Vec<Hop>){
  let mut n=read_note(&e,&id);let now=e.ledger().timestamp();assert!(n.status==0&&now>=n.spend_by&&now<=n.claim_by);
  let (t,_,trail)=verify_path(&e,&id,&n,&hops);device(&e,n.market,t.device).pay_to.require_auth();
  let c=Claim{trail,device:t.device,terminal:false};
  for old in n.stuck.iter(){if prefix(&c.trail,&old.trail){return}}
  let mut kept=Vec::new(&e);for old in n.stuck.iter(){if !prefix(&old.trail,&c.trail){kept.push_back(old)}}
  assert!(kept.len()<MAX_DEVICES);kept.push_back(c);n.stuck=kept;put_note(&e,&id,&n)
 }
 // Release all reservations only after evidence window. Each culprit funds at most one note-value
 // distributed across distinct proven victim devices, never the innocent payer's bond for a later fork.
 pub fn close(e:Env,id:BytesN<32>){
  let mut n=read_note(&e,&id);assert!(n.status<=1&&e.ledger().timestamp()>n.claim_by);
  let first=n.first.get(0);let me=e.current_contract_address();let mut payouts:Vec<(Address,i128)>=Vec::new(&e);
  if let Some(ref f)=first{
   for d in n.eligible.iter(){let mut x=device(&e,n.market,d);let mut victims=Vec::<u32>::new(&e);
    for c in n.others.iter(){if divergence(f,&c)==Some(d){victims.push_back(c.device)}}
    if !victims.is_empty(){let each=n.value/(victims.len() as i128);let remainder=n.value%(victims.len() as i128);let mut i=0;
     for v in victims.iter(){let amount=each+if i<remainder{1}else{0};i+=1;let to=device(&e,n.market,v).pay_to;payouts.push_back((to,amount))}
     x.bond-=n.value;
    }
    x.reserved-=n.value;assert!(x.bond>=x.reserved&&x.reserved>=0);put_device(&e,n.market,d,&x)
   }
   n.status=2;
  }else{
   // Software certificates cannot attest key loss. Even a unique stuck prefix could be stale.
   for d in n.eligible.iter(){let mut x=device(&e,n.market,d);x.reserved-=n.value;assert!(x.reserved>=0);put_device(&e,n.market,d,&x)}
   n.status=3;
  }
  put_note(&e,&id,&n);for (to,value) in payouts.iter(){move_asset(&e,&me,&to,value)}
 }
}

#[cfg(test)]
mod tests {
 extern crate std;
 use super::*;
 use ed25519_dalek::{Signer,SigningKey as Checker};
 use p256::ecdsa::{signature::hazmat::PrehashSigner,Signature,SigningKey};
 use soroban_sdk::{testutils::{Address as _,Ledger},token::StellarAssetClient};
 struct World{e:Env,c:Address,coin:Address,checker:Checker,head:Address,accounts:std::vec::Vec<Address>}
 impl World{
  fn new()->Self{let e=Env::default();e.mock_all_auths();
   e.ledger().with_mut(|l|{l.timestamp=1_000_000;l.min_persistent_entry_ttl=200_000;l.max_entry_ttl=400_000;});
   let coin=e.register_stellar_asset_contract_v2(Address::generate(&e)).address();let checker=Checker::from_bytes(&[9;32]);let c=e.register(DemoMarket,(coin.clone(),BytesN::from_array(&e,&checker.verifying_key().to_bytes())));
   let head=Address::generate(&e);StellarAssetClient::new(&e,&coin).mint(&head,&1000);let mut w=Self{e,c,coin,checker,head,accounts:std::vec::Vec::new()};w.client().market(&1,&w.head);for d in 0..4{w.add(d)}w
  }
  fn client(&self)->DemoMarketClient<'_>{DemoMarketClient::new(&self.e,&self.c)}
  fn add(&mut self,d:u32){let a=Address::generate(&self.e);StellarAssetClient::new(&self.e,&self.coin).mint(&a,&1000);self.client().admit(&1,&d,&a);self.client().deposit(&1,&d,&200);self.accounts.push(a)}
  fn tag(&self,d:u32,seed:u8)->(SigningKey,Tag){let k=SigningKey::from_bytes(&[seed;32].into()).unwrap();let mut p=[0;65];p.copy_from_slice(k.verifying_key().to_encoded_point(false).as_bytes());let key=BytesN::from_array(&self.e,&p);let until=self.e.ledger().timestamp()+30*SPEND;let b:std::vec::Vec<u8>=self.client().certificate(&1,&d,&key,&until).iter().collect();let cert=BytesN::from_array(&self.e,&self.checker.sign(&b).to_bytes());(k,Tag{device:d,key,until,cert})}
  fn sig(&self,k:&SigningKey,b:Bytes)->BytesN<64>{let digest=self.e.crypto().sha256(&b);let s:Signature=k.sign_prehash(&digest.to_bytes().to_array()).unwrap();let s=s.normalize_s().unwrap_or(s);let mut bytes=[0;64];bytes.copy_from_slice(&s.to_bytes());BytesN::from_array(&self.e,&bytes)}
  fn hop(&self,id:&BytesN<32>,h:&Vec<Hop>,from:&SigningKey,next:Tag)->Hop{let challenge=BytesN::from_array(&self.e,&[3;32]);let b=self.client().transfer_words(id,h,&next,&challenge);Hop{next,challenge,sig:self.sig(from,b)}}
  fn claim(&self,id:&BytesN<32>,h:&Vec<Hop>,k:&SigningKey){let b=self.client().redemption_words(id,h);self.client().claim(id,h,&self.sig(k,b))}
  fn advance(&self,secs:u64){self.e.ledger().with_mut(|l|l.timestamp+=secs)}
  fn balance(&self,d:usize)->i128{token::Client::new(&self.e,&self.coin).balance(&self.accounts[d])}
  fn id(&self,n:u8)->BytesN<32>{BytesN::from_array(&self.e,&[n;32])}
 }
 #[test] fn interrupted_claim_waits_and_real_terminal_overrides(){
  let w=World::new();let id=w.id(1);let (a,ta)=w.tag(0,1);let (b,tb)=w.tag(1,2);let (c,tc)=w.tag(2,3);w.client().load(&1,&id,&100,&ta);
  let mut h=Vec::new(&w.e);let ab=w.hop(&id,&h,&a,tb);h.push_back(ab);
  assert!(w.client().try_stuck(&id,&h).is_err());assert!(w.client().try_withdraw(&1,&0,&101).is_err());w.advance(SPEND);w.client().stuck(&id,&h);assert_eq!(w.balance(1),800);
  assert!(w.client().try_close(&id).is_err());let hh=w.hop(&id,&h,&b,tc);h.push_back(hh);w.claim(&id,&h,&c);assert_eq!(w.balance(2),900);assert_eq!(w.balance(1),800);
  w.advance(DISPUTE+1);w.client().close(&id);assert!(w.client().try_close(&id).is_err());assert_eq!(w.client().get_device(&1,&0).reserved,0);
 }
 #[test] fn unique_unattested_stuck_does_not_release_principal(){
  let w=World::new();let id=w.id(2);let (a,ta)=w.tag(0,4);let (_,tb)=w.tag(1,5);w.client().load(&1,&id,&100,&ta);let mut h=Vec::new(&w.e);let hop=w.hop(&id,&h,&a,tb);h.push_back(hop);
  w.advance(SPEND);w.client().stuck(&id,&h);w.advance(DISPUTE+1);w.client().close(&id);assert_eq!(w.balance(0),700);assert_eq!(w.balance(1),800);assert_eq!(w.client().get_note(&id).status,3)
 }
 #[test] fn downstream_double_spend_only_slashes_culprit(){
  let w=World::new();let id=w.id(3);let (a,ta)=w.tag(0,6);let (b,tb)=w.tag(1,7);let (c,tc)=w.tag(2,8);let (d,td)=w.tag(3,10);w.client().load(&1,&id,&100,&ta);
  let mut h=Vec::new(&w.e);let ab=w.hop(&id,&h,&a,tb);h.push_back(ab);let mut left=h.clone();let bc=w.hop(&id,&h,&b,tc);left.push_back(bc);let bd=w.hop(&id,&h,&b,td);h.push_back(bd);
  w.claim(&id,&left,&c);w.claim(&id,&h,&d);assert_eq!(w.balance(2),900);assert_eq!(w.balance(3),800);assert!(w.client().get_device(&1,&1).flagged);
  w.advance(SPEND+DISPUTE+1);w.client().close(&id);assert_eq!(w.balance(3),900);assert_eq!(w.client().get_device(&1,&0).bond,200);assert_eq!(w.client().get_device(&1,&1).bond,100);
 }
 #[test] fn forged_terminal_and_missing_evidence_never_refund_loader(){
  let w=World::new();let id=w.id(4);let (_,ta)=w.tag(0,11);let (b,_)=w.tag(1,12);w.client().load(&1,&id,&100,&ta);let h=Vec::new(&w.e);let bad=w.sig(&b,w.client().redemption_words(&id,&h));assert!(w.client().try_claim(&id,&h,&bad).is_err());
  w.advance(SPEND+DISPUTE+1);w.client().close(&id);assert_eq!(w.client().get_note(&id).status,3);assert_eq!(w.balance(0),700);
 }
 #[test] fn only_current_recipient_can_cancel_and_return_principal(){
  let w=World::new();let id=w.id(5);let (a,ta)=w.tag(0,13);let (b,tb)=w.tag(1,14);w.client().load(&1,&id,&100,&ta);let mut h=Vec::new(&w.e);let ab=w.hop(&id,&h,&a,tb);h.push_back(ab);
  w.advance(2700);let cancel=w.client().cancel_words(&id,&h);let wrong=w.sig(&a,cancel.clone());assert!(w.client().try_cancel(&id,&h,&wrong).is_err());assert_eq!(w.balance(0),700);assert_eq!(w.balance(1),800);
  let sig=w.sig(&b,cancel);w.client().cancel(&id,&h,&sig);assert_eq!(w.balance(0),800);assert_eq!(w.balance(1),800);assert!(w.client().try_cancel(&id,&h,&sig).is_err());
  // A software key could also sign a conflicting redemption. It cannot release principal twice.
  w.claim(&id,&h,&b);assert_eq!(w.balance(1),800);assert!(w.client().get_device(&1,&1).flagged);
 }
 #[test] fn no_silent_refund_after_45_minutes(){
  let w=World::new();let id=w.id(6);let (_,ta)=w.tag(0,15);w.client().load(&1,&id,&100,&ta);w.advance(2700);
  assert!(w.client().try_close(&id).is_err());assert_eq!(w.balance(0),700);assert_eq!(w.client().get_note(&id).status,0);
 }

 #[test] fn delegated_issuance_preserves_reserve_and_rejects_bad_actor_policy_and_budget(){
  let w=World::new();let op=w.accounts[1].clone();let allowed=Vec::from_array(&w.e,[0u32,1,2]);
  let expiry=w.e.ledger().timestamp()+SPEND;let c=w.client();
  c.create_grant(&1,&10,&op,&0,&allowed,&250,&100,&expiry,&2);
  assert_eq!(token::Client::new(&w.e,&w.coin).balance(&w.head),750);
  let (a,t)=w.tag(0,20);let id=w.id(20);
  assert!(c.try_issue_grant(&1,&10,&w.accounts[2],&id,&100,&t).is_err());
  assert!(c.try_issue_grant(&1,&10,&op,&id,&101,&t).is_err());
  c.issue_grant(&1,&10,&op,&id,&100,&t);
  assert_eq!(c.get_grant(&1,&10).remaining,150);assert_eq!(c.get_limit(&id),2);
  assert_eq!(c.get_note(&id).eligible,allowed);assert_eq!(c.get_device(&1,&3).reserved,0);
  assert_eq!(token::Client::new(&w.e,&w.coin).balance(&w.c),1050);
  assert!(c.try_issue_grant(&1,&10,&op,&w.id(21),&100,&t).is_err()); // reused initial key
  let (_,wrong)=w.tag(1,21);assert!(c.try_issue_grant(&1,&10,&op,&w.id(21),&100,&wrong).is_err());
  let (_b,tb)=w.tag(1,22);let (_,out)=w.tag(3,23);let mut h=Vec::new(&w.e);let challenge=BytesN::from_array(&w.e,&[3;32]);
  assert!(c.try_transfer_words(&id,&h,&out,&challenge).is_err());
  let ab=w.hop(&id,&h,&a,tb);h.push_back(ab);
  let (b2,t2)=w.tag(0,24);c.issue_grant(&1,&10,&op,&w.id(22),&100,&t2);
  assert_eq!(c.get_grant(&1,&10).remaining,50);
  let (_,t3)=w.tag(0,25);assert!(c.try_issue_grant(&1,&10,&op,&w.id(23),&50,&t3).is_err()); // collateral exhausted
  assert_eq!(c.get_grant(&1,&10).remaining,50);assert_eq!(c.get_device(&1,&0).reserved,200);
  assert!(c.try_withdraw(&1,&0,&1).is_err());
  c.revoke_grant(&1,&10);assert!(c.get_grant(&1,&10).revoked);
  assert_eq!(token::Client::new(&w.e,&w.coin).balance(&w.head),800);
  assert!(c.try_issue_grant(&1,&10,&op,&w.id(24),&1,&t3).is_err());
  w.claim(&w.id(22),&Vec::new(&w.e),&b2);
  assert_eq!(token::Client::new(&w.e,&w.coin).balance(&w.c),900);
 }
 #[test] fn grant_expiry_hop_cap_and_transfer_only_fork_reporting(){
  let w=World::new();let op=w.accounts[1].clone();let c=w.client();let allowed=Vec::from_array(&w.e,[0u32,1,2,3]);
  c.create_grant(&1,&11,&op,&0,&allowed,&200,&100,&(w.e.ledger().timestamp()+10),&1);
  let (a,ta)=w.tag(0,26);let (b,tb)=w.tag(1,27);let (_,tc)=w.tag(2,28);let id=w.id(25);
  c.issue_grant(&1,&11,&op,&id,&100,&ta);
  let empty=Vec::new(&w.e);let mut l=empty.clone();let mut r=empty.clone();
  l.push_back(w.hop(&id,&empty,&a,tb));r.push_back(w.hop(&id,&empty,&a,tc.clone()));
  assert!(c.try_report_fork(&id,&l,&l).is_err());assert!(c.try_report_fork(&id,&empty,&l).is_err());
  assert_eq!(c.report_fork(&id,&l,&r),0);assert!(c.has_fork(&id,&0));assert!(c.get_device(&1,&0).flagged);
  assert_eq!(c.report_fork(&id,&r,&l),0);assert_eq!(c.get_note(&id).status,0);
  assert_eq!(c.get_device(&1,&0).bond,200);assert_eq!(w.balance(1),800);
  let challenge=BytesN::from_array(&w.e,&[3;32]);
  assert!(c.try_transfer_words(&id,&l,&tc,&challenge).is_err());
  w.claim(&id,&l,&b);assert_eq!(w.balance(1),900);
  let (_,t)=w.tag(1,29);c.create_grant(&1,&12,&op,&1,&Vec::from_array(&w.e,[1u32,2,3]),&10,&10,&(w.e.ledger().timestamp()+10),&1);
  w.advance(11);assert!(c.try_issue_grant(&1,&12,&op,&w.id(26),&1,&t).is_err());
 }

}
