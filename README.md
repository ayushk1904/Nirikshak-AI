# Nirikshak AI

Upload drone MP4 footage and review actual skyPeak object detections, timestamped bounding boxes, per-frame counts, filters, and evidence-linked answers. The home page gives a short introduction, explains that Nirikshan means Monitoring, and includes an interactive illustrated preview. **Start monitoring** leads to the upload area. Daily patrol and Safety incident remain clearly labeled simulations in the patrol selector.

Open the [Hugging Face workspace](https://huggingface.co/spaces/ayushk1904/nirikshak-ai) for cloud analysis, or the [GitHub Pages app](https://ayushk1904.github.io/Nirikshak-AI/#overview) for Device GPU analysis. Both public apps work independently of the developer's PC. Cloud Detailed is the default on Hugging Face; Device GPU processes footage on the visitor's hardware without uploading it.

## Contents

- [Run locally](#run-locally)
- [Supported videos and modes](#supported-videos-and-modes)
- [Upload and analyze](#upload-and-analyze)
- [Detection chat](#detection-chat)
- [Build and verify](#build-and-verify)
- [Fine-tune vehicle classification](#fine-tune-vehicle-classification)
- [Hosting](#hosting)
- [Optional offline export](#optional-offline-export)
- [Structure](#structure)
- [Technical architecture](#technical-architecture)
- [End-to-end technical workflow](#end-to-end-technical-workflow)
- [Tracking and repeated-appearance rules](#tracking-and-repeated-appearance-rules)
- [Result format and HTTP API](#result-format-and-http-api)
- [Configuration reference](#configuration-reference)
- [Measured performance](#measured-performance)
- [Training pipeline details](#training-pipeline-details)
- [Troubleshooting](#troubleshooting)
- [Storage and deployment boundaries](#storage-and-deployment-boundaries)

## Run locally

Requires Node.js 20 or newer, Python, and one object detection `.pt` file in `models/`. No npm packages, API keys, or cloud services are required.

The model weights, uploaded footage, generated results, and Python environment are not included in Git. After cloning, create `models/` and provide the weights before analyzing videos. The tested development environment used Python 3.14.7; choose a Python version supported by the PyTorch and Ultralytics packages you install.

```sh
python -m pip install -r requirements-inference.txt
npm start
```

Open **http://localhost:5173**. `npm start` runs the frontend and upload API together and prewarms a reusable Python/model worker. `yolo.exe` does not need to be on PATH. To choose another port, run `npm start -- --port 5175`. Stop the server with Ctrl+C.

The home page is at `/` or `#home`; the dashboard opens at `#overview`. Click the logo from the dashboard to return home. The landing-page class filters are an illustration; actual model results appear after uploading a video in the dashboard.

The existing model is `models/skyPeak-11n_best (1).pt`. If there are multiple weights files, set `NIRIKSHAK_MODEL` to the desired path. The upload API and `npm run analyze` automatically use `.venv/Scripts/python.exe` on Windows (`.venv/bin/python` elsewhere) when present. `NIRIKSHAK_PYTHON` overrides that choice.

The tested local GPU environment used CUDA-enabled PyTorch 2.15.0 and torchvision 0.29.2 in `.venv` with an RTX 5060. That environment is not distributed with the repository. A comparable Windows GPU setup can be created with:

```powershell
python -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install torch==2.15.0+cu132 torchvision==0.29.2+cu132 --index-url https://download.pytorch.org/whl/cu132
.\.venv\Scripts\python.exe -m pip install -r requirements-inference.txt
```

Use a PyTorch CUDA build compatible with your GPU and driver; see [PyTorch installation](https://docs.pytorch.org/get-started/). A CPU runtime remains supported.

## Supported videos and modes

The upload optimization applies to supported **MP4 videos up to the app's 1 GB limit (1,073,741,824 bytes)**. The MP4 extension alone does not establish codec support. Cloud Detailed and Cloud Fast require browser video decoding and H.264 encoding through WebCodecs; Original mode requires a codec the Python/OpenCV backend can decode. Device GPU requires a secure browser context, WebGPU, WebCodecs decoding, OffscreenCanvas and workers. If browser preparation is unsupported, select Original or export the footage as an H.264 MP4. Other containers must be converted to MP4 first.

| Mode | Video transfer | Frame coverage | Tracking and review |
| --- | --- | --- | --- |
| Cloud Detailed (Hugging Face default) | Compressed copy, longest edge up to 960 px, target 3 Mbps | Source frame rate retained | BoT-SORT/ReID and repeated-appearance analysis |
| Cloud Fast | Compressed copy, longest edge up to 960 px, target 1.5 Mbps | Up to 10 fps; brief events can be missed | BoT-SORT/ReID on the copy |
| Original | Original MP4 bytes | Every source frame | Existing Python model and BoT-SORT/ReID |
| Device GPU | No video upload | Every decoded frame | Short-term box-overlap tracking; use a cloud mode for appearance ReID and repeated-appearance analysis |

The same trained detector is used across these modes. Its supported classes are pedestrian, people, bicycle, car, van, truck, tricycle, awning-tricycle, bus and motor; it does not detect every possible object. Compression can affect detection accuracy even when every frame is retained. Device GPU results stay in the current tab, so export JSON before closing or refreshing it.

Preparation, transfer, GPU waiting and analysis are separate stages. Their durations depend on video length, resolution, codec, content, device performance and connection speed. Accepting a file within the size limit does not guarantee a particular completion time or that a long recording fits the free cloud GPU allocation. See [Cloud upload and analysis speed](#cloud-upload-and-analysis-speed) for the measured results and limits.

## Upload and analyze

The dashboard starts with a single file drop area. Frames and Alerts have empty states until results are available; examples are accessible through **Try an example**. In results, click an object class to open its filtered frames. **Frame details** contains the analyzed image and model information.

1. Click **Choose file**, or drag an MP4 onto the workspace. Files can be up to 1 GB.
2. Cloud Detailed/Fast first prepare the analysis copy, then show upload progress, GPU waiting and analysis. Original mode uploads directly. Device GPU loads the model and analyzes locally without a video-transfer stage.
3. The uploaded video can play while the model is preparing and analyzing. The same video element and playback position are preserved when detections arrive. Progress shows analyzed frames, processing FPS, GPU use, and an estimated remaining time once enough frames are available.
4. Boxes follow the analyzed portion of the video. If playback goes ahead of analysis, the video continues and a message explains that boxes are pending; stale boxes are hidden. Seek back to an analyzed time or replay after completion to see all available detections. Playback never jumps to newly processed frames. Frame Explorer supports combined object and time filters.
5. Use **Export JSON** to export JSON, **Cancel** to stop a job, or **New video** after a job finishes or is cancelled. Each upload has its own video, images, and results.
6. In cloud/local Python analysis, **Repeated appearances** lists objects seen on two or more separate occasions, with a link to the start of each appearance. Continuous visibility counts as one appearance. A new appearance requires at least one second without an observation; short detection flicker does not count as a return. The quick question **Which objects appeared repeatedly?** provides the same evidence. Device GPU mode directs users to cloud analysis for this feature.

Inference processes every frame of the file sent to the server at image size 960. Cloud Fast mode prepares a smaller copy at up to 10 fps before uploading; see the cloud modes below for the coverage tradeoff. Local analysis sends the original file. BoT-SORT maintains object track IDs, compensates for drone movement, and uses native detector features for appearance matching (ReID). New tracks require 25% confidence; observations down to 10% can maintain an existing track through weaker detections. The tracker configuration is in `scripts/drone-tracker.yaml`. Each upload starts an independent tracker; IDs apply only to that recording.

Playback updates boxes on decoded video frames rather than the browser's slower `timeupdate` event. Box elements are reused across frames to reduce browser work. Labels include track IDs, for example `car #7`. Analysis still processes every frame. It resizes to the model's existing 960-pixel input scale before motion tracking, uses FP16 GPU inference when CUDA is available, and attempts NVIDIA hardware decoding/resizing through FFmpeg. Unsupported codecs/builds fall back to OpenCV decoding. Evidence previews use the working resolution; the original video remains unchanged. Results are downloaded incrementally during analysis, with a full corrected result fetched at completion.

The Python process and GPU model remain warm between uploads; trackers, IDs, class history, and appearance history reset for each video. Initial server startup pays the cold initialization cost once. A cancelled worker is restarted when needed. Actual throughput depends on video codec, size, and hardware; uninterrupted video playback does not imply every future detection is already calculated. A `?job=...#overview` URL reopens an existing session. Completed sessions are restored from their saved results even after a backend restart.

Class labels are stabilized per tracker ID using confidence-weighted evidence from the available frames. Completed playback uses one consensus class for each track; a single car/truck prediction change does not flip the displayed label. This can correct an initial mistake when later evidence is stronger, but does not guarantee a correct class. `rawLabel`, `rawClassId`, and `rawConfidence` preserve original frame predictions. Confidence marked **avg** is the mean score of observations supporting the consensus label, not the current frame's model score. Hovering a box shows class agreement and the original prediction. Side-panel counts update separately from the video overlay, and closed frame details no longer load a new image on every playback update.

The model detects its trained classes: pedestrian, people, bicycle, car, van, truck, tricycle, awning-tricycle, bus, and motor. MP4 containers must contain a codec OpenCV can decode; browser playback also depends on browser codec support. Analyzed stills and detection data remain available if the browser cannot play the original codec.

Counts describe detections within a frame. Track IDs associate repeated observations and may survive short occlusions. They are estimates: similar objects, long absences, and leaving/re-entering the view can cause ID changes or swaps. Counting distinct track IDs is not a guaranteed count of unique people or vehicles. Verified unique identities, vehicle entries, loitering events, battery, altitude, and flight wall-clock time are not supplied. Those values and alerts are not fabricated for uploaded recordings. The model weights have not been fine-tuned; these changes address temporal continuity in the tracking and playback pipeline.

An appearance gallery retains detector features after the short-term tracker loses an object. A new track can be associated with an earlier object of the same class using a conservative cosine-similarity threshold (0.97) and an ambiguity margin (0.03). Such associations are explicitly shown as **Possible match**. Objects visible together and competing or ambiguous matches stay separate. These thresholds are starting values, not a validated identity accuracy guarantee. Repeat candidates apply to the model's trained classes; the system does not identify arbitrary moving objects or recognize a person's real-world identity. Exported detection records contain `objectId`, `trackId`, `appearanceNumber`, and `possibleRepeat`; the completed JSON summary includes repeated-appearance timestamps. Analyze existing recordings again to populate this information.

Uploads, sampled images, and generated results stay in the ignored `artifacts/uploads/` directory. They are served only through the local session API and are not included in static builds or Git commits. Completed sessions can be restored; interrupted incomplete analysis must be run again. One video is processed at a time. The upload API streams files to disk rather than loading the entire MP4 into memory. MP4 byte-range responses support playback and seeking.

## Detection chat

After detection results appear, an animated bot button in the bottom-right corner opens **Detection chat**. The chat is collapsed by default and remains accessible across Overview, Frames and Alerts. Use the close button or **Escape** to collapse it; the conversation and draft stay available until you change or reload the recording. Bot animation respects reduced-motion preferences. It runs entirely in the browser using the recording's detection data, requires no API key or paid language model, and works with cloud and Device GPU results. It supports basic English detection queries and short follow-ups, rather than arbitrary video reasoning.

| Example question | Answer uses |
| --- | --- |
| How many cars were visible? | Maximum per-frame count and supporting timestamps; repeated observations are not counted as unique objects |
| What about trucks? | The previous question's intent with the newly requested class |
| When did the bus first appear? | First recorded matching detection |
| What was detected at 00:10? | The analyzed frame covering that video timestamp |
| How many cars between 2 and 3 seconds? | Detections within the requested time range |
| When was track 7 last seen? | The requested tracker ID's recorded sightings |
| Which cars appeared repeatedly? | Appearance histories and possible-match caveats; cloud tracking is required |

Press **Enter** to send, **Shift+Enter** for a new line, or use **Send**. Replies link to evidence frames and record the analyzed coverage available when the question was asked. Old answers remain snapshots while inference continues; ask again for updated results. New results do not replace the input or interrupt typing. Questions are limited to 500 characters, and the current recording retains the latest 20 exchanges in memory. **Clear chat**, changing recordings or reloading resets the conversation; chat is not stored or transmitted to an external service. The simulated example patrols retain their separate preset explanations.

The assistant reports estimated IDs separately from verified unique objects and describes positions only within the image. It cannot determine colors, speed, identity, license plates, intent or event causes from the saved detection records. Unsupported questions receive a limitation/help response; invalid timestamps and unprocessed video portions are not treated as analyzed evidence. User input and answer text are escaped before rendering.

## Build and verify

```sh
npm test
python -m unittest discover -s tests -p "*_test.py"
npm run build
node scripts/serve.mjs --dist
```

The build copies the frontend and public assets to `dist/`. This includes any locally generated files in `public/inference/`; Git ignore rules do not remove them from a local build. Uploaded recordings in `artifacts/uploads/` are outside that copied directory. Serving the build with the command above retains the local upload API and uses the weights from `models/`. Hash routes work without a server-side route fallback. The tests cover original patrol behavior, detection-data validation, time/class filters, video byte ranges, upload validation, incremental results, cancellation, and session isolation.

The verified development run passed 72 JavaScript tests and 16 Python tests. The regression using the locally reported frames is skipped when its ignored example recording is absent in a fresh clone. Most backend tests use injected inference fixtures and do not require GPU hardware or model weights. Python tests require the installed Python dependencies.

In restricted automation environments where Node cannot spawn its test subprocesses, Node 24 supports running the JavaScript tests in one process:

```sh
node --test --test-isolation=none tests/*.test.mjs
```

## Fine-tune vehicle classification

The current model weights are unchanged. Actual weight fine-tuning requires reviewed bounding boxes and correct classes. The local development review set in `artifacts/training/vehicle-consistency/` contains 69 full-resolution images from three completed recordings, including the reported frames 8 and 9. It is an ignored local artifact and is not included in a clone. To create a review set after analyzing your own footage, run `python scripts/prepare-training.py`. Separate source videos are used for training and validation to avoid putting neighboring frames of the same vehicle in both splits. This is a starting set; add diverse car/truck examples and examples of other classes you want the model to retain. A small set of similar frames cannot establish general accuracy.

```sh
python scripts/review-training.py --port 5174
```

Open `http://localhost:5174`. Click each box and correct its class, add boxes for missed objects, delete false detections, then click **Save reviewed image**. All supported objects in each image need labels. Model predictions in `draft-labels/` are proposals, and are not copied into approved `labels/` until the image is explicitly reviewed. The review tool only changes training annotations; it does not alter inference results or deployed weights.

After all images are reviewed:

```sh
.\.venv\Scripts\python.exe scripts/finetune-model.py --dry-run
.\.venv\Scripts\python.exe scripts/finetune-model.py --device 0 --epochs 40 --batch 4
```

The trainer rejects unreviewed images, invalid boxes, and splits missing car/truck examples. It evaluates the existing model first, trains a candidate with a low learning rate and the first ten layers frozen, then evaluates the candidate on the same held-out split. Metrics, per-class results, confusion matrices, and candidate weights go into `artifacts/training-runs/`. Compare car/truck errors and other retained classes before selecting candidate weights via `NIRIKSHAK_MODEL`. Use the project's CUDA-enabled `.venv` for GPU training. CPU training is available with an explicit `--device cpu`.

To prepare a separate review set from completed recordings later, use `python scripts/prepare-training.py --output artifacts/training/another-review-set`. Existing review sets are preserved.

## Hosting

Existing GitHub Pages site: https://ayushk1904.github.io/Nirikshak-AI/

GitHub Pages serves the Device GPU app directly, without a Python backend or a sleeping GPU container. Compatible browsers analyze footage locally with WebGPU. The workspace links to https://huggingface.co/spaces/ayushk1904/nirikshak-ai for cloud analysis and BoT-SORT/ReID. Local and Hugging Face URLs retain the server upload API.

### Free GitHub Pages deployment

Run `npm ci`, install `requirements-browser-export.txt`, then run `npm run prepare:pages`. The allowlisted static package in `artifacts/github-pages/` includes the browser model/runtime and a `.nojekyll` file. It excludes uploads, example inference exports, source videos, training data, raw `.pt` weights and credentials. Deploy this generated package on the `gh-pages` branch and configure Pages to publish that branch's root. Model exports remain outside the source branch. `build.json` records the source commit.

On GitHub Pages, Device GPU mode performs no backend health check and does not redirect visitors to Hugging Face. Unsupported devices receive a cloud-analysis link. Worker/model/runtime asset paths preserve the repository URL prefix. This removes cloud GPU queues and container wake-up from the browser-analysis route, while the visitor still needs compatible hardware, a loaded model and an open tab.

### Free Hugging Face ZeroGPU deployment

This deployment keeps the existing dashboard, uploads, incremental results, playback, tracking, and JSON exports. A Gradio server handles GPU allocation and proxies the existing Node service. The browser uses the Gradio JavaScript client so Hugging Face applies the visitor's authentication and GPU quota. Local `npm start` continues to use the persistent local worker.

```sh
npm ci
python -m pip install -r requirements-browser-export.txt
npm run prepare:space
```

Upload the **contents** of `artifacts/huggingface-space/` to a public **Gradio / ZeroGPU** Space such as `ayushk1904/nirikshak-ai`. This folder includes the selected model as `models/model.pt`, the app source, and the deployment dependencies. It excludes uploaded videos, generated samples, training artifacts, credentials, and the Python environment. Set `NIRIKSHAK_MODEL` before packaging if multiple `.pt` files exist. Preparing again replaces this staging directory.

For the browser uploader, upload all six files in `artifacts/huggingface-upload/` instead. This equivalent flat package expands `application.zip` at startup, preserving all source and model paths without manual folder uploads.

For CLI deployment after signing in with `huggingface_hub.login()`, run `python scripts/deploy-space.py --check`, then `python scripts/deploy-space.py`. The helper uploads only the six prepared files and refuses to deploy to a Space that is not already configured for free ZeroGPU. Access tokens stay in your local Hugging Face credential store.

Open the app through its Hugging Face Space page. Do not select paid GPU hardware. Eligible free personal accounts can host up to two ZeroGPU Spaces; see [current eligibility and quota rules](https://huggingface.co/docs/hub/spaces-zerogpu). Free GPU access is shared and on demand: waiting, sleeping, and exhausted daily quotas are expected. It is independent of your PC, but is not an always-running dedicated GPU.

Each callback requests **20–120 seconds of GPU time**, estimated from the actual uploaded frame count. Short copies request less time rather than reserving two minutes for every clip. Hugging Face documents that shorter declared durations improve queue priority; shared GPU capacity and visitor quotas still apply. Start with short recordings. If a long video exceeds the allocation, analysis fails rather than being reported complete. Videos and results use temporary Space storage and can disappear after sleep, restart, or redeployment. Anyone with a session's unguessable link can read its video and results. Only one recording is analyzed at a time.

### Device GPU analysis: no video upload

On a compatible HTTPS browser, **Device GPU** analyzes the original MP4 locally with WebCodecs and ONNX Runtime WebGPU. The public app downloads the model; the video and detection data stay on the visitor's device. This continues to work when the developer's PC is off. It uses the visitor's GPU, so performance depends on their hardware and browser. The tab must remain open; it is not unattended cloud processing.

The model is exported from the configured weights without retraining or reduced-precision quantization. GPU preprocessing preserves aspect ratio, uses the existing 960-pixel detection scale with stride-aligned letterboxing, packs RGB tensors on the GPU, and applies class-aware NMS at confidence 0.25 and IoU 0.7. It decodes every visible frame with presentation timestamps. There is no frame-rate sampling or video re-encoding in Device GPU mode.

One dynamic ONNX model serves all aspect ratios. Each GPU session fixes batch and input dimensions using dimension overrides. Frames are processed in batches of four (one on devices reporting under 8 GB memory), including the final incomplete batch. Thumbnails encode concurrently with inference. The completed worker/model stays warm for another recording with matching dimensions. Graph capture is disabled: changing-frame tests caught stale-input replay with this dynamic model, which repeated runs of one unchanged frame did not reveal.

**Tracking differs:** Device GPU uses short-term box-overlap association and confidence-weighted class consensus. It does not provide BoT-SORT's camera-motion compensation or appearance ReID. Repeated-appearance analysis explicitly directs users to a cloud mode. Cloud Detailed and Original preserve the existing BoT-SORT/ReID implementation.

Playback uses the original file. Small 320-pixel evidence thumbnails, frame detections, progress, filters and JSON export are available during analysis. Results and blob URLs are local to the tab and disappear on reload; export JSON before closing. Browser JSON contains detection data without nonportable image/video blob URLs. A failed device GPU does not silently upload the original: select a cloud mode to transfer footage.

Build the browser assets with `npm ci`, install `requirements-browser-export.txt`, then run `npm run prepare:browser`. `prepare:space` runs this preparation automatically. Generated `public/browser-model/` and `public/onnxruntime-1.31.1/` are excluded from Git but included in the deployment package. Runtime WASM/ES modules are served compressed and immutable, and the model URL contains its content hash. The worker verifies model SHA-256 before loading. First use downloads the model/runtime; subsequent runs use the browser cache and, when possible, the warm worker. The Python upload service still runs locally without these build dependencies.

Measured locally on the reported 210 MiB, 40.5-second 4K recording: the native benchmark decoded and processed **all 1,280 frames** with GPU preprocessing, batched WebGPU inference, NMS and overlap tracking in **11.79 seconds**, plus **3.08 seconds** of model/GPU setup, with **13,090 frame detections** and zero uploaded bytes. This used native FFmpeg hardware decoding and Dawn WebGPU, not Chrome. Browser WebCodecs decoding, thumbnail encoding, model/runtime downloads and UI rendering were excluded; browser and hosted end-to-end timing remain unverified. Five distinct frames, including a partial final batch after a blank warmup, matched ONNX CPU detection counts; class/box parity was checked on the tail frame. These are implementation checks, not accuracy against labeled ground truth. Actual browser performance must be measured before promising a fixed 15-20-second total.

### Cloud upload and analysis speed

The Hugging Face workspace defaults to **Cloud Detailed**, which prepares a smaller upload at the source frame rate and retains BoT-SORT/ReID analysis. Device GPU remains an explicit no-upload option because its tracking capabilities differ. GitHub Pages continues to use Device GPU without a backend. Fast remains an explicit sampling option. Cloud Fast and Detailed prepare a smaller file before upload. For those cloud modes, a dedicated browser worker uses WebCodecs and the self-hosted Mediabunny 1.66.7 bundle to encode an H.264 MP4 analysis copy. Encoding runs independently of the interface. The original File remains available through its local playback URL; it is not uploaded in Fast or Detailed mode. Reopening or sharing a session plays the uploaded analysis copy. The copy has no audio; the original playback retains audio.

| Mode | Uploaded video | Detection coverage |
| --- | --- | --- |
| Cloud Fast | Longest edge up to 960 px, target 1.5 Mbps, up to 10 fps | Every frame of the copy; brief events between samples can be missed |
| Detailed | Longest edge up to 960 px, target 3 Mbps, source frame rate | Every frame of the copy; compression can affect detections |
| Original | Original MP4, unchanged | Every source frame; larger upload and decode cost |

The model weights, confidence thresholds, tracking and class-consensus logic remain the same. Fast mode changes temporal sampling and compresses images, so identical detections or track continuity cannot be promised. Output dimensions preserve the source aspect ratio to within even-pixel rounding. Exported `preparation` metadata records the selected mode, source dimensions/frame rate/duration/bytes, and copy settings/bytes. Frame indexes refer to the uploaded copy; evidence timestamps align with playback.

Preparation has progress and immediate cancellation. Unsupported WebCodecs/H.264 decoding or encoding reports a useful error and lets the user choose Original; it does not silently upload a large original while claiming Fast mode. Original and local uploads do not load the codec library. The transfer stage retains bounded parallel chunks, per-part retry, byte counts, Mbps and ETA. Preparation time is excluded from the upload-rate calculation.

At 3.9 Mbps, a 210 MiB original requires about 7.5 minutes just to transfer. A local reference encode of the reported 40.5-second 4K recording produced a 7.2 MiB copy; analysis of its 405 frames took 15.4 seconds on a warmed RTX 5060, excluding 16.3 seconds of local FFmpeg/NVENC preparation. That reference is not a browser or hosted end-to-end benchmark. Conversion speed depends on the visitor's hardware; transfer depends on their uplink; cloud inference and queue time vary. There is no 15–20 second total-time guarantee.

After `npm run prepare:space`, replace `application.zip` at the root of the existing Space using its browser uploader and commit. This update needs no new Python dependencies or hardware changes. Wait for Running and reload the workspace; the Analysis mode selector confirms the new frontend is loaded. Verify browser conversion and a completed hosted analysis before treating the speed change as deployed and measured.

A live upload check used a Cloud Detailed copy of the reported 40.5-second clip:

| Measurement | Verified result | Scope |
| --- | --- | --- |
| Original file | 220,149,861 bytes, about 210 MiB | The specific test clip |
| Analysis copy | 16,376,120 bytes, about 15.6 MiB | All 1,280 frames retained at 31.579 fps |
| Native local preparation | 48.94 seconds | Separate conversion benchmark; browser conversion time is unverified |
| Live transfer | 14.44 seconds, about 9.07 Mbps | Synthetic bytes matching the copy's size; includes session creation and three concurrent part uploads |

**The 14.44-second result is a transfer measurement, not a browser end-to-end completion time or a test of uploading an unchanged 1 GB file.** Preparation, GPU waiting and analysis add time. The same optimized path applies to other supported MP4s, but their compression ratio and timings will differ.

At the measured transfer rate, an unchanged 1 GiB file would take about 947 seconds. Sending that file in 30 seconds requires approximately 286 Mbps before overhead (267 Mbps for decimal 1 GB). Video duration and bitrate determine analysis-copy size, so **a universal 30-second cloud-upload limit is not guaranteed**. Device GPU mode avoids video transfer, with its documented tracking differences.

To verify the adapter locally (this uses your local CPU/GPU, not ZeroGPU quota):

```powershell
.\.venv\Scripts\python.exe -m pip install gradio==6.33.0 spaces
$env:NIRIKSHAK_MODEL = (Resolve-Path 'models/skyPeak-11n_best (1).pt').Path
.\.venv\Scripts\python.exe deploy/huggingface/app.py
```

Open `http://localhost:7860`. Node's internal port 5173 must be available. The hosted adapter disables subprocess GPU decoding because FFmpeg cannot inherit a ZeroGPU allocation; GPU inference and tracking remain enabled.

### Cloud upload performance

The selected original video is immediately playable from a browser object URL while uploading. That same video buffer remains in use when detection results arrive, so the browser does not download the uploaded MP4 again. Reopened sessions without the original local file use cloud video streaming. Choosing a new recording releases the previous object URL.

Cloud uploads use three parallel 4 MB parts. Each part can retry twice after transient connection failures; received parts are not uploaded again. The server writes each part at its original byte offset and starts inference only after every part arrives. Local uploads and older servers retain the original single-stream API. The transport preserves the selected upload file byte for byte; Cloud Detailed/Fast perform their compression before this transfer stage. Progress shows transferred MB, measured Mbps, and an estimated remaining time. It updates the status panel at most five times per second without rebuilding the video player.

The hosted Gradio gateway disables Gradio's SSR proxy because the dashboard already serves its own HTML. This removes one HTTP hop from uploads and media requests. Internet transfer speed still differs from reading a local file. A 220 MB original takes roughly 4 minutes at 7.6 Mbps or 40 minutes at 0.7 Mbps, before analysis; these are illustrative estimates and network rates vary. Parallel uploads improve resilience but cannot exceed the available uplink.

After `npm run prepare:space`, an existing Space with the same dependencies can be updated by replacing only `artifacts/huggingface-upload/application.zip` through its Files upload page and committing to main. Wait for Running, refresh the app, and check `/api/health` includes `chunkUploadBytes: 4194304` before testing the updated upload flow.

Pages publishes the generated static package from `gh-pages`; there is no deployment workflow bundled with the source. Raw weights, source videos, and user uploads are ignored by Git. Use `prepare:pages` to refresh the generated package after a source change.

## Optional offline export

The command-line analyzer uses the same inference engine to export a recording into `public/inference/`. This is a separate export tool; the upload screen does not automatically load this saved sample.

```sh
npm run analyze -- --model "models/skyPeak-11n_best (1).pt" --video "videos/15025977_3840_2160_30fps.mp4" --imgsz 960 --confidence 0.25
```

If there is exactly one `.pt` in `models/` and one `.mp4` in `videos/`, `npm run analyze` selects them automatically. Add `--sample-fps 2` for a smaller, sparse evidence export; the tracker still processes every source frame, but that export will have less fluid playback boxes. Existing exports must be regenerated, and existing uploads must be analyzed again, to gain track IDs and per-frame boxes.

## Structure

- `src/app.js`: upload-first screen, shared UI, playback, navigation, filters, and evidence views.
- `src/landing.js`, `src/landing.css`: introductory home page, interactive aerial illustration, and responsive landing styles.
- `src/upload.js`: file validation, upload progress, job polling, cancellation, and reconnection.
- `src/detections.js`: validated inference adapter, timestamp lookup, boxes, and factual answers.
- `src/data.js`, `src/scene.js`: original simulated patrols and their illustrated frames.
- `src/styles.css`, `src/themes.css`, `src/video.css`: responsive layout, light/dark themes, and upload/video styling.
- `scripts/serve.mjs`: local frontend and MP4 streaming server.
- `scripts/video-api.mjs`: upload/session API and Python worker lifecycle.
- `scripts/inference-worker.py`, `scripts/inference_engine.py`: incremental model execution and evidence generation.
- `scripts/analyze-video.py`: optional offline export CLI.
- `requirements-inference.txt`: Python inference dependencies.

The simulated patrols retain the original local SVG recreation and 1.4-second illustrated playback. The theme switch is saved in the browser. Uploaded-video review uses the supplied footage and freshly computed detections.

## Technical architecture

The frontend uses browser-native JavaScript modules, HTML, CSS, an HTML video player and SVG overlays, without a frontend framework. Local Python analysis needs no npm dependency installation. Preparing browser/deployment assets uses the pinned ONNX Runtime Web build dependency. Node provides server uploads and job orchestration; Python runs cloud/local inference and BoT-SORT/ReID, while Device GPU runs the exported model in a browser worker.

```mermaid
flowchart TD
    Browser[Browser: upload, video player, SVG boxes] -->|Raw MP4 upload| API[Node HTTP server and job API]
    API --> Storage[Local video and job files]
    API -->|JSON lines over stdin| Worker[Persistent Python worker]
    Worker --> Decode{Hardware decode available?}
    Decode -->|Yes| NVDEC[FFmpeg NVDEC and CUDA resizing]
    Decode -->|No| OpenCV[OpenCV decoding and resizing]
    NVDEC --> Model[skyPeak YOLO11n detector]
    OpenCV --> Model
    Model --> Tracker[BoT-SORT and native appearance features]
    Tracker --> Labels[Class consistency and appearance gallery]
    Labels -->|JSON-line progress events| API
    API -->|Incremental results| Browser
    Storage -->|MP4 byte ranges| Browser
```

| Layer | Responsibility | Main files |
| --- | --- | --- |
| Browser UI | Routing, upload controls, filters, repeated appearances, theme | [`src/app.js`](src/app.js), [`src/landing.js`](src/landing.js) |
| Browser data adapter | Validate detections, construct frame records, prepare evidence answers | [`src/detections.js`](src/detections.js) |
| Class consistency | Confidence-weighted class selection across each tracker ID | [`src/track-classes.js`](src/track-classes.js), [`scripts/track_classes.py`](scripts/track_classes.py) |
| Playback | Frame callbacks, analyzed coverage, video-element preservation | [`src/video-playback.js`](src/video-playback.js) |
| HTTP layer | Static assets, uploads, status, results, media ranges | [`scripts/serve.mjs`](scripts/serve.mjs), [`scripts/video-api.mjs`](scripts/video-api.mjs) |
| Worker orchestration | Select Python, prewarm model, reuse worker, handle cancellation | [`scripts/python-runtime.mjs`](scripts/python-runtime.mjs), [`scripts/inference-runtime.mjs`](scripts/inference-runtime.mjs) |
| Inference | Decode every frame, run detector/tracker, save evidence and manifest | [`scripts/inference-worker.py`](scripts/inference-worker.py), [`scripts/inference_engine.py`](scripts/inference_engine.py) |
| Video acceleration | NVIDIA decoding and resizing; raw BGR output to Python | [`scripts/gpu_decoder.py`](scripts/gpu_decoder.py) |
| Repeat matching | Retain appearance features and propose associations across track changes | [`scripts/repeated_objects.py`](scripts/repeated_objects.py) |
| Training tools | Prepare images, review annotations, validate dataset, train/evaluate candidate | [`scripts/prepare-training.py`](scripts/prepare-training.py), [`scripts/review-training.py`](scripts/review-training.py), [`scripts/finetune-model.py`](scripts/finetune-model.py) |

## End-to-end technical workflow

### 1. Server startup and model preparation

1. `npm start` launches `scripts/serve.mjs`, bound to `127.0.0.1`.
2. The API resolves the configured weights, or selects the only `.pt` file in `models/`.
3. The runtime selects `NIRIKSHAK_PYTHON`, a project `.venv`, or `python`, in that order.
4. Node launches `inference-worker.py --serve <model-path>` with piped stdin/stdout/stderr and no shell interpolation.
5. Python loads YOLO, limits PyTorch CPU threads to at most four and OpenCV threads to two, selects CUDA when available, and disables expensive cuDNN autotuning.
6. Blank portrait and landscape inputs warm the predictor. The worker emits `ready` and waits for job commands.

Weights and GPU initialization are reused between uploads. The runtime checks the model path and file modification time; changing the selected weights starts a new worker. Inference-code changes require restarting the backend to reload its persistent Python modules. Each real job resets the tracker and creates new class and appearance histories.

### 2. Upload validation and disk streaming

The browser validates the MP4 extension, nonempty size, and 1 GiB limit before submitting. The server checks the filename, request media type, declared length, streamed byte count, and an MP4 `ftyp` marker in the file prefix. Decoder validation happens afterward; an MP4 container alone does not establish codec compatibility.

The request body streams directly into `artifacts/uploads/<job-id>/video.mp4`. Node does not buffer the entire upload in application memory. A UUID identifies each job, and `job.json` records its model, source video, output path, media URL, and display name. One active upload/analysis is accepted per API instance; another receives HTTP 409.

After acceptance, the browser can load and play the stored video while Python prepares detections. Native video playback does not wait for completion of the model queue.

### 3. Worker protocol and job states

Node sends a JSON-line command containing `configFile` to the worker. Python emits JSON-line events on stdout; library messages go to stderr so they cannot corrupt the protocol.

| Event | Meaning |
| --- | --- |
| `ready` | Model/device warmup finished; worker can accept a job |
| `loading` | Analyzer is preparing the configured detector |
| `metadata` | Video, model, tracking, runtime, and sampling metadata are available |
| `sample` | One saved frame and its detections are ready, with progress and optional throughput/ETA |
| `complete` | Analyzer produced final video metadata and summary |
| `error` | A job or startup error occurred |
| `job-end` | Persistent worker finished job cleanup and can accept another job |

Server states are `uploading`, `loading`, `processing`, `complete`, `failed`, and `cancelled`. The browser additionally uses `idle` and `disconnected`. A lost browser connection is distinct from a worker failure; reconnecting can retrieve an ongoing or completed job.

Cancellation aborts the job and terminates its worker. The next request creates and warms a new worker. Normal completion keeps the worker resident.

### 4. Decode, resize, and infer

OpenCV initially reads the source FPS, dimensions, and declared frame count. The working image preserves aspect ratio and has a maximum side of 960 pixels by default; a smaller source is not enlarged by this resize step.

With CUDA available, FFmpeg attempts NVIDIA hardware decoding and GPU resizing. Its filter chain is:

```text
scale_cuda=<width>:<height>:format=nv12,hwdownload,format=nv12
    -> raw BGR24 frames -> Python/YOLO
```

`-fps_mode passthrough` avoids output-frame duplication for frame-rate conversion. Even working dimensions are required by this decoder path. Missing packages, unsupported formats, or decoder startup failure use OpenCV instead. A decoder that stops partway through a frame or video causes an analysis error rather than a successful shortened result. Decoder diagnostics are written to the job's `decoder.log` when that path is attempted.

YOLO runs on device `0` with FP16 inference when CUDA is available; otherwise it uses CPU/FP32. In the installed Ultralytics API, precision is requested with `quantize=16` or `quantize=32`. This inference setting does not retrain or quantize the stored model weights into a new checkpoint.

The upload pipeline feeds every source frame to `model.track(..., persist=True)`. It saves a JPEG evidence image and a detection record for every frame by default. Resizing before motion tracking avoids running optical flow over the full 4K image. The original uploaded MP4 is retained at its original resolution.

### 5. Frame records and coverage checks

The source frame index and source FPS determine the saved timestamp:

```text
seconds = sourceFrame / sourceFPS
sampleInterval = savedFrameStride / sourceFPS
```

These timestamps use the reported FPS; they are not a separately extracted presentation-timestamp timeline for variable-frame-rate footage.

Each sample includes normalized boxes, labels, confidence, and available tracking/appearance fields. Image writes must succeed. At the end, Python checks for early decoding termination and atomically replaces `patrol.json` with the completed manifest. The server requires a completion event and checks that the final saved timestamp plus its interval covers the video duration. A partial six-second result cannot be marked complete for a longer recording.

### 6. Incremental delivery and final correction

The browser polls status roughly every 700 ms after the preceding poll finishes. It fetches results only when the saved frame count changes, and again at completion. After its first result, it requests `?after=<received-frame-count>` to transfer newly appended frames. A `frameOffset` guards the merge. Older servers returning a full manifest are also supported.

During processing, the Python worker supplies class-consistent observations. At completion, Node recomputes class consensus across all available observations, updates class counts, and returns a full corrected manifest. The browser replaces its final snapshot so earlier labels and evidence agree with the completed result.

### 7. Playback and overlay rendering

`requestVideoFrameCallback` follows decoded video-frame presentation. Browsers without that API use `requestAnimationFrame`. Pausing, ending, removing, or replacing the player stops the scheduled callback loop.

For each media time, binary search selects the latest analyzed frame at or before that time. Normalized boxes are mapped into the SVG view box using the source aspect ratio. Existing SVG groups are keyed by tracker ID and updated in place. Side-panel counts and timeline indicators update separately, approximately twice per second during playback; open frame details refresh with those updates.

The preview video element is reused when the analysis UI appears, preserving its buffer and current time. If playback exceeds the analyzed range, the original video continues, stale boxes are hidden, and the coverage message indicates that results are pending. Seeking back into analyzed footage restores its boxes. A failed or cancelled analysis does not intentionally lock video playback.

## Tracking and repeated-appearance rules

### Class taxonomy

The current checkpoint uses the following class order. Training labels must retain this order when continuing the existing model:

| ID | Class | ID | Class |
| --- | --- | --- | --- |
| 0 | pedestrian | 5 | truck |
| 1 | people | 6 | tricycle |
| 2 | bicycle | 7 | awning-tricycle |
| 3 | car | 8 | bus |
| 4 | van | 9 | motor |

The checkpoint's original `pedestrian` and `people` labels are retained as distinct classes. The detector's trained taxonomy determines which objects can be recognized.

### Short-term tracking

[`scripts/drone-tracker.yaml`](scripts/drone-tracker.yaml) configures BoT-SORT:

| Setting | Default | Purpose |
| --- | --- | --- |
| `track_high_thresh` / `new_track_thresh` | 0.25 | Start/match stronger detections; analyzer updates these from its confidence argument |
| `track_low_thresh` | 0.10 | Recover an existing track using weaker evidence |
| `track_buffer` | 60 frames | Retain lost short-term tracks; about 1.9 seconds at 31.58 FPS |
| `match_thresh` | 0.80 | Association threshold |
| `fuse_score` | true | Include detection score in association |
| `gmc_method` | sparseOptFlow | Compensate for camera motion |
| `with_reid` / `model` | true / auto | Use native detector appearance features |
| `proximity_thresh` | 0.50 | Spatial gate for tracker appearance matching |
| `appearance_thresh` | 0.80 | Tracker appearance similarity threshold |

`trackId` identifies the short-term tracker association. IDs reset for each video and are not a persistent identity across different recordings.

### Class consistency

For each tracker ID, confidence-weighted votes are accumulated by class:

```text
classWeight(c) = sum(raw confidence of observations predicting c)
selectedClass = class with the greatest classWeight
displayConfidence = selectedClass weight / its observation count
classSupport = selectedClass weight / total weight across classes
```

The Python path uses evidence available so far. The completed JavaScript result applies one selected class across that track's observations. This prevents an isolated lower-confidence `truck` prediction from immediately changing a vehicle otherwise supported as `car`. Later stronger evidence can correct an initially wrong class.

Original predictions remain in `rawClassId`, `rawLabel`, and `rawConfidence`. The display's **avg** score is the mean score supporting the selected class; `classification.support` measures agreement across competing class votes. Neither value is a calibrated identity probability. Class consistency can make a wrong label stable, so correctly labeled training examples and held-out evaluation remain necessary.

### Longer gaps and repeat candidates

The appearance gallery retains normalized native feature vectors after a short-term track is lost. A new track can be proposed as an earlier `objectId` when:

1. The earlier object has been absent for at least 1 second.
2. Its class matches the new observation's class.
3. Feature cosine similarity is at least 0.97.
4. The best candidate exceeds the next candidate by at least 0.03, when there is a competing candidate.
5. The earlier object is not currently visible, and multiple new tracks are not competing for the same identity.

Accepted gallery features are updated with an 80% previous / 20% new feature mixture and normalized again. Associations made through appearance matching carry `possibleRepeat: true`. If associated tracks later appear together, their current identities are separated.

An appearance starts after at least 1 second without an observation. Continuous visibility and shorter flicker remain one appearance. The frontend also uses a gap of at least 1.5 sample intervals for sparse evidence exports, because an unsaved interval cannot prove a disappearance. Two or more appearances produce the repeated-appearance row and timestamp evidence links.

`objectId` groups observations associated by the gallery; `appearanceNumber` is the appearance ordinal. These are anonymous estimates within a video. Long absences, similar vehicles, occlusion, viewpoint changes, and ID switches can cause missed or incorrect associations. Per-frame detections and repeat candidates do not establish a verified count of unique real-world objects.

## Result format and HTTP API

### Job files

```text
artifacts/uploads/<job-id>/
    video.mp4                 original upload
    job.json                  worker input configuration
    tracker.yaml              confidence-adjusted tracker configuration
    decoder.log               hardware-decoder diagnostics, when attempted
    frames/frame-000001.jpg    first saved evidence image
    frames/frame-000002.jpg    next saved evidence image
    patrol.json               completed analyzer manifest
```

Active manifests are also held in Node memory for incremental delivery. On restart, the API can load a completed manifest and video from disk when the job URL is requested. It does not reconstruct an interrupted job from partial JPEGs.

### Manifest fields

| Field | Content |
| --- | --- |
| `schemaVersion` | Currently 1 |
| `id` | Analyzer's patrol identifier, currently `drone`; distinct from the API job UUID |
| `generatedAt` | UTC generation timestamp |
| `model` | Weights filename, SHA-256, class list, input size, confidence threshold |
| `video` | Original filename, media URL, FPS, dimensions, frame count, duration |
| `sampleInterval` | Saved-frame interval in source-video seconds |
| `tracking` | Tracker method, recovery threshold, repeat gap, appearance threshold, class-consistency method |
| `runtime` | Device, acceleration flag, working image dimensions, decoder (`nvdec` or `opencv`) |
| `frames` | Timestamped image URLs and detection arrays |
| `summary` | Detection/class counts, repeat records, and measured processing performance |
| `analysis` | API-added job status and progress |
| `frameOffset`, `totalFrames` | API-added metadata for incremental responses |

A detection record can contain the following fields; values below are illustrative:

```json
{
  "classId": 3,
  "label": "car",
  "confidence": 0.72,
  "box": [0.10, 0.20, 0.30, 0.40],
  "trackId": 26,
  "objectId": 26,
  "appearanceNumber": 1,
  "possibleRepeat": false,
  "rawClassId": 5,
  "rawLabel": "truck",
  "rawConfidence": 0.32,
  "classification": {
    "method": "track-consensus",
    "support": 0.82,
    "observations": 7
  }
}
```

`box` is `[left, top, right, bottom]` in the normalized range 0 to 1. Multiply horizontal coordinates by source width and vertical coordinates by source height to obtain source-image pixel coordinates. Tracking fields are optional for observations without a confirmed track. `appearanceSimilarity`, when emitted for a new gallery association, is feature cosine similarity rather than detector confidence.

Frontend validation rejects invalid media paths, labels, scores, IDs, boxes, video dimensions, and unordered or out-of-duration timestamps. API media URLs allow a job's MP4 and numbered JPEG evidence files. Original detector output and the class-consistent API result can differ; API summaries retain pre-correction class counts as `rawClassCounts` when final correction is performed.

### Main endpoints

| Method | Endpoint | Behavior |
| --- | --- | --- |
| GET | `/api/health` | Model availability, upload limit, busy flag, and `runtimeReady` |
| POST | `/api/videos` | Raw MP4 upload; returns HTTP 202 and job status |
| GET | `/api/jobs/<id>` | Current state, progress, frame count, error, throughput, ETA, acceleration |
| GET | `/api/jobs/<id>/results` | Current or completed manifest; 409 before the first saved frame |
| GET | `/api/jobs/<id>/results?after=N` | Frames after zero-based array offset N; includes merge metadata |
| GET | `/api/jobs/<id>/results?download=1` | Full JSON attachment; does not require completed analysis |
| POST | `/api/jobs/<id>/cancel` | Cancel an active job; terminal jobs retain their terminal state |
| GET / HEAD | `/api/jobs/<id>/media/video.mp4` | Original MP4, with byte-range responses |
| GET / HEAD | `/api/jobs/<id>/media/frames/frame-000001.jpg` | Saved evidence image |

The upload requires `Content-Type: video/mp4` and a URL-encoded `X-File-Name`. Example for a local recording in PowerShell:

```powershell
$headers = @{ 'X-File-Name' = [uri]::EscapeDataString('flight.mp4') }
$job = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:5173/api/videos' -ContentType 'video/mp4' -Headers $headers -InFile '.\videos\flight.mp4'
Invoke-RestMethod "http://127.0.0.1:5173/api/jobs/$($job.id)"
$results = Invoke-RestMethod "http://127.0.0.1:5173/api/jobs/$($job.id)/results"
$results.summary.performance | ConvertTo-Json
```

Video ranges return HTTP 206; invalid ranges return 416. Invalid uploads return 400, wrong media types 415, declared oversized uploads 413, conflicting jobs 409, missing sessions 404, and unavailable model configuration 503. Failures detected while streaming, including an oversized stream without a valid declared length, can return 400. A request with a different `Origin` is rejected. These checks support local use and are not a complete public-service authentication system.

## Configuration reference

| Configuration | Default / behavior |
| --- | --- |
| `PORT` | 5173; `--port <number>` on the server command takes precedence |
| `NIRIKSHAK_MODEL` | Explicit weights path, resolved relative to the project when not absolute |
| `NIRIKSHAK_PYTHON` | Explicit interpreter path; overrides automatic `.venv` selection |
| `YOLO_CONFIG_DIR` | Defaults to `artifacts/ultralytics` if not already set |
| Upload limit | `1024 ** 3` bytes; constructor setting in `createVideoApi` |
| Upload inference size | 960; analyzer argument default |
| New-track confidence | 0.25; analyzer argument default |
| Track recovery confidence | Minimum of configured confidence and 0.10 |
| Saved sample rate | Every source frame unless the offline CLI requests sparse saving |
| Upload device | Automatic CUDA device 0 when available, otherwise CPU |
| Tracker settings | `scripts/drone-tracker.yaml`, adjusted per analyzer confidence |
| Training review server | 127.0.0.1:5174; `--port` can override |

Example overrides before starting the backend:

```powershell
$env:NIRIKSHAK_MODEL = 'models/my-reviewed-model.pt'
$env:NIRIKSHAK_PYTHON = (Resolve-Path '.\.venv\Scripts\python.exe').Path
npm start -- --port 5175
```

The offline analyzer accepts `--model`, `--video`, `--imgsz`, `--confidence`, `--sample-fps`, and `--device`. The upload API currently uses analyzer defaults rather than exposing these as user-controlled request parameters.

## Measured performance

The development benchmark used a 2160 x 3840 MP4, approximately 40.53 seconds long, with 1,280 frames. The machine had an NVIDIA GeForce RTX 5060 Laptop GPU with about 8 GiB VRAM and driver 621.40. The final run used CUDA 13.2 PyTorch, FP16 model inference, NVDEC, a warm persistent model, and 540 x 960 working images.

| Measurement | Observed result |
| --- | --- |
| Earlier CPU/full-resolution frame-processing span | About 450 seconds |
| Optimized CPU analyzer run, including its measured initialization | 207.18 seconds |
| Earlier GPU run before persistent warmup/hardware-decoder integration | 155.97 seconds |
| Final upload acceptance | 1.15 seconds from beginning upload |
| First detection received | 2.50 seconds from beginning upload; about 1.35 seconds after acceptance |
| Final analyzer duration | 68.64 seconds |
| Final end-to-end upload/result duration | 70.19 seconds |
| Final analyzer throughput, including its first-frame preparation | 18.65 source frames per second |
| Verified coverage | All 1,280 frames, including detections in the last frame |

The observed end-to-end duration was roughly 6.4 times shorter than the earlier 450-second frame-processing span. The earlier baseline excludes its initial upload/loading time, while the final end-to-end number includes upload and result delivery. This is a development comparison, not a controlled cross-machine benchmark or a guaranteed runtime. Initial server warmup is paid before a warm-service measurement.

The final run's analysis was still slower than this source video's playback rate. Playback remains independent, and the pending-coverage message is expected when the player gets ahead of calculated detections. Codec, image size, driver, hardware, competing workloads, and CPU fallback affect throughput. Speed tests do not establish detector accuracy or browser presentation FPS.

Local benchmark records were saved under ignored `artifacts/performance/`, including `final-api-benchmark.json`. Fresh clones do not contain those recordings or benchmark artifacts. New completed results expose `summary.performance` for measuring analyzer duration, source FPS throughput, first-frame preparation, device, working dimensions, and decoder.

## Training pipeline details

The repository implements dataset preparation and candidate training; the shipped development checkpoint has not been weight-fine-tuned by these changes. Tracking, class consensus, appearance matching, decoding, and playback optimization operate around the existing weights.

### Preparing and reviewing examples

1. `prepare-training.py` reads completed local manifests and their original MP4s. By default it chooses up to three distinct filename/duration recording combinations.
2. It selects up to 20 evenly distributed frames per recording, adds examples around early class disagreements, and includes early frames when conflicts exist. It extracts full-resolution images from the original videos.
3. The final selected recording is assigned to validation when multiple recordings are present; other selected recordings go to training. A single source cannot supply both disjoint splits in this workflow.
4. Existing predictions become proposed YOLO labels in `draft-labels/` and editable annotations in `review.json`. Approved `labels/` files are not created by preparation.
5. The review page lets the reviewer select a box, change its class, draw missing boxes, and delete false boxes. **Save reviewed image** validates and writes its YOLO labels and sets its review flag.

```text
artifacts/training/vehicle-consistency/
    data.yaml
    classes.txt
    review.json
    images/train/*.jpg
    images/val/*.jpg
    draft-labels/train/*.txt
    draft-labels/val/*.txt
    labels/train/*.txt       created after review
    labels/val/*.txt         created after review
```

YOLO detection-label lines are `class_id center_x center_y width height`, with all four coordinates normalized to the image dimensions. An empty approved label file means the image was reviewed and contains no supported objects. Review all visible supported objects, including classes outside car/truck, to avoid treating unlabeled objects as background.

The local review service exposes GET `/manifest`, GET `/image?id=<image-id>`, and POST `/labels`. Save requests identify an existing image and provide class IDs and normalized `[left, top, right, bottom]` boxes. The service validates classes, finite coordinates, positive box dimensions, request size, and same-origin local requests before saving.

Useful preparation commands:

```powershell
.\.venv\Scripts\python.exe scripts/prepare-training.py --output artifacts/training/another-review-set --per-video 20
.\.venv\Scripts\python.exe scripts/prepare-training.py --manifest artifacts/uploads/<job-id>/patrol.json --output artifacts/training/single-recording-review
.\.venv\Scripts\python.exe scripts/review-training.py --dataset artifacts/training/another-review-set --port 5174
```

Replace `<job-id>` with an actual completed job UUID. `--manifest` can be repeated to choose multiple recordings. Existing review sets are not overwritten. The generated `data.yaml` uses an absolute dataset root; update that path if moving the dataset to another machine.

### Validation, training, and model selection

Before training, `finetune-model.py` checks that every image is reviewed, both splits exist, their source video names do not overlap, image/label files exist, YOLO labels are valid, and car/truck examples are present in each split. This split check compares filenames rather than video-content fingerprints; overlapping footage and renamed copies must be excluded when choosing the held-out recording. The model's class names/order must match the reviewed dataset before training. `--dry-run` performs dataset validation without starting model training; it does not load the model or verify CUDA.

| Training parameter | Starting value |
| --- | --- |
| Epoch limit | 40 |
| Batch size | 4 |
| Image size | 960 |
| Optimizer | AdamW |
| Initial learning rate | 0.0001 |
| Frozen layers | First 10 |
| Warmup epochs | 1 |
| Early-stopping patience | 10 |
| Data-loader workers | 0 |
| Seed | 42 |
| Mosaic closing window | Final 5 epochs |

The sequence is baseline validation, candidate training, and candidate validation on the same held-out split. Outputs are placed under `artifacts/training-runs/` with baseline, training, and validation run names; Ultralytics can increment run directories to avoid overwriting earlier runs. Compare per-class precision/recall, mAP, car/truck confusion, and representative videos before selecting the candidate checkpoint. These starting parameters have not been established as optimal by a completed training experiment.

Training accepts `--dataset`, `--model`, `--device`, `--epochs`, `--batch`, `--imgsz`, and `--dry-run`. Without an explicit device, it requires CUDA. `--device cpu` explicitly permits slower CPU training. Selecting new weights for inference is a separate action using `NIRIKSHAK_MODEL`; training does not automatically replace the active checkpoint.

## Troubleshooting

| Symptom | Check / action |
| --- | --- |
| Model unavailable | Supply one `.pt` in `models/`, or set `NIRIKSHAK_MODEL` to an existing weights file |
| `runtimeReady` is false | Startup warmup may still be running; playback can remain available while the worker prepares |
| Analysis uses CPU | Verify the interpreter selected by `NIRIKSHAK_PYTHON` or `.venv`, then inspect its PyTorch CUDA availability |
| GPU inference but `runtime.decoder` is `opencv` | Check `decoder.log`, the packaged FFmpeg capabilities, source codec, and working dimensions; fallback is expected for unsupported cases |
| Boxes stop while the video continues | Compare player time with analyzed coverage; wait for analysis or seek into analyzed footage |
| Result ends near six seconds | Check job state/progress and cancellation/error messages; incomplete coverage is not a completed result |
| Car/truck labels disagree | Inspect raw predictions and class support, review the dataset, then evaluate a fine-tuned candidate; stable labels alone do not establish correctness |
| A returning object gets a new identity | Appearance association may be weak or ambiguous; review timestamps and visual evidence |
| Browser cannot play the codec | Export an H.264 MP4, or inspect analyzed stills if inference succeeded |
| Connection lost | Use reconnect for the active session; completed sessions can be reopened with `?job=<id>#overview` |
| Training refuses to start | Complete label review, correct invalid/missing labels, and ensure separate train/validation recordings with car/truck examples |
| CUDA out of memory during training | Reduce `--batch`, then reassess image size and available VRAM |
| Changes to Python code are not reflected | Restart the backend; the worker keeps imported modules and model state resident |

Check the exact local GPU runtime in PowerShell:

```powershell
nvidia-smi
.\.venv\Scripts\python.exe -c "import torch; print(torch.__version__); print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
Invoke-RestMethod 'http://127.0.0.1:5173/api/health'
```

## Storage and deployment boundaries

`.gitignore` excludes `.venv/`, `node_modules/`, `dist/`, `artifacts/`, `public/inference/`, generated browser model/runtime folders, Python caches, model `.pt` files and source MP4s in `videos/`. Source code, tests, configuration and documentation are versioned. Prepared public model/runtime assets are deployed separately on `gh-pages`. Cloud modes send the selected original or analysis copy to the hosting server; Device GPU keeps footage and detection results on the visitor's device. Training annotations are local artifacts and are excluded from deployment packages.

The local static server blocks direct access to dotfiles and the `artifacts`, `models`, `videos`, `scripts`, and `tests` routes. Job media is served through the API's constrained media routes. This is a loopback development service with no account authentication, automatic retention cleanup, or distributed job scheduler.

GitHub Pages serves static frontend/model assets and cannot run Node, Python or CUDA. Its Device GPU route executes inference on the visitor's hardware; cloud analysis uses the linked Hugging Face service. Server analysis requires its backend and weights to be deployed separately. GitHub source pushes do not automatically update the Hugging Face Space or the prepared `gh-pages` package.
