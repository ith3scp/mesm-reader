const $ = id => document.getElementById(id);
const send = (op, extra = {}) => chrome.runtime.sendMessage({target: 'background', op, ...extra});
const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
let lastAudibleVolume = 100;
let submitting = false;
function render(playback) {
  if (!playback) return;
  const titles = {idle: 'Ready to read', loading: 'Preparing your voice', reading: 'Reading aloud', done: 'All done', error: 'Something went wrong'};
  const title = playback.message === 'Stopped.' ? 'Reading stopped' : titles[playback.state] || titles.idle;
  if ($('status-title').textContent !== title) $('status-title').textContent = title;
  $('status-message').textContent = playback.state === 'idle' && playback.message !== 'Stopped.' ? 'Select some English text to get started.' : playback.message;
  $('status').dataset.state = playback.state;
  $('stop').disabled = !['loading', 'reading'].includes(playback.state);
}
function paintRange(id) {
  const input = $(id);
  const fraction = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty('--fill', `${fraction * 100}%`);
  input.setAttribute('aria-valuetext', id === 'volume' ? `${input.value} percent` : `${Number(input.value).toFixed(2)} times normal speed`);
}
function updateVolume() {
  const value = Number($('volume').value);
  if (value > 0) lastAudibleVolume = value;
  $('volume-value').textContent = `${value}%`;
  $('mute').setAttribute('aria-pressed', String(value === 0));
  $('mute').setAttribute('aria-label', value === 0 ? 'Unmute' : 'Mute');
  $('mute').title = value === 0 ? `Unmute to ${lastAudibleVolume}%` : 'Mute';
  $('mute-icon').setAttribute('href', value === 0 ? '#i-muted' : '#i-sound');
  paintRange('volume');
}
function updateSpeed() {
  $('rate').textContent = `${Number($('speed').value).toFixed(2)}×`;
  $('reset-speed').disabled = Number($('speed').value) === 1;
  paintRange('speed');
}
function updateText() {
  $('text-count').textContent = `${$('text').value.length.toLocaleString('en-US')} / 50,000`;
  $('read').disabled = submitting || !$('text').value.trim();
}
function ticks(id, count, major) {
  for (let i = 0; i < count; i++) {const mark = document.createElement('i'); if (major.includes(i)) mark.className = 'major'; $(id).append(mark);}
}
try {
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;
  const [{voices}, settings] = await Promise.all([
    fetch('voices.json').then(r => {if (!r.ok) throw Error('Could not load the voice list. Reload the extension and try again.'); return r.json();}),
    chrome.storage.local.get({voice: 'heart', speed: 1, volume: 1, lastAudibleVolume: 1})
  ]);
  for (const [id, voice] of Object.entries(voices)) {
    const option = document.createElement('option'); option.value = id;
    option.textContent = `${voice.name} · ${voice.gender === 'female' ? 'Female' : 'Male'}`;
    $('voice').append(option);
  }
  function updateVoice() {
    const voice = voices[$('voice').value];
    $('voice-avatar').textContent = voice.name[0];
    $('voice-meta').textContent = voice.accent === 'uk' ? 'British English' : 'American English';
  }
  $('voice').value = Object.hasOwn(voices, settings.voice) ? settings.voice : 'heart';
  $('speed').value = clamp(settings.speed, .7, 1.5, 1);
  $('volume').value = Math.round(clamp(settings.volume, 0, 1, 1) * 100);
  lastAudibleVolume = Math.round(clamp(settings.lastAudibleVolume, .01, 1, 1) * 100);
  ticks('speed-ticks', 17, [0, 6, 16]); ticks('volume-ticks', 9, [0, 4, 8]);
  updateVoice(); updateSpeed(); updateVolume(); updateText();
  const showError = e => render({state: 'error', message: e.message});
  const save = () => chrome.storage.local.set({voice: $('voice').value, speed: Number($('speed').value)});
  const saveVolume = () => send('volume', {volume: Number($('volume').value) / 100}).catch(showError);
  $('voice').addEventListener('change', () => {updateVoice(); save().catch(showError);});
  $('speed').addEventListener('input', () => {updateSpeed(); save().catch(showError);});
  $('reset-speed').addEventListener('click', () => {$('speed').value = 1; updateSpeed(); save().catch(showError);});
  $('volume').addEventListener('input', () => {updateVolume(); saveVolume();});
  $('mute').addEventListener('click', () => {$('volume').value = Number($('volume').value) === 0 ? lastAudibleVolume : 0; updateVolume(); saveVolume();});
  $('text').addEventListener('input', () => {$('text-error').hidden = true; updateText();});
  $('read').addEventListener('click', async () => {
    if (!$('text').value.trim() || submitting) return;
    submitting = true; updateText();
    try {await save(); const result = await send('read', {text: $('text').value}); if (!result?.ok) throw Error(result?.error || 'Could not start reading. Please try again.');}
    catch(e) {$('text-error').textContent = e.message; $('text-error').hidden = false;}
    finally {submitting = false; updateText();}
  });
  $('stop').addEventListener('click', () => send('stop').catch(showError));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.playback) render(changes.playback.newValue);
    if (area === 'local') {
      if (changes.volume) {$('volume').value = Math.round(clamp(changes.volume.newValue, 0, 1, 1) * 100); updateVolume();}
      if (changes.speed) {$('speed').value = clamp(changes.speed.newValue, .7, 1.5, 1); updateSpeed();}
      if (changes.voice && Object.hasOwn(voices, changes.voice.newValue)) {$('voice').value = changes.voice.newValue; updateVoice();}
    }
  });
  await send('sync'); render((await chrome.storage.session.get('playback')).playback);
} catch(e) {render({state: 'error', message: e.message});}
