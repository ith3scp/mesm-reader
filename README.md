# mesm Reader

Select English text, right-click, and listen. An offline Chromium extension built with [mesm-tts](https://huggingface.co/mesmertech/mesm-tts), with word-by-word highlighting synchronized to generated speech.

![mesm Reader popup](docs/preview.png)

## Features

- Ten local voices, with American and British accents.
- Context-menu reading, plus a panel for pasted text.
- Word highlighting based on the model's phoneme durations and the audio playback clock.
- Reading speed from 0.7× to 1.5×; live 0–100% volume and mute/restore.
- Saved preferences, keyboard-accessible controls, and a locally bundled Inter font.
- No account, API key, server, telemetry, or runtime downloads.

## Install

Download and extract the package, or clone this repository:

```sh
git clone git@github.com:ith3scp/mesm-reader.git
```

Open your browser's extension manager: `opera://extensions`, `chrome://extensions`, or `edge://extensions`. Enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`. Keep that folder in place after installation. No Node.js or Python installation is needed to use the extension.

For updates, replace the files or pull the repository, click **Reload** on the extension card, and refresh the page you want to read.

## Use

Select text and choose **Read selection with mesm** from the right-click menu. The panel controls voice, speed and volume. Voice and speed apply to the next reading; volume changes immediately. Selecting another passage replaces the current reading.

Press **Alt+Shift+X** or the panel's **Stop** button to stop. If another app uses the shortcut, change the binding in your browser's extension shortcut settings. Paste text into the panel when page selection is unavailable.

English only. The limit is 50,000 characters per reading. Highlighting needs accessible page text: browser-internal pages, some PDF viewers, text inputs, canvas content and cross-origin frames may not support it. Pages that replace their text nodes while reading can interrupt highlighting. Alignment follows model durations; it is not a human-verified forced-alignment transcript. Firefox and Safari are not supported by this Manifest V3/offscreen implementation.

## Privacy and permissions

Text and audio are processed locally. Voice, speed and volume are saved in extension-local storage. Temporary playback state contains tab/frame identifiers and a reading ID, not the selected passage; it is cleared when playback ends. Highlights are cleared on completion, stop, error, or replacement. The selected text stays in memory only for the current reading.

| Permission | Purpose |
| --- | --- |
| `contextMenus` | Read a selection from the right-click menu. |
| `storage` | Save preferences and temporary playback state. |
| `offscreen` | Keep audio playing after the popup closes. |
| `activeTab` | Temporarily access the page when you invoke the extension. |
| `scripting` | Highlight the selected words on that page. |

No persistent host permissions or externally connectable endpoints are requested. The content security policy limits connections, scripts, fonts and workers to packaged resources; WebAssembly is enabled for local inference.

## Development and verification

Node.js 22+ is required for development; Python 3 is used only for ZIP packaging.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:e2e
npm run package
```

`npm test` checks assets, model timing, deterministic audio parity, rare-word fallback, release metadata and accidental local paths. The browser test loads the real extension in an isolated Chromium profile and verifies offline UI, live audio volume, persisted preferences, reading and stopping. It closes the profile afterwards. `npm run build:timing` regenerates Heart's duration getter from the included original WASM binaries; it does not retrain the model or alter audio calculations.

The ZIP is written to `dist/mesm-reader-1.4.1.zip`. Git metadata, dependencies, test profiles and generated files are excluded. The package includes licenses and the third-party source archives for redistribution. Do not copy a development profile or `.env` file into a release.

## Licensing and attribution

Extension integration code and the mesm-tts assets are Apache-2.0; see [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt). This does **not** make every bundled dependency Apache-licensed.

The local rare-word fallback contains eSpeak-NG, distributed under GPL-3.0. Its full license is in `vendor/espeak-ng/COPYING`. The documented source fork, distribution source, build instructions and pinned references are provided in [third_party/README.md](third_party/README.md). Preserve these files and comply with the applicable GPL terms when redistributing that component. Inter is under SIL OFL-1.1; its license is in `fonts/INTER-LICENSE.txt`.

The voices are synthetic. Do not misrepresent them as recordings of real people. This project is not affiliated with the upstream model authors or browser vendors.
