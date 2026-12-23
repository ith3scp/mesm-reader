# eSpeak-NG source and build information

The public package uses **@echogarden/espeak-ng-emscripten 0.3.5** for the rare-word fallback. The adapter is `vendor/espeak-phonemizer.mjs`; it strips eSpeak's phoneme separators before passing IPA to the existing English frontend. No server is involved.

Runtime files `vendor/espeak-ng/espeak-ng.js` and `espeak-ng.data` come unmodified from the npm package. `COPYING` contains GPL-3.0. The previously used phonemizer 1.2.1 prebuilt bundle is not distributed in this release.

Sources are supplied alongside the binaries, without requiring an account:

- `sources/espeak-ng-emscripten-0.3.5.tar.gz`: distribution repository at `ea36b43595facf07f1c5dc487b9f0de3340c1b5e`, the npm release's recorded `gitHead`. Includes the upstream README and release files.
- `sources/espeak-ng-ae87fc2.tar.gz`: [the source fork documented by that distribution](https://github.com/echogarden-project/espeak-ng), pinned to `ae87fc2ecc830593dc0cd62a6242cdf73c68b357`, the last fork commit preceding publication of 0.3.5. Includes C/C++ sources, data sources and `build-emscripten.sh`.

These are also available directly from this repository's `third_party/sources/` directory. Binary/source hashes are recorded in `ASSETS.sha256`.

## Build

Extract the eSpeak-NG source archive. On Linux (or WSL), install the native build prerequisites listed in the distribution README, CMake, and the Emscripten SDK. Activate the SDK and run `./build-emscripten.sh` from the extracted source directory. The outputs are `emscripten/espeak-ng.js` and `emscripten/espeak-ng.data`.

Copy those outputs into `vendor/espeak-ng/` and run the project's tests. This is the upstream documented source build, not a claim that arbitrary Emscripten versions produce byte-identical release artifacts. The source archives and license must remain available when redistributing the supplied runtime.
