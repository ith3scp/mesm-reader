import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadParadee} from '../web/v2/paradee.mjs';
import {loadParadee as loadPV} from '../web/pv/pv.mjs';
import {createEngine} from '../web/v2/engine/pdn.mjs';
import {phonemize} from '../vendor/espeak-phonemizer.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=name=>fs.readFile(path.join(root,name));
const json=async name=>JSON.parse(await read(name));
const manifest=await json('manifest.json'), pkg=await json('package.json');
assert.equal(manifest.version,pkg.version);
assert.deepEqual([...manifest.permissions].sort(),['activeTab','contextMenus','offscreen','scripting','storage']);
assert(!manifest.host_permissions && !manifest.externally_connectable);
assert(manifest.content_security_policy.extension_pages.includes("connect-src 'self'"));
for(const name of ['LICENSE','NOTICE','THIRD-PARTY-NOTICES.txt','README.md','fonts/INTER-LICENSE.txt','vendor/espeak-ng/COPYING','third_party/README.md'])assert((await read(name)).length>20);
for(const line of (await read('ASSETS.sha256')).toString().trim().split(/\r?\n/)){
 const match=/^([a-f0-9]{64})  (.+)$/.exec(line);assert(match,'Invalid asset manifest line');
 assert.equal(createHash('sha256').update(await read(match[2])).digest('hex'),match[1],match[2]);
}
const forbidden=[/C:[\\/]Users[\\/]/i,/Documents[\\/]Codex[\\/]/i,/-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----/,/github_pat_[A-Za-z0-9_]{20,}/,/ghp_[A-Za-z0-9]{30,}/];
for(const name of ['background.js','offscreen.js','popup.js','popup.html','highlight.js','manifest.json','README.md','THIRD-PARTY-NOTICES.txt']){
 const text=(await read(name)).toString();for(const pattern of forbidden)assert(!pattern.test(text),'Private material in '+name);
}
console.log('Metadata, permissions, asset hashes, licenses and private-path checks passed.');

const rare=await phonemize('Xylophonic zeppelins.','en-us');
assert.equal(rare.join(' '),'zˌaɪləfˈɑːnɪk zˈɛpɪlˌɪnz');
const {voices}=await json('voices.json');
const text='Hello world. There are 123 words in a well-known book.';
const espeak=()=>import('../web/espeak.mjs');
for(const [id,v] of Object.entries(voices)){
 const tts=id==='heart'?await loadParadee({model:'v2f_lite',espeak}):await loadPV({model:new Uint8Array(await read(v.pdn)),base:new URL('../web/v2/',import.meta.url).href,wasm:path.join(root,'web/pv/engine/pdn_r.wasm'),espeak});
 for(const speed of [.7,1,1.5])for(const piece of await tts.plan(text)){
  let samples=0,durations,step;
  for(const chunk of tts.engine.stream(piece.ids,speed,16,40,(d,s)=>{durations=d;step=s;}))samples+=chunk.length;
  assert.equal(Math.ceil(durations.reduce((a,b)=>a+b,0)*step/600)*600,samples);
  for(const w of piece.words)assert(w.first>=1 && w.last>w.first && w.last<durations.length);
 }
 assert((await tts.synth('Xylophonic zeppelins.')).length>2400);
 console.log(id+': speech, rare words and real durations passed at three speeds.');
}
const tts=await loadParadee({model:'v2f_lite'});
const [piece]=await tts.plan('This checks that adding timing does not change the audio.');
for(const modelName of ['v2f_lite','v2f','v2g'])for(const name of ['pdn','pdn_r']){
 const model=new Uint8Array(await read(`web/v2/models/${modelName}.pdn`));
 const before=await createEngine(model,{wasm:path.join(root,`scripts/heart-${name}.original.wasm`),relaxed:name==='pdn_r'});
 const after=await createEngine(model,{wasm:path.join(root,`web/v2/engine/${name}.wasm`),relaxed:name==='pdn_r'});
 for(const speed of [.7,1,1.5])assert(Buffer.from(before.synthDet(piece.ids,speed).buffer).equals(Buffer.from(after.synthDet(piece.ids,speed).buffer)));
}
console.log('Original/patched Heart audio is identical for all variants and both SIMD builds.');
process.exit(0);
