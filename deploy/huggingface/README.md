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

Upload MP4 footage using the dashboard. Analysis runs on Hugging Face ZeroGPU,
independently of the developer's computer. A GPU is allocated per request;
queue delays and daily GPU quotas apply. Use short recordings: each analysis
has a maximum GPU allocation of 120 seconds. Longer jobs can be interrupted.

Choose **ZeroGPU** hardware in this Space's settings. Do not choose a paid GPU.
Open the Space through its Hugging Face page to use its sign-in and quota handling.

Uploaded videos, results and sampled images use temporary Space storage and may
be removed on a restart, rebuild or sleep. Sessions have unguessable links;
anyone you share a session link with can access its video and results.

Source: https://github.com/ayushk1904/Nirikshak-AI
