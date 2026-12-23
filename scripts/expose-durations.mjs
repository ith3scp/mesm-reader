import wabtFactory from 'wabt';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const wabt=await wabtFactory();
for(const name of ['pdn','pdn_r']) {
 const path=`${root}web/v2/engine/${name}.wasm`;
 const original=new Uint8Array(await fs.readFile(`${root}scripts/heart-${name}.original.wasm`));
 const module=wabt.readWasm(original,{readDebugNames:true,relaxed_simd:true});
 module.generateNames();
 let wat=module.toText({foldExprs:false,inlineExport:true});
 const start=wat.indexOf('(func $pdn_text '), end=wat.indexOf('\n  (func ',start+1);
 let text=wat.slice(start,end);
 // Capture the existing per-phoneme integer durations immediately after their
 // sum is saved. No model calculation, decoder or audio sample is changed.
 const pattern=/i32\.store offset=(\d+)\n(\s+)local\.get 4\n\s+i32\.const 2\n\s+i32\.shl\n\s+local\.tee \d+\n\s+call \d+/g;
 const candidates=[...text.matchAll(pattern)];
 if(candidates.length!==1)throw Error('Unexpected Heart engine layout: '+name);
 const match=candidates[0];
 const replacement=match[0].replace('i32.store offset='+match[1],`i32.store offset=${match[1]}\n        local.get 12\n        global.set $mesm_durations`);
 text=text.slice(0,match.index)+replacement+text.slice(match.index+match[0].length);
 wat=wat.slice(0,start)+text+wat.slice(end);
 const last=wat.lastIndexOf(')');
 wat=wat.slice(0,last)+'\n  (global $mesm_durations (mut i32) (i32.const 0))\n  (func (export "pdn_durs") (result i32) global.get $mesm_durations)\n'+wat.slice(last);
 const patched=wabt.parseWat(name+'.wat',wat,{simd:true,relaxed_simd:true});
 const binary=patched.toBinary({});
 await fs.writeFile(path,new Uint8Array(binary.buffer));
 console.log('Exposed Heart phoneme durations:',name);
}
