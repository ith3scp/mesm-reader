// Local eSpeak-NG adapter. eSpeak-NG is GPL-3.0; see espeak-ng/COPYING.
import createESpeakNG from './espeak-ng/espeak-ng.js';

const options = {locateFile: name => new URL(`./espeak-ng/${name}`, import.meta.url).href};
if (typeof process !== 'undefined' && process.versions?.node) {
  const {readFileSync} = await import('node:fs');
  options.getPreloadedPackage = () => {
    const data = readFileSync(new URL('./espeak-ng/espeak-ng.data', import.meta.url));
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  };
}
const ready = createESpeakNG(options).then(module => new module.eSpeakNGWorker());

export async function phonemize(text, language = 'en-us') {
  const worker = await ready;
  worker.set_voice(language);
  const result = worker.synthesize_ipa(text);
  if (result.code !== 0) throw new Error(`Could not phonemize this text (eSpeak-NG ${result.code}).`);
  return result.ipa.replaceAll('_', '').split('\n').filter(line => line.trim().length);
}
