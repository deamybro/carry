import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||await (await import('@sparticuz/chromium')).default.executablePath(),headless:true,args:['--no-sandbox']});
const base='http://127.0.0.1:'+(process.env.CARRY_TEST_PORT||4174);
async function open(){const context=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});const page=await context.newPage();page.on('pageerror',err=>console.error('PAGEERROR',err.message));await page.goto(base);await page.getByRole('button',{name:'Cheat us · live Stellar testnet demo'}).click();await page.getByRole('heading',{name:'Cheat us.'}).waitFor();return {context,page}}
try{
 const {context,page}=await open();
 await page.getByRole('button',{name:'View recorded testnet run · Dec 28, 2026'}).click();
 await page.getByRole('heading',{name:'Recorded Dec 28 · verified testnet run'}).waitFor();
 assert.match(await page.locator('.fc-progress').innerText(),/No new transactions/);
 assert.equal(await page.locator('.fc-device').count(),4);
 const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Download evidence JSON'}).click();const saved=await dl;const data=JSON.parse(await fs.readFile(await saved.path(),'utf8'));assert.equal(data.receipts.length,32);assert.equal(data.summary.victims,3);
 await page.getByRole('button',{name:'New scenario'}).click();await page.getByRole('button',{name:'Pay honestly · three hops'}).click();assert.equal(await page.locator('[data-mode=honest]').evaluate(el=>el.classList.contains('primary')),true);
 await context.close();console.log('PASS mobile-width recorded demo, evidence download, scenario selection');
 if(process.env.CARRY_LIVE==='1'){
   await fs.mkdir('full-cover-browser-evidence',{recursive:true});
   for(const [i,mode] of ['cheat','cheat','honest'].entries()){
     const {context,page}=await open();await page.locator('[data-mode='+mode+']').click();await page.locator('#fcNext').click();
     await page.getByRole('button',{name:/No network ·/}).waitFor({timeout:300000});
     await context.setOffline(true);await page.locator('#fcNext').click();await page.getByRole('button',{name:/Network is back/}).waitFor({timeout:30000});
     await context.setOffline(false);await page.locator('#fcNext').click();
     await page.getByRole('heading',{name:mode==='cheat'?'Three stalls, three full payments.':'Three hops. One final payout.'}).waitFor({timeout:300000});
     const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download evidence JSON'}).click();const f=await download;await f.saveAs('full-cover-browser-evidence/'+i+'-'+mode+'.json');
     const e=JSON.parse(await fs.readFile('full-cover-browser-evidence/'+i+'-'+mode+'.json','utf8'));assert.equal(e.mode,mode);assert.equal(e.finalStatus,2);assert.equal(e.balanceDeltas[3],'100000');assert.equal(e.summary.victims,mode==='cheat'?3:0);
     await page.screenshot({path:'full-cover-browser-evidence/'+i+'-'+mode+'.png',fullPage:true});await context.close();console.log('PASS live browser '+mode+' '+i,e.receipts.at(-1).hash);
   }
 }
}finally{await browser.close()}
