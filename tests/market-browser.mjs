// Runs an actual UI flow against Stellar testnet. Requires a served production build.
import {chromium} from 'playwright';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
if(process.env.CARRY_TESTNET_RUN!=='1')throw Error('Explicit testnet opt-in required');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||await(await import('@sparticuz/chromium')).default.executablePath(),headless:true,args:['--no-sandbox']});
const evidence={network:'testnet',test:'browser UI three-context',steps:[],receipts:[]};
const write=()=>fs.writeFile('market-browser-evidence.json',JSON.stringify(evidence,null,2));
try{
 const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 const [a,b,c]=await Promise.all(contexts.map(x=>x.newPage()));
 for(const p of [a,b,c]){p.setDefaultTimeout(180000);p.on('pageerror',e=>console.log('Page error',e.message));p.on('requestfailed',r=>console.log('Request failed',r.url(),r.failure()?.errorText));await p.goto('http://127.0.0.1:'+(process.env.CARRY_TEST_PORT||4174));await p.getByRole('button',{name:'Stellar testnet',exact:true}).click();await p.getByRole('button',{name:'Create testnet wallet'}).click();await p.getByRole('button',{name:'Create testnet market'}).waitFor();await p.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}))})}
 async function wait(p,message){try{await p.getByText(message,{exact:true}).waitFor({timeout:180000})}catch(e){console.log('Status',await p.locator('#status').innerText());throw e}evidence.steps.push(message);await write();console.log(message)}
 await a.getByRole('button',{name:'Create testnet market'}).click();await wait(a,'Testnet market created and collateral funded.');
 for(const p of [b,c]){
  await p.getByRole('button',{name:'Create join request'}).click();await wait(p,'Send this join request to the organizer.');
  const req=await p.locator('#packet').inputValue();await a.locator('#incoming').fill(req);await a.getByRole('button',{name:'Approve join request'}).click();await wait(a,'Invitation ready. Member must accept it online and fund collateral before you load notes.');
  const inv=await a.locator('#packet').inputValue();await p.locator('#incoming').fill(inv);await p.getByRole('button',{name:'Accept invitation and fund collateral'}).click();await wait(p,'Device admitted and collateral funded.');
 }
 async function load(){await a.getByRole('button',{name:'Lock 0.1 test XLM'}).click();await wait(a,'Backed testnet note ready to transfer offline.')}
 async function pay(from,to){await to.getByRole('button',{name:'Create market receive request'}).click();await wait(to,'Certified request ready. Share with payer.');const r=await to.locator('#packet').inputValue();await from.locator('#incoming').fill(r);await from.getByRole('button',{name:'Review market transfer'}).click();await from.getByRole('button',{name:'Sign market transfer'}).click();await wait(from,'Signed market note saved. Resend this exact packet if delivery fails.');const x=await from.locator('#packet').inputValue();await to.locator('#incoming').fill(x);await to.getByRole('button',{name:'Verify and receive market note'}).click();await wait(to,'Market note verified offline. Not settled yet.');return x}
 await load();for(const x of contexts)await x.setOffline(true);await pay(a,b);await pay(b,c);
 await c.reload();await c.getByRole('button',{name:'Stellar testnet',exact:true}).click();await c.getByText('0.1 test XLM available · 1 notes',{exact:true}).waitFor();evidence.steps.push('Offline reload preserves received note');
 await contexts[2].setOffline(false);await c.getByRole('button',{name:'Redeem on Stellar'}).click();await wait(c,'Redeem on Stellar completed on Stellar.');
 await contexts[0].setOffline(false);await load();await contexts[0].setOffline(true);await contexts[1].setOffline(false);const replay=await pay(a,b);await b.locator('#incoming').fill(replay);await b.getByRole('button',{name:'Verify and receive market note'}).click();await b.locator('#status.error').waitFor();evidence.steps.push('Duplicate received packet rejected');
 await b.getByRole('button',{name:'Return to previous holder'}).click();await wait(b,'Return to previous holder completed on Stellar.');
 for(const p of [a,b,c]){const hashes=await p.locator('a[href*="/explorer/testnet/tx/"]').evaluateAll(xs=>xs.map(x=>({label:x.textContent,hash:x.href.split('/').at(-1)})));evidence.receipts.push(...hashes)}
 assert(evidence.receipts.some(x=>x.label.startsWith('redeem ')));assert(evidence.receipts.some(x=>x.label.startsWith('refund ')));await write();console.log('PASS: real testnet-backed browser market, two offline hops, reload, redemption and recipient-authorized return.');
}finally{await browser.close()}
