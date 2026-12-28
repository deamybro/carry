extern crate std;
use super::*;
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use soroban_sdk::{testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke}, token::StellarAssetClient, IntoVal};

struct World {e:Env,c:Address,coin:Address,head:Address,accounts:std::vec::Vec<Address>,keys:std::vec::Vec<SigningKey>}
impl World {
    fn new(n:u32)->Self{
        let e=Env::default();e.mock_all_auths();
        e.ledger().with_mut(|l|{l.timestamp=1_000_000;l.min_persistent_entry_ttl=200_000;l.max_entry_ttl=400_000;});
        let coin=e.register_stellar_asset_contract_v2(Address::generate(&e)).address();
        let c=e.register(FullCover,(coin.clone(),100u64,200u64));let head=Address::generate(&e);
        let mut w=Self{e,c,coin,head,accounts:std::vec::Vec::new(),keys:std::vec::Vec::new()};
        w.client().create(&1,&w.head);
        for d in 0..n{
            let a=Address::generate(&w.e);StellarAssetClient::new(&w.e,&w.coin).mint(&a,&10_000);
            w.client().admit(&1,&a);w.accounts.push(a);
            w.keys.push(SigningKey::from_bytes(&[(d+1) as u8;32].into()).unwrap());
            w.client().my_tags(&1,&d,&Vec::from_array(&w.e,[w.tag(d).key]));
            w.client().deposit(&1,&d,&(100*i128::from(n-1)));
        }
        w
    }
    fn client(&self)->FullCoverClient<'_>{FullCoverClient::new(&self.e,&self.c)}
    fn tag(&self,d:u32)->Tag{let mut p=[0u8;65];p.copy_from_slice(self.keys[d as usize].verifying_key().to_encoded_point(false).as_bytes());Tag{device:d,key:BytesN::from_array(&self.e,&p)}}
    fn id(&self)->BytesN<32>{BytesN::from_array(&self.e,&[77;32])}
    fn sig(&self,d:u32,b:Bytes)->BytesN<64>{let digest=self.e.crypto().sha256(&b);let sig:Signature=self.keys[d as usize].sign_prehash(&digest.to_bytes().to_array()).unwrap();let sig=sig.normalize_s().unwrap_or(sig);let mut v=[0;64];v.copy_from_slice(&sig.to_bytes());BytesN::from_array(&self.e,&v)}
    fn hop(&self,h:&Vec<Hop>,d:u32,next:u32)->Hop{let t=self.tag(next);let ch=BytesN::from_array(&self.e,&[next as u8;32]);let b=self.client().transfer_words(&self.id(),h,&t,&ch);Hop{next:t,challenge:ch,sig:self.sig(d,b)}}
    fn claim(&self,d:u32,h:&Vec<Hop>){let b=self.client().claim_words(&self.id(),h);self.client().claim(&self.id(),h,&self.sig(d,b));}
    fn load(&self){self.client().load(&1,&self.id(),&100,&self.tag(0));}
    fn advance(&self,s:u64){self.e.ledger().with_mut(|l|l.timestamp+=s);}
    fn bal(&self,d:u32)->i128{token::Client::new(&self.e,&self.coin).balance(&self.accounts[d as usize])}
    fn contract_bal(&self)->i128{token::Client::new(&self.e,&self.coin).balance(&self.c)}
}
#[test]
fn full_cover_cheat_first_sizes_three_to_eight(){
    for size in 3..=8{
        let w=World::new(size);w.load();let empty=Vec::new(&w.e);
        w.claim(0,&empty);
        for d in 1..size {let mut h=empty.clone();h.push_back(w.hop(&empty,0,d));w.claim(d,&h);}
        assert!(w.client().try_close(&w.id()).is_err());
        for d in 0..size {w.client().all_clear(&w.id(),&d);}
        w.client().close(&w.id());
        for d in 1..size {assert_eq!(w.bal(d),10_000-100*i128::from(size-1)+100);assert_eq!(w.client().get_member(&1,&d).bond,100*i128::from(size-1));}
        assert_eq!(w.client().get_member(&1,&0).bond,0);
        assert_eq!(w.contract_bal(),100*i128::from((size-1)*(size-1)));
    }
}
#[test]
fn honest_three_hops_courier_and_all_clear(){
    let w=World::new(4);w.load();let mut h=Vec::new(&w.e);
    for d in 0..3{let hop=w.hop(&h,d,d+1);h.push_back(hop);}
    let sig=w.sig(3,w.client().claim_words(&w.id(),&h));
    w.e.mock_auths(&[]);w.client().claim(&w.id(),&h,&sig); // permissionless
    assert_eq!(w.bal(3),9800);assert!(w.client().try_claim(&w.id(),&h,&sig).is_err());
    assert!(w.client().try_all_clear(&w.id(),&0).is_err());
    let args=(w.id(),0u32).into_val(&w.e);
    let wrong=MockAuthInvoke{contract:&w.c,fn_name:"all_clear",args,sub_invokes:&[]};
    w.e.mock_auths(&[MockAuth{address:&w.head,invoke:&wrong}]);
    assert!(w.client().try_all_clear(&w.id(),&0).is_err());
    w.e.mock_all_auths();
    for d in 0..3{w.client().all_clear(&w.id(),&d);}
    assert!(w.client().try_close(&w.id()).is_err());
    w.client().all_clear(&w.id(),&3);w.client().close(&w.id());
    for d in 0..4{assert_eq!(w.client().get_member(&1,&d).reserved,0);assert_eq!(w.client().get_member(&1,&d).bond,300);}
    assert_eq!(w.contract_bal(),1200);
}
#[test]
fn deadline_boundary_no_early_close_and_no_late_claim(){
    let w=World::new(3);w.load();w.advance(300);
    assert!(w.client().try_close(&w.id()).is_err());
    w.claim(0,&Vec::new(&w.e));w.advance(1);
    w.client().close(&w.id());assert_eq!(w.client().get_note(&w.id()).status,2);
}
#[test]
fn forged_owner_and_duplicate_device_rejected(){
    let w=World::new(4);w.load();let mut wrong=w.tag(1);wrong.device=2;
    let empty=Vec::new(&w.e);let ch=BytesN::from_array(&w.e,&[0;32]);
    assert!(w.client().try_transfer_words(&w.id(),&empty,&wrong,&ch).is_err());
    assert!(w.client().try_transfer_words(&w.id(),&empty,&w.tag(0),&ch).is_err());
    assert!(w.client().try_withdraw(&1,&0,&1).is_err());
    let fake=SigningKey::from_bytes(&[99;32].into()).unwrap();let mut bytes=[0;65];bytes.copy_from_slice(fake.verifying_key().to_encoded_point(false).as_bytes());
    let keys=Vec::from_array(&w.e,[BytesN::from_array(&w.e,&bytes)]);
    w.e.mock_auths(&[]);
    let invoke=MockAuthInvoke{contract:&w.c,fn_name:"my_tags",args:(1u32,1u32,keys.clone()).into_val(&w.e),sub_invokes:&[]};
    w.e.mock_auths(&[MockAuth{address:&w.head,invoke:&invoke}]);
    assert!(w.client().try_my_tags(&1,&1,&keys).is_err());
    w.e.mock_auths(&[MockAuth{address:&w.accounts[1],invoke:&invoke}]);w.client().my_tags(&1,&1,&keys);
}
#[test]
fn no_terminal_proof_never_pays_stale_prefix(){
    let w=World::new(3);w.load();w.advance(301);w.client().close(&w.id());
    assert_eq!(w.client().get_note(&w.id()).status,3);assert_eq!(w.contract_bal(),700);
}
