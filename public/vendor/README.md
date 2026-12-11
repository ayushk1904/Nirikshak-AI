Mediabunny 1.66.7, unmodified standalone ESM bundle (`mediabunny.min.mjs`,
served here with a `.js` extension).

Source: https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.7.tgz
Project: https://github.com/Vanilagy/mediabunny
License: Mozilla Public License 2.0, reproduced in mediabunny-LICENSE.txt.

Loaded only by the cloud video preparation worker; local analysis has no codec
library dependency. Browser WebCodecs performs encoding and decoding locally.

`onnxruntime-ThirdPartyNotices.txt` is Microsoft's unmodified notices file from
https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/ThirdPartyNotices.txt.
Browser build assets come from the pinned `onnxruntime-web@1.31.1` npm package
(MIT license). `prepare:browser` copies its runtime, license and notices into
the generated public runtime folder.
