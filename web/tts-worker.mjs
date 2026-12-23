// The TTS Generator's synthesis worker, one voice per worker. Heart (kind "paradee") runs on the release bundle in ./v2/ (unmodified);
// the Phonon voices (kind "pv") on ./pv/, the pdn build with the PText text side, which reads its front-end data from ./v2/
// (byte-identical). Text -> sentences -> misaki-lite phonemes -> pdn, streamed chunk by chunk, with the voice's natural sentence
// joins (./pv/flow.mjs) and level (gainDb, then a soft knee above 0.9). Times the engine separately from the text front end.
//   in:  {op: "load", kind?, model: Uint8Array | "v2f" | "v2f_lite" | "v2g", text?, join?, gainDb?}  {op: "speak", id, text, speed}  {op: "stop"}
//   out: {op: "loaded", build, int8, load_ms}  {op: "chunk", id, samples, pcm, peaks}  {op: "skipped", id, sentence, message}
//        {op: "done", id, audio_s, synth_ms, g2p_ms, first_ms, total_ms, memory_mb}  {op: "error", id, message}
import { normJoin, joinStream } from "./pv/flow.mjs";

let tts = null, join = null, gain = 1, current = 0;
const now = () => performance.now();
// eSpeak NG (1.3 MB, ~0.4 s of CPU to import and start) loads only when a word needs it. The engines warm it up in the background
// with phonemize("Hi.") once a voice speaks, which would cost every new voice's worker that much during its first line; "Hi" is in
// the lexicon, so that call is never a real one.
let espeak = null;
const espeakUrl = new URL("./espeak.mjs", import.meta.url).href;
const lazyEspeak = async () => ({
  phonemize: (text, lang) => (text === "Hi." && !espeak ? Promise.resolve("") : (espeak ??= import(espeakUrl)).then((m) => m.phonemize(text, lang))),
});
// For the page: the shaped samples, their 16-bit PCM (for the WAV) and 20 ms peaks (for the waveform), so its main thread does no
// per-sample work. `m` carries a 20 ms block across chunks of one utterance.
const BLOCK = 480;
function shape(x, m) {
  const pcm = new Int16Array(x.length), peaks = [];
  for (let i = 0; i < x.length; i++) {
    const y = x[i] * gain, a = Math.abs(y);
    const v = (x[i] = a <= 0.9 ? y : Math.sign(y) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    if (Math.abs(v) > m.peak) m.peak = Math.abs(v);
    if (++m.carry === BLOCK) { peaks.push(m.peak); m.carry = 0; m.peak = 0; }
  }
  return { pcm, peaks: Float32Array.from(peaks) };
}
// a macrotask without setTimeout's 4 ms clamp, so a "stop" can arrive between chunks
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

let releaseChunk = null;
const waitForPlayback = () => new Promise(resolve => { releaseChunk = resolve; });
self.onmessage = async ({ data: m }) => {
  if (m.op === "ack") { releaseChunk?.(); releaseChunk = null; return; }
  try {
    if (m.op === "load") {
      const pv = m.kind === "pv";
      const mod = await import(pv ? "./pv/pv.mjs" : "./v2/paradee.mjs");
      const opts = { model: m.model, text: m.text, espeak: lazyEspeak };
      if (pv) {
        const relaxed = mod.relaxedSimdSupported();
        Object.assign(opts, { base: new URL("./v2/", import.meta.url).href, relaxed, wasm: new URL(`./pv/engine/${relaxed ? "pdn_r" : "pdn"}.wasm`, import.meta.url).href });
      }
      tts = await mod.loadParadee(opts);
      join = normJoin(m.join);
      gain = 10 ** ((m.gainDb ?? 0) / 20);
      self.postMessage({ op: "loaded", build: tts.info.build, int8: !!tts.info.int8, load_ms: tts.info.load_ms });
      return;
    }
    if (m.op === "stop") { current = 0; return; }
    if (m.op !== "speak") return;
    const id = (current = m.id), meter = { carry: 0, peak: 0 };
    const t0 = now(); let synth = 0, g2p = 0, n = 0, first = 0, piece = 0;
    const timed = function* (it) { for (;;) { const t = now(), r = it.next(); synth += now() - t; if (r.done) return; yield r.value; } };
    // each sentence is phonemised once, on demand: the join of a sentence needs to know whether any later one will be spoken
    const S = tts.splitSentences(m.text), plans = [];
    const plan = (k) => (plans[k] ??= (async () => {
      const t = now();
      try { return { ps: (await tts.plan(S[k])).filter((p) => p.ids.length > 2) }; }
      catch (e) { return { ps: [], err: String(e?.message || e) }; }
      finally { g2p += now() - t; }
    })());
    let wordBase = 0;
    for (let k = 0; k < S.length; k++) {
      const { ps, err } = await plan(k);
      if (err) { self.postMessage({ op: "skipped", id, sentence: S[k], message: err }); continue; }
      for (let p = 0; p < ps.length; p++) {
        const isLast = async () => {
          if (p < ps.length - 1) return false;
          for (let q = k + 1; q < S.length; q++) if ((await plan(q)).ps.length) return false;
          return true;
        };
        const pieceStart = n;
        let boundaries = [], leadTrim = 0, sentTiming = false;
        const onTiming = (durations, samplesPerFrame) => {
          const cumulative = [0];
          for (const frames of durations) cumulative.push(cumulative.at(-1) + frames * samplesPerFrame);
          boundaries = (ps[p].words || []).map(w => ({word: wordBase + w.word, start: cumulative[w.first], end: cumulative[w.last]}));
        };
        for await (const value of joinStream(piece, timed(tts.engine.stream(ps[p].ids, m.speed ?? 1, 16, 40, onTiming)), join, isLast, 12000, cut => {leadTrim = cut;})) {
          if (current !== id) return;
          if (!first) first = now() - t0;
          n += value.length;
          const { pcm, peaks } = shape(value, meter);
          const playback = waitForPlayback();
          const words = sentTiming ? [] : boundaries.map(w => ({word: w.word, start: pieceStart + Math.max(0, w.start - leadTrim), end: pieceStart + Math.max(0, w.end - leadTrim)}));
          sentTiming = true;
          self.postMessage({ op: "chunk", id, samples: value, pcm, peaks, words }, [value.buffer, pcm.buffer, peaks.buffer]);
          await playback;
          await yieldNow();
          if (current !== id) return;
        }
        piece++;
      }
      wordBase += (S[k].match(/\S+/g) || []).length;
    }
    if (meter.carry) self.postMessage({ op: "chunk", id, samples: new Float32Array(0), pcm: new Int16Array(0), peaks: Float32Array.of(meter.peak) });
    self.postMessage({ op: "done", id, audio_s: n / 24000, synth_ms: synth, g2p_ms: g2p, first_ms: first, total_ms: now() - t0,
      memory_mb: tts.engine.memoryBytes() / 1e6 });
  } catch (e) { self.postMessage({ op: "error", id: m.id, message: String(e?.message || e) }); }
};
