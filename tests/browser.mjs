import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'mesm-reader-test-'));
const extension=path.join(temporary,'extension');
await fs.cp(root,extension,{recursive:true,filter:src=>!['node_modules','.git','dist'].includes(path.basename(src))});
const manifest=JSON.parse(await fs.readFile(path.join(extension,'manifest.json')));
// Test-only fixture access; the shipped extension has only activeTab permission.
manifest.host_permissions=['http://127.0.0.1/*'];
await fs.writeFile(path.join(extension,'manifest.json'),JSON.stringify(manifest));
await fs.appendFile(path.join(extension,'background.js'),`
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.target!=='test-fixture')return;
 read(m.text,m.source).then(()=>reply({ok:true}),e=>reply({error:e.message}));return true;
});`);
await fs.appendFile(path.join(extension,'offscreen.js'),`
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.target!=='test-volume')return;
 reply({id:active?.readId,gain:active?.gain.gain.value});
});`);
const fixture='Hello world. There are 123 words in a well-known book.';
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8"><p id="chosen">Hello <b>world.</b> There are 123 words in a well-known book.</p>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let context;
try{
 context=await chromium.launchPersistentContext(path.join(temporary,'profile'),{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 const match=w=>w.url().startsWith('chrome-extension://')&&w.url().endsWith('/background.js');
 const sw=context.serviceWorkers().find(match)||await context.waitForEvent('serviceworker',{predicate:match,timeout:30000});
 const id=new URL(sw.url()).host;
 let popup=await context.newPage();await popup.setViewportSize({width:380,height:600});await popup.goto(`chrome-extension://${id}/popup.html`);
 await popup.locator('#voice option').nth(9).waitFor({state:'attached'});await popup.evaluate(()=>document.fonts.ready);
 assert(await popup.evaluate(()=>document.fonts.check('500 12px Inter')));
 assert(await popup.evaluate(()=>document.querySelector('footer').getBoundingClientRect().bottom<=600));
 assert(await popup.locator('#read').isDisabled());assert(await popup.locator('#stop').isDisabled());
 await popup.locator('#speed').focus();await popup.keyboard.press('End');assert.equal(await popup.locator('#rate').textContent(),'1.50×');await popup.locator('#reset-speed').click();
 await popup.locator('#volume').focus();await popup.keyboard.press('Home');assert.equal(await popup.locator('#volume-value').textContent(),'0%');await popup.locator('#mute').click();
 const page=await context.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/`);
 const tabId=await popup.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url).id,page.url());
 await page.evaluate(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#chosen'));getSelection().removeAllRanges();getSelection().addRange(r);globalThis.words=[];globalThis.observer=setInterval(()=>{const key=Array.from(CSS.highlights.keys()).find(k=>k.startsWith('mesm-reader-'));const range=key?Array.from(CSS.highlights.get(key))[0]:null;if(range&&globalThis.words.at(-1)!==range.toString())globalThis.words.push(range.toString());},10);});
 await context.setOffline(true);
 const state=()=>popup.evaluate(async()=> (await chrome.storage.session.get('playback')).playback);
 async function until(expected){for(let i=0;i<500;i++){const s=await state();if(s?.state==='error')throw Error(s.message);if(s?.state===expected)return;await new Promise(r=>setTimeout(r,40));}throw Error('Playback timeout');}
 await popup.evaluate(({text,tabId})=>chrome.runtime.sendMessage({target:'test-fixture',text,source:{tabId,frameId:0}}),{text:fixture,tabId});
 await until('reading');await page.bringToFront();await until('done');
 assert.deepEqual(await page.evaluate(()=>globalThis.words),fixture.match(/\S+/g));
 assert.equal(await page.evaluate(()=>Array.from(CSS.highlights.keys()).filter(k=>k.startsWith('mesm-reader-')).length),0);
 await popup.locator('summary').click();await popup.locator('#text').fill('Xylophonic zeppelins. Hello there. '.repeat(8));await popup.locator('#read').click();await until('reading');
 const graph=()=>popup.evaluate(()=>chrome.runtime.sendMessage({target:'test-volume'}));const reading=await graph();
 await popup.locator('#mute').click();await new Promise(r=>setTimeout(r,200));const muted=await graph();assert.equal(muted.id,reading.id);assert(muted.gain<.0001);
 await popup.locator('#mute').click();await new Promise(r=>setTimeout(r,200));assert((await graph()).gain>.99);
 await popup.locator('#stop').click();await until('idle');assert(await popup.locator('#stop').isDisabled());
 console.log('Offline Chromium: local font, keyboard controls, word synchronization, rare words, live mute/unmute and stop passed.');
}finally{
 await context?.close();server.close();
 // Only remove the exact directory created by this test, after the browser exits.
 assert(path.dirname(temporary)===path.resolve(os.tmpdir()) && path.basename(temporary).startsWith('mesm-reader-test-'));
 await fs.rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
