# Nirikshak AI

Upload drone MP4 footage and review actual skyPeak object detections, timestamped bounding boxes, per-frame counts, filters, and evidence-linked answers. The home page gives a short introduction, explains that Nirikshan means Monitoring, and includes an interactive illustrated preview. **Start monitoring** leads to the upload area. Daily patrol and Safety incident remain clearly labeled simulations in the patrol selector.

## Run locally

Requires Node.js 20 or newer, Python, and one object detection `.pt` file in `models/`. No npm packages, API keys, or cloud services are required.

```sh
python -m pip install -r requirements-inference.txt
npm start
```

Open **http://localhost:5173**. `npm start` runs the frontend and upload API together and prewarms a reusable Python/model worker. `yolo.exe` does not need to be on PATH. To choose another port, run `npm start -- --port 5175`. Stop the server with Ctrl+C.

The home page is at `/` or `#home`; the dashboard opens at `#overview`. Click the logo from the dashboard to return home. The landing-page class filters are an illustration; actual model results appear after uploading a video in the dashboard.

The existing model is `models/skyPeak-11n_best (1).pt`. If there are multiple weights files, set `NIRIKSHAK_MODEL` to the desired path. The upload API and `npm run analyze` automatically use `.venv/Scripts/python.exe` on Windows (`.venv/bin/python` elsewhere) when present. `NIRIKSHAK_PYTHON` overrides that choice.

This workspace has CUDA-enabled PyTorch 2.15.0 and torchvision 0.29.2 installed in `.venv`, configured for the RTX 5060. A comparable Windows GPU setup can be created with:

```powershell
python -m venv --system-site-packages .venv
.\.venv\Scripts\python.exe -m pip install torch==2.15.0+cu132 torchvision==0.29.2+cu132 --index-url https://download.pytorch.org/whl/cu132
.\.venv\Scripts\python.exe -m pip install -r requirements-inference.txt
```

Use a PyTorch CUDA build compatible with your GPU and driver; see [PyTorch installation](https://docs.pytorch.org/get-started/). A CPU runtime remains supported.

## Upload and analyze

The dashboard starts with a single file drop area. Frames and Alerts have empty states until results are available; examples are accessible through **Try an example**. In results, click an object class to open its filtered frames. **Frame details** contains the analyzed image and model information.

1. Click **Choose file**, or drag an MP4 onto the workspace. Files can be up to 1 GB.
2. Upload progress appears first, followed by model loading and analysis progress.
3. The uploaded video can play while the model is preparing and analyzing. The same video element and playback position are preserved when detections arrive. Progress shows analyzed frames, processing FPS, GPU use, and an estimated remaining time once enough frames are available.
4. Boxes follow the analyzed portion of the video. If playback goes ahead of analysis, the video continues and a message explains that boxes are pending; stale boxes are hidden. Seek back to an analyzed time or replay after completion to see all available detections. Playback never jumps to newly processed frames. Frame Explorer supports combined object and time filters.
5. Use **Export JSON** to export JSON, **Cancel** to stop a job, or **New video** after a job finishes or is cancelled. Each upload has its own video, images, and results.
6. **Repeated appearances** lists objects seen on two or more separate occasions, with a link to the start of each appearance. Continuous visibility counts as one appearance. A new appearance requires at least one second without an observation; short detection flicker does not count as a return. The quick question **Which objects appeared repeatedly?** provides the same evidence.

Inference processes every video frame at image size 960. BoT-SORT maintains object track IDs, compensates for drone movement, and uses native detector features for appearance matching (ReID). New tracks require 25% confidence; observations down to 10% can maintain an existing track through weaker detections. The tracker configuration is in `scripts/drone-tracker.yaml`. Each upload starts an independent tracker; IDs apply only to that recording.

Playback updates boxes on decoded video frames rather than the browser's slower `timeupdate` event. Box elements are reused across frames to reduce browser work. Labels include track IDs, for example `car #7`. Analysis still processes every frame. It resizes to the model's existing 960-pixel input scale before motion tracking, uses FP16 GPU inference when CUDA is available, and attempts NVIDIA hardware decoding/resizing through FFmpeg. Unsupported codecs/builds fall back to OpenCV decoding. Evidence previews use the working resolution; the original video remains unchanged. Results are downloaded incrementally during analysis, with a full corrected result fetched at completion.

The Python process and GPU model remain warm between uploads; trackers, IDs, class history, and appearance history reset for each video. Initial server startup pays the cold initialization cost once. A cancelled worker is restarted when needed. Actual throughput depends on video codec, size, and hardware; uninterrupted video playback does not imply every future detection is already calculated. A `?job=...#overview` URL reopens an existing session. Completed sessions are restored from their saved results even after a backend restart.

Class labels are stabilized per tracker ID using confidence-weighted evidence from the available frames. Completed playback uses one consensus class for each track; a single car/truck prediction change does not flip the displayed label. This can correct an initial mistake when later evidence is stronger, but does not guarantee a correct class. `rawLabel`, `rawClassId`, and `rawConfidence` preserve original frame predictions. Confidence marked **avg** is the mean score of observations supporting the consensus label, not the current frame's model score. Hovering a box shows class agreement and the original prediction. Side-panel counts update separately from the video overlay, and closed frame details no longer load a new image on every playback update.

The model detects its trained classes: pedestrian, people, bicycle, car, van, truck, tricycle, awning-tricycle, bus, and motor. MP4 containers must contain a codec OpenCV can decode; browser playback also depends on browser codec support. Analyzed stills and detection data remain available if the browser cannot play the original codec.

Counts describe detections within a frame. Track IDs associate repeated observations and may survive short occlusions. They are estimates: similar objects, long absences, and leaving/re-entering the view can cause ID changes or swaps. Counting distinct track IDs is not a guaranteed count of unique people or vehicles. Verified unique identities, vehicle entries, loitering events, battery, altitude, and flight wall-clock time are not supplied. Those values and alerts are not fabricated for uploaded recordings. The model weights have not been fine-tuned; these changes address temporal continuity in the tracking and playback pipeline.

An appearance gallery retains detector features after the short-term tracker loses an object. A new track can be associated with an earlier object of the same class using a conservative cosine-similarity threshold (0.97) and an ambiguity margin (0.03). Such associations are explicitly shown as **Possible match**. Objects visible together and competing or ambiguous matches stay separate. These thresholds are starting values, not a validated identity accuracy guarantee. Repeat candidates apply to the model's trained classes; the system does not identify arbitrary moving objects or recognize a person's real-world identity. Exported detection records contain `objectId`, `trackId`, `appearanceNumber`, and `possibleRepeat`; the completed JSON summary includes repeated-appearance timestamps. Analyze existing recordings again to populate this information.

Uploads, sampled images, and generated results stay in the ignored `artifacts/uploads/` directory. They are served only through the local session API and are not included in static builds or Git commits. Completed sessions can be restored; interrupted incomplete analysis must be run again. One video is processed at a time. The upload API streams files to disk rather than loading the entire MP4 into memory. MP4 byte-range responses support playback and seeking.

## Build and verify

```sh
npm test
python -m unittest discover -s tests -p "*_test.py"
npm run build
node scripts/serve.mjs --dist
```

The build copies the frontend and public assets to `dist/`. Serving it with the command above retains the local upload API and uses the weights from `models/`. Hash routes work without a server-side route fallback. The tests cover original patrol behavior, detection-data validation, time/class filters, video byte ranges, upload validation, incremental results, cancellation, and session isolation.

## Fine-tune vehicle classification

The current model weights are unchanged. Actual weight fine-tuning requires reviewed bounding boxes and correct classes. The prepared review set is in `artifacts/training/vehicle-consistency/`: 69 full-resolution images from three completed recordings, including the reported frames 8 and 9. Separate source videos are used for training and validation to avoid putting neighboring frames of the same vehicle in both splits. This is a starting set; add diverse car/truck examples and examples of other classes you want the model to retain. A small set of similar frames cannot establish general accuracy.

```sh
python scripts/review-training.py --port 5174
```

Open `http://localhost:5174`. Click each box and correct its class, add boxes for missed objects, delete false detections, then click **Save reviewed image**. All supported objects in each image need labels. Model predictions in `draft-labels/` are proposals, and are not copied into approved `labels/` until the image is explicitly reviewed. The review tool only changes training annotations; it does not alter inference results or deployed weights.

After all images are reviewed:

```sh
.\.venv\Scripts\python.exe scripts/finetune-model.py --dry-run
.\.venv\Scripts\python.exe scripts/finetune-model.py --device 0 --epochs 40 --batch 4
```

The trainer rejects unreviewed images, invalid boxes, and splits missing car/truck examples. It evaluates the existing model first, trains a candidate with a low learning rate and a frozen backbone, then evaluates the candidate on the same held-out split. Metrics, per-class results, confusion matrices, and candidate weights go into `artifacts/training-runs/`. Compare car/truck errors and other retained classes before selecting candidate weights via `NIRIKSHAK_MODEL`. Use the project's CUDA-enabled `.venv` for GPU training. CPU training is available with an explicit `--device cpu`.

To prepare a separate review set from completed recordings later, use `python scripts/prepare-training.py --output artifacts/training/another-review-set`. Existing review sets are preserved.

## Hosting

Existing GitHub Pages site: https://ayushk1904.github.io/Nirikshak-AI/

GitHub Pages can host the frontend but cannot execute the Python/PyTorch upload-analysis service. This version needs the running Node/Python service for uploads. On a static-only host the app explains that the analysis service is unavailable instead of showing sample results for an uploaded video. A public deployment with uploads will need a server that runs this backend and has the model weights available.

The repository's current Pages configuration publishes the root of `main`. Pushing frontend changes updates that static site automatically. Raw weights, source videos, and user uploads are ignored by Git.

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
