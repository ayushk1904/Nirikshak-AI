---
title: Nirikshak AI
emoji: 🛰️
colorFrom: green
colorTo: gray
sdk: gradio
sdk_version: 6.33.0
python_version: 3.12.12
app_file: app.py
fullWidth: true
short_description: Upload drone footage and review actual object detections
---

# Nirikshak AI

Choose **Device GPU** in a compatible browser to analyze every decoded frame
without uploading the video. This uses the visitor's GPU, keeps the original
file and results in the current tab, and provides basic box-overlap tracking.
Export results before closing. Speed depends on the device; first use downloads
the model and runtime. No fixed 15-20-second browser total is promised.

Cloud modes retain BoT-SORT/ReID and repeated-appearance analysis. They run on
Hugging Face ZeroGPU independently of the developer's computer. A GPU is allocated per request;
queue delays and daily GPU quotas apply. Use short recordings: each analysis
requests 20–120 seconds based on its frame count. Longer jobs can be interrupted.

Cloud Fast mode prepares a compressed 960-pixel H.264 copy at up to 10 fps in
your browser, then uploads and analyzes the copy. This reduces transfer size
and frame count. Compression can affect detections; brief events can be missed.
Detailed keeps the source frame rate, and Original sends every original byte.
Your original plays locally in the current session. Reopened/shared sessions
play the uploaded copy. Preparation and shared GPU waiting add time; a fixed
15–20-second total is not guaranteed.

After results appear, click the animated bot at the bottom-right to open
**Detection chat**. Close it with the cross or Escape; reopening keeps your
conversation and draft. Type questions about classes,
counts, timestamps, tracks and repeat appearances. Answers are computed in the
browser from analyzed detections and link to evidence frames. No API key is
required. Counts are not verified unique identities; unsupported questions
receive a limitation response. Chat history stays in the current tab.

Choose **ZeroGPU** hardware in this Space's settings. Do not choose a paid GPU.
Open the Space through its Hugging Face page to use its sign-in and quota handling.

Uploaded videos, results and sampled images use temporary Space storage and may
be removed on a restart, rebuild or sleep. Sessions have unguessable links;
anyone you share a session link with can access its video and results.

Source: https://github.com/ayushk1904/Nirikshak-AI
