let active = null;
let epoch = 0;
let liveVolume;
const clampVolume = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(1, Number(value))) : 1;
const emit = (value, readId) => chrome.runtime.sendMessage({target: 'background', op: 'status', value, readId}).catch(() => {});
function dispose() {
  const old = active; active = null;
  if (!old) return;
  old.worker?.terminate();
  clearInterval(old.progress); clearInterval(old.wordClock); clearTimeout(old.ack);
  for (const node of old.nodes) {node.onended = null; try { node.stop(); } catch {}}
  old.ctx.close().catch(() => {});
}
function fail(job, error) {
  if (active !== job) return;
  dispose();
  emit({state: 'error', message: String(error?.message || error)}, job.readId);
}
function finish(job) {
  if (active !== job || !job.done || job.nodes.size) return;
  const seconds = job.samples / 24000;
  dispose();
  emit({state: 'done', message: `Finished · ${seconds.toFixed(1)} seconds of speech.`}, job.readId);
}
async function start(text, settings, readId) {
  const token = ++epoch;
  dispose();
  await emit({state: 'loading', message: 'Loading your local voice…'}, readId);
  if (token !== epoch) return;
  const {voices} = await (await fetch('voices.json')).json();
  if (token !== epoch) return;
  const id = Object.hasOwn(voices, settings.voice) ? settings.voice : 'heart';
  const v = voices[id];
  const speed = Math.max(0.7, Math.min(1.5, Number(settings.speed) || 1));
  const ctx = new AudioContext({sampleRate: 24000});
  const gain = ctx.createGain();
  gain.gain.value = liveVolume ?? clampVolume(settings.volume);
  gain.connect(ctx.destination);
  const job = active = {ctx, gain, nodes: new Set(), samples: 0, end: 0, done: false, first: null, voice: v.name, readId, pendingWords: [], timeline: [], lastWord: -1};
  try {
    await ctx.resume();
    if (active !== job) return;
    if (ctx.state !== 'running') throw Error('Audio is blocked. Open the extension and try Read text.');
    const worker = job.worker = new Worker('web/tts-worker.mjs', {type: 'module'});
    const acknowledge = () => {
      if (active !== job) return;
      if (job.end - ctx.currentTime > 4) job.ack = setTimeout(acknowledge, 100);
      else worker.postMessage({op: 'ack'});
    };
    worker.onerror = e => fail(job, e.message || 'The speech engine could not start.');
    worker.onmessage = ({data: m}) => {
      if (active !== job) return;
      if (m.op === 'loaded') {
        worker.postMessage({op: 'speak', id: 1, text, speed});
      } else if (m.op === 'chunk' && m.samples.length) {
        job.pendingWords.push(...(m.words || []));
        const buffer = ctx.createBuffer(1, m.samples.length, 24000);
        buffer.copyToChannel(m.samples, 0);
        const node = ctx.createBufferSource(); node.buffer = buffer; node.connect(job.gain);
        const when = Math.max(ctx.currentTime + 0.035, job.end);
        job.first ??= when;
        job.end = when + buffer.duration;
        const sampleEnd = job.samples + m.samples.length;
        while (job.pendingWords.length && job.pendingWords[0].start < sampleEnd) {
          const cue = job.pendingWords.shift();
          if (cue.end > job.samples) job.timeline.push({word: cue.word, time: when + Math.max(0, cue.start - job.samples) / 24000});
        }
        job.samples += m.samples.length;
        job.nodes.add(node);
        node.onended = () => {node.disconnect(); job.nodes.delete(node); finish(job);};
        node.start(when);
        if (!job.progress) {
          const progress = () => {
            if (active === job) emit({state: 'reading', message: `Reading with ${v.name} · ${Math.max(0, ctx.currentTime - job.first).toFixed(0)}s`, voice: id}, readId);
          };
          progress(); job.progress = setInterval(progress, 700);
          // Use the playback clock, including real buffer gaps, rather than a
          // wall-clock timer or an estimate based on text length.
          job.wordClock = setInterval(() => {
            if (active !== job) return;
            let cue;
            while (job.timeline.length && job.timeline[0].time <= ctx.currentTime) cue = job.timeline.shift();
            if (cue && cue.word !== job.lastWord) {
              job.lastWord = cue.word;
              chrome.runtime.sendMessage({target: 'background', op: 'word', readId, word: cue.word}).catch(() => {});
            }
          }, 20);
        }
        acknowledge();
      } else if (m.op === 'done') {
        job.done = true; finish(job);
      } else if (m.op === 'error' || m.op === 'skipped') {
        fail(job, m.message || 'This text could not be read.');
      }
    };
    let options = {op: 'load', kind: 'paradee', model: v.default_model, gainDb: v.gain_db, text};
    if (v.engine !== 'paradee') {
      const model = new Uint8Array(await (await fetch(v.pdn)).arrayBuffer());
      if (active !== job) return;
      options = {op: 'load', kind: 'pv', model, join: v.join, gainDb: v.gain_db, text};
      worker.postMessage(options, [model.buffer]);
    } else worker.postMessage(options);
  } catch (e) {fail(job, e);}
}
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (sender.id !== chrome.runtime.id || m.target !== 'audio') return;
  if (m.op === 'read') {
    start(m.text, m.settings, m.readId).catch(e => emit({state: 'error', message: e.message}, m.readId));
    respond({ok: true});
  } else if (m.op === 'stop') {++epoch; dispose(); respond({ok: true});}
  else if (m.op === 'volume') {
    liveVolume = clampVolume(m.volume);
    if (active) {
      const now = active.ctx.currentTime;
      active.gain.gain.cancelScheduledValues(now);
      active.gain.gain.setTargetAtTime(liveVolume, now, 0.015);
    }
    respond({ok: true});
  }
});
