// Drop-in for Chickadee's extension/src/engine.js loadParadee() (runtime agent; a local sketch for the user: applied nowhere,
// not published). Two changes in one:
//  * engine: onnxruntime-web (21.6 MB jsep wasm, ~3.3 s cold start, ~0.8 GB peak for v2f) -> pdn (33 kB brotli wasm, ~0.1 s,
//    ~25 MB), 2.1-2.3x faster per sentence on one core;
//  * front end: kokoro-js's eSpeak NG chain (+0.97 pp WER on DEV-400 vs the misaki phonemes Paradee was trained on) ->
//    misaki-lite (misaki's own lexicon and rules in JS: DEV WER +0.06 pp, within noise). eSpeak NG stays as the fallback for
//    unknown words, loaded lazily from the `phonemizer` package Chickadee already ships (via kokoro-js).
//
// Steps:
//  1. Copy candidates/final/web/ to extension/ext/paradee/ (the engine iframe is an extension page, so no web_accessible_resources;
//     the manifest's "script-src 'self' 'wasm-unsafe-eval'" already allows WebAssembly; no COOP/COEP needed).
//  2. In src/engine.js, replace loadParadee() with the one below and add the import. Kokoro keeps onnxruntime-web; Paradee no
//     longer uses it, and paradee/paradee.onnx + its build.mjs download can go.
//  3. node build.mjs: esbuild bundles paradee.mjs and its dynamic import of frontend/kokoro-phonemize.mjs, whose bare
//     "phonemizer" import resolves to node_modules/phonemizer (already there for kokoro-js).
import { RawAudio } from '@huggingface/transformers';
import { loadParadee as loadPdn } from '../ext/paradee/paradee.mjs';

// Chickadee calls model.generate(sentence, { voice, speed }) once per sentence and plays the RawAudio's blob; speed is applied by
// the <audio> element's playbackRate, and Paradee has one voice, so both options are ignored here.
async function loadParadee() {
  const tts = await loadPdn({ base: chrome.runtime.getURL('paradee/'), model: 'v2f' });   // or 'v2f_lite' (smaller, faster)
  return { tts, generate: async (text) => new RawAudio(await tts.synth(text), tts.sampleRate) };
}

// Optional, later: stream instead of whole sentences (first audio after ~20-40 ms instead of the whole sentence) by feeding
// tts.stream(text) into an AudioWorklet (player.mjs) instead of an <audio> element; the highlighting would then follow
// onSentence callbacks rather than <audio> events.
