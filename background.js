import {selectionHighlight} from './highlight.js';

let creating;
let revision = 0;
let volumeRevision = 0;
let highlightOperations = Promise.resolve();
const IDLE = {state: 'idle', message: 'Select text on a page, then right-click to read it.'};

function highlightOperation(task) {
  const next = highlightOperations.then(task);
  highlightOperations = next.catch(() => {});
  return next;
}
async function pageHighlight(source, op, id, text) {
  if (!source) return false;
  try {
    const target = {tabId: source.tabId, frameIds: [source.frameId]};
    const css = `::highlight(mesm-reader-${id}) { background-color: rgba(130, 195, 155, 0.20); }`;
    if (op === 'show') await chrome.scripting.insertCSS({target, css, origin: 'AUTHOR'});
    else if (op === 'clear') await chrome.scripting.removeCSS({target, css, origin: 'AUTHOR'});
    const results = await chrome.scripting.executeScript({
      target,
      world: 'MAIN',
      func: selectionHighlight, args: [op, id, text ?? '']
    });
    return results[0]?.result === true;
  } catch {return false;} // A closed/navigated or restricted page must not interrupt speech.
}
async function clearHighlight() {
  const {activeRead} = await chrome.storage.session.get('activeRead');
  await chrome.storage.session.remove('activeRead');
  if (activeRead) await pageHighlight(activeRead.source, 'clear', activeRead.id);
}
async function status(value, readId) {
  await highlightOperation(async () => {
    const {activeRead} = await chrome.storage.session.get('activeRead');
    if (readId && activeRead?.id !== readId) return;
    if (value.state === 'reading' && activeRead?.source && !activeRead.shown) {
      await pageHighlight(activeRead.source, 'show', activeRead.id);
      await chrome.storage.session.set({activeRead: {...activeRead, shown: true}});
    } else if (['idle', 'done', 'error'].includes(value.state)) await clearHighlight();
    await chrome.storage.session.set({playback: value});
    const badge = {loading: '…', reading: '▶', error: '!'}[value.state] || '';
    await chrome.action.setBadgeText({text: badge});
    await chrome.action.setBadgeBackgroundColor({color: value.state === 'error' ? '#b93838' : '#216b58'});
  });
}
async function hasDocument() {
  return (await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL('offscreen.html')]})).length > 0;
}
async function ensureDocument() {
  if (await hasDocument()) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK'], justification: 'Play locally generated speech for text explicitly selected by the user.'});
  }
  try { await creating; } finally { creating = null; }
}
async function read(text, source) {
  if (typeof text !== 'string' || !text.trim()) throw Error('Select or paste some English text first.');
  if (text.length > 50000) throw Error('Please read a smaller selection (up to 50,000 characters).');
  const request = ++revision;
  const readId = crypto.randomUUID();
  await highlightOperation(async () => {
    if (request !== revision) return;
    await clearHighlight();
    const captured = await pageHighlight(source, 'capture', readId, text);
    await chrome.storage.session.set({activeRead: {id: readId, source: captured ? source : null, shown: false}});
  });
  if (request !== revision) return;
  const settings = await chrome.storage.local.get({voice: 'heart', speed: 1, volume: 1});
  await ensureDocument();
  if (request !== revision) return;
  await status({state: 'loading', message: 'Loading your local voice…'});
  if (request !== revision) return;
  const response = await chrome.runtime.sendMessage({target: 'audio', op: 'read', text: text.trim(), settings, readId});
  if (!response?.ok) throw Error(response?.error || 'The audio engine did not respond. Please try again.');
}
async function stop() {
  ++revision;
  await highlightOperation(clearHighlight);
  if (await hasDocument()) await chrome.runtime.sendMessage({target: 'audio', op: 'stop'});
  await status({...IDLE, message: 'Stopped.'});
}
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({id: 'read', title: 'Read selection with mesm', contexts: ['selection']});
  chrome.contextMenus.create({id: 'stop', title: 'Stop reading', contexts: ['action']});
  await status(IDLE);
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const source = Number.isInteger(tab?.id) ? {tabId: tab.id, frameId: info.frameId ?? 0} : null;
  const task = info.menuItemId === 'read' ? read(info.selectionText, source) : stop();
  task.catch(e => status({state: 'error', message: e.message}));
});
chrome.commands.onCommand.addListener(command => {
  if (command === 'stop-reading') stop().catch(e => status({state: 'error', message: e.message}));
});
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (sender.id !== chrome.runtime.id || m.target !== 'background') return;
  (async () => {
    if (m.op === 'read') await read(m.text);
    else if (m.op === 'volume') {
      const request = ++volumeRevision;
      const number = Number(m.volume);
      const volume = Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : 1;
      await chrome.storage.local.set(volume > 0 ? {volume, lastAudibleVolume: volume} : {volume});
      if (await hasDocument() && request === volumeRevision) await chrome.runtime.sendMessage({target: 'audio', op: 'volume', volume});
    }
    else if (m.op === 'stop') await stop();
    else if (m.op === 'status') await status(m.value, m.readId);
    else if (m.op === 'word') await highlightOperation(async () => {
      const {activeRead} = await chrome.storage.session.get('activeRead');
      if (activeRead?.id === m.readId && Number.isInteger(m.word)) await pageHighlight(activeRead.source, 'word', activeRead.id, m.word);
    });
    else if (m.op === 'sync' && !(await hasDocument())) await status(IDLE);
    return {ok: true};
  })().then(respond, async e => {await status({state: 'error', message: e.message}); respond({ok: false, error: e.message});});
  return true;
});
