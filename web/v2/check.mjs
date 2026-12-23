// Self-check of this bundle, in Node 20+ from any directory: node check.mjs [--espeak MODULE.mjs]
//  1. front end: misaki-lite's phonemes and ids for check.json's sentences == real misaki's (Python, at build time);
//  2. engine, per model: the SIMD128 build's deterministic-noise fp32 render == the native engine's, byte for byte (sha256); the
//     relaxed-SIMD build within 1e-3 relative RMS of it (fused multiply-adds round differently); streaming gives the same length;
//     int8 mode renders;
//  3. timing: load and synthesis speed on this machine (one thread).
// --espeak: a module exporting phonemize(text, lang) (e.g. kokoro.js's phonemize.js with the `phonemizer` package installed) to
// also exercise the eSpeak NG fallback; without it, only lexicon words are used (check.json's sentences need no fallback).
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadParadee } from "./paradee.mjs";
import { createEngine } from "./engine/pdn.mjs";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const ref = JSON.parse(fs.readFileSync(here("check.json"), "utf8"));
const ei = process.argv.indexOf("--espeak"), espeakPath = ei > 0 ? process.argv[ei + 1] : null;
const espeak = espeakPath ? () => import(pathToFileURL(espeakPath).href) : () => Promise.reject(new Error("no eSpeak NG in this check (pass --espeak)"));
let fails = 0; const ok = (c, msg) => { console.log(`${c ? "ok  " : "FAIL"} ${msg}`); if (!c) fails++; };

const models = Object.keys(ref.models);
const tts = await loadParadee({ model: models[0], espeak, warmup: false });
for (let i = 0; i < ref.texts.length; i++) {
  const ps = await tts.phonemize(ref.texts[i]); const plan = await tts.plan(ref.texts[i]);
  ok(ps === ref.phonemes[i], `misaki-lite == misaki: "${ref.texts[i]}"${ps === ref.phonemes[i] ? "" : `\n     got  ${ps}\n     want ${ref.phonemes[i]}`}`);
  ok(plan.length === 1 && JSON.stringify(Array.from(plan[0].ids)) === JSON.stringify(ref.ids[i]), `  ids (${ref.ids[i].length})`);
}
if (espeakPath) ok((await tts.phonemize("Clemson's Tillman bequest.")).length > 10, "eSpeak NG fallback for unknown words");

const sha = (y) => crypto.createHash("sha256").update(Buffer.from(y.buffer, y.byteOffset, y.byteLength)).digest("hex");
for (const m of models) {
  const pdn = fs.readFileSync(here(`models/${m}.pdn`));
  const s128 = await createEngine(pdn, { relaxed: false, wasm: here("engine/pdn.wasm") });
  const rel = await createEngine(pdn, { relaxed: true, wasm: here("engine/pdn_r.wasm") }).catch(() => null);
  for (let i = 0; i < ref.ids.length; i++) {
    const ids = Int32Array.from(ref.ids[i]), r = ref.models[m][i], y = s128.synthDet(ids);
    ok(y.length === r.n && sha(y) === r.sha256, `${m} SIMD128 fp32 render ${i} == native (sha256 ${r.sha256.slice(0, 12)}, ${r.n} samples)`);
    if (rel) { const z = rel.synthDet(ids); let a = 0, b = 0; for (let k = 0; k < y.length; k++) { a += (z[k] - y[k]) ** 2; b += y[k] ** 2; } const e = Math.sqrt(a / b);
      ok(z.length === y.length && e < 1e-3, `${m} relaxed fp32 render ${i}: rel rms ${e.toExponential(2)} vs SIMD128`); }
    let n = 0, k = 0; for (const c of s128.stream(ids)) { n += c.length; k++; }
    ok(n === y.length && k > 1, `${m} streaming render ${i}: ${k} chunks, same length`);
  }
  for (const relaxed of rel ? [false, true] : [false]) {
    const t0 = performance.now(); const t = await loadParadee({ model: m, espeak, relaxed, int8: true }); const tl = performance.now() - t0;
    const t1 = performance.now(); let n = 0; for (const s of ref.texts) n += (await t.synth(s)).length; const dt = performance.now() - t1;
    ok(n > 0, `${m} ${relaxed ? "relaxed" : "SIMD128"} int8: load ${tl.toFixed(0)} ms, ${(n / 24000).toFixed(1)} s of audio at ${(n / 24 / dt).toFixed(0)}x real time`);
  }
}
console.log(fails ? `${fails} check(s) FAILED` : "all checks passed"); process.exit(fails ? 1 : 0);
