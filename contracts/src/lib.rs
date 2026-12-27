#![no_std]
use soroban_sdk::{contract,contractimpl,contracttype,token,Address,Bytes,BytesN,Env,Vec};
#[contracttype]
#[derive(Clone)]
pub struct Note {pub owner:BytesN<65>,pub amount:i128,pub expiry:u64,pub max_hops:u32,pub redeemed:bool}
#[contracttype]
#[derive(Clone)]
pub struct Hop {pub next:BytesN<65>,pub challenge:BytesN<32>,pub signature:BytesN<64>}
#[contracttype]
#[derive(Clone)]
enum Key { Asset,Scope,Note(BytesN<32>) }
#[contract]
pub struct Reserve;
fn append<const N:usize>(e:&Env,b:&mut Bytes,x:&BytesN<N>){b.append(&Bytes::from_array(e,&x.to_array()));}
fn start(e:&Env,scope:&BytesN<32>,id:&BytesN<32>,owner:&BytesN<65>)->BytesN<32>{
 let mut b=Bytes::from_slice(e,b"CARRY/genesis/v1");append(e,&mut b,scope);append(e,&mut b,id);append(e,&mut b,owner);e.crypto().sha256(&b).into()
}
fn msg(e:&Env,scope:&BytesN<32>,id:&BytesN<32>,parent:&BytesN<32>,hop:u32,action:u8)->Bytes{
 let mut b=Bytes::from_slice(e,b"CARRY/v1");append(e,&mut b,scope);append(e,&mut b,id);append(e,&mut b,parent);b.extend_from_array(&hop.to_be_bytes());b.push_back(action);b
}
fn scope(e:&Env)->BytesN<32>{e.storage().instance().get(&Key::Scope).unwrap()}
#[contractimpl]
impl Reserve {
 pub fn __constructor(e:Env,asset:Address){
  // Scope is a distinct network + deployed contract binding.
  let mut b=Bytes::from_slice(&e,b"CARRY/scope/v1");append(&e,&mut b,&e.ledger().network_id());b.append(&e.current_contract_address().to_string().to_bytes());
  let s:BytesN<32>=e.crypto().sha256(&b).into();e.storage().instance().set(&Key::Asset,&asset);e.storage().instance().set(&Key::Scope,&s);
 }
 pub fn get_scope(e:Env)->BytesN<32>{scope(&e)}
 pub fn get_note(e:Env,id:BytesN<32>)->Option<Note>{e.storage().persistent().get(&Key::Note(id))}
 pub fn issue(e:Env,payer:Address,id:BytesN<32>,owner:BytesN<65>,amount:i128,expiry:u64,max_hops:u32){
  payer.require_auth();let now=e.ledger().timestamp();assert!(amount>0 && max_hops>0 && max_hops<=5 && expiry>now && expiry<=now+86400);
  let k=Key::Note(id);assert!(!e.storage().persistent().has(&k));
  let asset:Address=e.storage().instance().get(&Key::Asset).unwrap();token::Client::new(&e,&asset).transfer(&payer,&e.current_contract_address(),&amount);
  e.storage().persistent().set(&k,&Note{owner,amount,expiry,max_hops,redeemed:false});
 }
 pub fn redeem(e:Env,id:BytesN<32>,chain:Vec<Hop>,destination:Address,signature:BytesN<64>){
  let k=Key::Note(id.clone());let mut note:Note=e.storage().persistent().get(&k).unwrap();assert!(!note.redeemed && chain.len()<=note.max_hops);
  // Expiry is an offline acceptance rule; redemption remains possible. No timeout reclaim exists in this starter.
  let sc=scope(&e);let mut owner=note.owner.clone();let mut parent=start(&e,&sc,&id,&owner);
  let mut owners=Vec::new(&e);owners.push_back(owner.clone());let mut hop=0;
  for x in chain.iter(){hop+=1;assert!(!owners.contains(&x.next));let mut b=msg(&e,&sc,&id,&parent,hop,1);append(&e,&mut b,&x.next);append(&e,&mut b,&x.challenge);let digest=e.crypto().sha256(&b);e.crypto().secp256r1_verify(&owner,&digest,&x.signature);parent=digest.into();owner=x.next;owners.push_back(owner.clone());}
  let mut b=msg(&e,&sc,&id,&parent,hop+1,2);b.append(&destination.to_string().to_bytes());b.extend_from_array(&[0u8;32]);e.crypto().secp256r1_verify(&owner,&e.crypto().sha256(&b),&signature);
  note.redeemed=true;e.storage().persistent().set(&k,&note);let asset:Address=e.storage().instance().get(&Key::Asset).unwrap();token::Client::new(&e,&asset).transfer(&e.current_contract_address(),&destination,&note.amount);
 }
}
