import { patrols, filterFrames, filterAlerts, answerQuestion } from './data.js';
import { yardScene } from './scene.js';
import { createDetectionPatrol, detectionOverlay, updateDetectionOverlay, detectionScene, escapeHtml as html, formatVideoTime, sampleAtTime } from './detections.js';
import { createUploadController, isAnalyzing } from './upload.js';
import { uploadTransferText } from './upload-progress.js';
import { landingPage, filterLandingPreview } from './landing.js';
import { followVideoFrames, preserveVideoElement, detectionPlaybackReady, videoPlaybackAvailable, analyzedVideoSeconds } from './video-playback.js';
import { answerDetectionChat, chatCoverage } from './detection-chat.js';
import { detectionChatView, chatMessage } from './detection-chat-view.js';

const app = document.querySelector('#app');
patrols.upload = { id: 'upload', name: 'New recording', kind: 'upload', description: 'Start a fresh analysis', frames: [], alerts: [] };
const state = { patrolId: 'upload', frameIndex: 0, playing: false, object: 'Any object', range: 'All times', severity: 'Any severity', type: 'Any type', selector: false, answer: null, questionIndex: null, chatMessages: [], chatDraft: '', chatContext: null, chatOpen: false };
let playback;
let stopVideoFrames;
let videoEvents;
let returnFocus;
let uploadedResultsChanged = false;
let healthCheckStarted = false;
const uploads = createUploadController({ onUpdate: updateUploadView, onResults: receiveUploadedResults });
const pad = n => String(n).padStart(2, '0');
const patrol = () => patrols[state.patrolId];
const currentFrame = () => patrol().frames[state.frameIndex];
const route = () => (location.hash.slice(1) || 'home').split('/');
const link = (id, label, cls = '') => `<a class="frame-link ${cls}" href="#overview/frame/${id}" aria-label="Open frame ${pad(id)} at ${patrol().frames.find(f => f.id === id).time}">${label}</a>`;
const badge = (label, cls = '') => `<span class="badge ${cls}">${label}</span>`;
const severityBadge = (a, small = false) => `<span class="severity ${a.severity.toLowerCase()} ${small ? 'small' : ''}">${a.severity === 'Urgent' ? '!' : '△'} &nbsp;${a.severity.toUpperCase()}</span>`;
const panelTitle = (title, trailing = '', level = 'h2') => `<div class="panel-heading"><${level}>${title}</${level}>${trailing}</div>`;
const currentTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function themeControl() {
  const light = currentTheme() === 'light';
  const icon = light
    ? '<path d="M20.5 13.5A8.5 8.5 0 0 1 10.5 3.5 8.5 8.5 0 1 0 20.5 13.5Z"/>'
    : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg><span>${light ? 'Dark' : 'Light'} mode</span>`;
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('nirikshak-theme', theme); } catch { /* Theme still works when storage is unavailable. */ }
  document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#f4f7f8' : '#111613';
  document.querySelector('link[rel="icon"]').href = `./public/logo-${theme}.svg`;
  document.querySelectorAll('[data-theme-logo]').forEach(image => { image.src = `./public/logo-lockup-${theme}.svg`; });
  const toggle = document.querySelector('[data-action="toggle-theme"]');
  if (toggle) {
    toggle.innerHTML = themeControl();
    toggle.setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
    toggle.title = toggle.getAttribute('aria-label');
  }
}

function header(active) {
  return `<header class="topbar dashboard-header"><a class="brand" href="#home" aria-label="Nirikshak AI home"><img data-theme-logo src="./public/logo-lockup-${currentTheme()}.svg" alt=""/></a>
    <nav aria-label="Main navigation">${[['overview', 'Overview'], ['frames', 'Frames'], ['alerts', 'Alerts']].map(([id, name]) => `<a href="#${id}" class="${active === id ? 'active' : ''}" ${active === id ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
    <div class="header-actions"><button class="theme-toggle" data-action="toggle-theme" aria-label="Switch to ${currentTheme() === 'light' ? 'dark' : 'light'} mode" title="Switch to ${currentTheme() === 'light' ? 'dark' : 'light'} mode">${themeControl()}</button></div></header>`;
}
function pageHeading(title, subtitle, overview = false) {
  const demo = !['upload', 'detections'].includes(patrol().kind);
  return `<div class="page-heading"><div><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div>${demo ? `<div class="demo-context"><span>Example · ${patrol().name}</span><button class="text-link" data-action="selector" aria-haspopup="dialog">Change</button><button data-action="upload-new">Back to workspace</button></div>` : ''}</div>`;
}
function metrics() {
  const p = patrol(), f = currentFrame();
  const entries = p.frames.filter(f => f.event === 'entry').length;
  const cards = p.kind === 'detections'
    ? [['FRAMES', p.frames.length, 'Analyzed', '▤'], ['OBJECTS', f.detections.length, 'Selected frame', '⌕'], ['CLASSES', Object.keys(p.classCounts).length, 'Across this recording', '◇'], ['DURATION', `${p.video.duration.toFixed(1)}s`, `${p.video.width} × ${p.video.height}`, '▶']]
    : [['FRAMES PROCESSED', p.frames.length, 'Indexed for review', '▤'], ['VEHICLE ENTRIES', entries, entries ? 'Blue Ford F150' : 'No vehicle entries', '↳'], ['ALERTS', p.alerts.length, 'Needs review', '△'], ['BATTERY', `${f.battery}%`, 'At selected frame', '▰']];
  return `<section class="metrics" aria-label="Mission metrics">${cards.map(([title, value, caption, icon], i) => `<div class="metric panel ${i === 2 ? 'alert-metric' : ''}"><div class="metric-top"><span class="eyebrow">${title}</span><span>${icon}</span></div><strong>${value}</strong><small>${caption}</small></div>`).join('')}</section>`;
}
function replay() {
  const p = patrol(), f = currentFrame();
  if (p.kind === 'detections') return recordedReplay(p, f);
  return `<section class="panel replay" aria-label="Patrol replay">${panelTitle('Patrol replay <span class="eyebrow drone-id">DRONE 01 &nbsp;/&nbsp; OPTICAL</span>', badge('<i></i> Complete', 'complete'))}
  ${yardScene(f)}
  <div class="frame-info"><div class="frame-caption"><div class="eyebrow">FRAME ${pad(f.id)} / ${pad(p.frames.length)} &nbsp; · &nbsp; ${f.date} ${f.time}</div><p>${f.caption}</p></div><dl class="telemetry"><div><dt>ZONE</dt><dd>${f.zone}</dd></div><div><dt>ALTITUDE</dt><dd>${f.altitude} m</dd></div><div><dt>BATTERY</dt><dd class="${f.battery <= 20 ? 'danger-text' : ''}">${f.battery}%</dd></div></dl></div>
  <div class="replay-controls"><div class="playback-row"><div class="playback-buttons"><button class="primary" data-action="play" ${state.playing ? 'disabled' : ''}>▶ &nbsp;Play</button><button data-action="pause" ${!state.playing ? 'disabled' : ''}>Ⅱ &nbsp;Pause</button><button data-action="next" ${state.frameIndex === p.frames.length - 1 ? 'disabled' : ''}>Next frame ›</button><button data-action="restart">↻ &nbsp;Restart</button></div><span class="eyebrow seek-hint">SELECT A MARKER TO SEEK</span></div>
  <div class="timeline" role="group" aria-label="Replay timeline">${p.frames.map((item, i) => `<button class="timeline-marker ${i <= state.frameIndex ? 'elapsed' : ''} ${i === state.frameIndex ? 'selected' : ''} ${p.alerts.some(a => a.frameId === item.id) ? 'alert-marker' : ''}" data-action="seek" data-index="${i}" aria-label="Seek to frame ${pad(item.id)} at ${item.time}" ${i === state.frameIndex ? 'aria-pressed="true"' : 'aria-pressed="false"'}><span class="marker-bar"></span><span class="marker-number">${i === state.frameIndex ? '◆ ' : ''}${pad(item.id)}</span></button>`).join('')}</div></div></section>`;
}
function exportControl() {
  return uploads.state.execution === 'browser' ? '<button data-action="upload-export">Export JSON &nearr;</button>' : `<a class="button" href="/api/jobs/${uploads.state.jobId}/results?download=1" download="detections.json" aria-label="Download detection data">Export JSON &nearr;</a>`;
}
function uploadStatus(showName = true) {
  const job = uploads.state;
  if (job.phase === 'idle' && !job.error) return '';
  const labels = { preparing: 'Preparing smaller analysis copy', uploading: 'Sending file', loading: job.execution === 'browser' ? 'Loading device GPU' : uploads.state.runtime === 'zerogpu' ? 'Waiting for cloud GPU' : 'Preparing model', processing: 'Analyzing', complete: 'Complete', failed: 'Analysis failed', cancelled: 'Cancelled', disconnected: 'Connection lost' };
  const busy = isAnalyzing(job.phase);
  if (job.phase === 'complete' && !showName && !job.error) return `<div class="upload-status" role="status"><div class="completion-status"><div class="upload-status-heading"><i aria-hidden="true"></i><strong>Complete</strong></div>${exportControl()}</div>${job.notice ? `<p class="sample-note">${html(job.notice)}</p>` : ''}</div>`;
  return `<div class="upload-status ${busy ? 'is-processing' : ''}" role="status">${job.phase !== 'idle' ? `<div class="upload-status-heading"><strong>${labels[job.phase] || 'Analysis'}</strong><span>${job.phase === 'loading' ? 'Please wait...' : busy || job.phase === 'complete' ? `${Math.round(job.progress * 100)}%` : ''}</span></div>` : ''}${showName && job.name ? `<p class="upload-filename">${html(job.name)}</p>` : ''}${busy ? `<progress max="1" ${job.phase === 'loading' ? '' : `value="${job.progress}"`} aria-label="${labels[job.phase]} progress"></progress>` : ''}${job.phase === 'uploading' ? `<span class="upload-transfer">${uploadTransferText(job)}</span>` : ''}${job.sampleCount ? `<span class="processed-count">${job.sampleCount} ${job.sampleCount === 1 ? 'frame' : 'frames'}${job.processingFps ? ` &middot; ${job.processingFps.toFixed(1)} fps${job.accelerated ? ' &middot; GPU' : ''}${Number.isFinite(job.etaSeconds) && busy ? ` &middot; about ${Math.ceil(job.etaSeconds)}s remaining` : ''}` : ''}</span>` : ''}${job.notice ? `<p class="sample-note">${html(job.notice)}</p>` : ''}${job.error ? `<p class="upload-error" role="alert">${html(job.error)}</p>` : ''}<div class="upload-status-actions">${busy || job.phase === 'disconnected' ? '<button data-action="upload-cancel">Cancel</button>' : ''}${job.phase === 'disconnected' || job.available === false ? '<button data-action="upload-retry">Retry connection</button>' : ''}${job.sampleCount && (job.jobId || job.execution === 'browser') ? exportControl() : ''}</div></div>`;
}
function uploadOverview() {
  const busy = isAnalyzing(uploads.state.phase);
  const previewSource = uploads.state.previewUrl || (uploads.state.jobId ? `/api/jobs/${uploads.state.jobId}/media/video.mp4` : null);
  const preview = previewSource && uploads.state.phase !== 'complete' ? `<div class="recorded-scene upload-video-preview"><video id="patrol-video" data-patrol="drone" data-upload-preview src="${html(previewSource)}" controls playsinline preload="metadata" aria-label="Selected video preview"></video></div><p class="playback-preparation" data-upload-preview-note>${uploadPreviewNote()}</p>` : '';
  return `<section class="panel upload-workspace ${previewSource ? 'has-video-preview' : ''} ${busy ? 'workspace-busy' : ''}" aria-label="Video workspace">${busy ? `<div class="workspace-working"><span class="analysis-spinner" aria-hidden="true"></span><div data-upload-status>${uploadStatus()}</div></div>` : `<div class="video-dropzone" data-dropzone><div class="upload-symbol"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M24 32V10m-8 8 8-8 8 8M10 30v9h28v-9"/></svg></div><h2>Drop your footage here</h2><p>MP4 &middot; Up to 1 GB</p>${cloudAnalysisOptions()}<button class="primary upload-button" data-action="choose-video" ${uploads.state.available === false && uploads.state.mode !== 'browser' ? 'disabled' : ''}>Choose file <span aria-hidden="true">&nearr;</span></button></div>${uploadStatus()}`}${preview}<div class="workspace-footer"><span><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><rect x="3" y="3" width="14" height="10" rx="2"/><path d="M7 17h6m-3-4v4"/></svg>${uploads.state.mode === 'browser' ? 'On-device processing' : uploads.state.runtime === 'zerogpu' ? 'Cloud processing' : 'Local processing'}</span><button class="text-link" data-action="selector" aria-haspopup="dialog">Try an example <span aria-hidden="true">&nearr;</span></button></div></section>`;
}
function cloudAnalysisOptions() {
  if (uploads.state.runtime === 'static') return `<div class="analysis-options"><p>Basic tracking</p><a class="text-link" href="https://huggingface.co/spaces/ayushk1904/nirikshak-ai" target="_blank" rel="noopener">Use cloud analysis &nearr;</a></div>`;
  if (uploads.state.runtime !== 'zerogpu' && uploads.state.available !== false) return '';
  const note = uploads.state.mode === 'browser' ? 'Basic tracking. Keep this tab open.' : uploads.state.mode === 'fast' ? 'Brief events may be missed.' : '';
  return `<div class="analysis-options"><label for="analysis-mode">Analysis mode</label><select id="analysis-mode">${[['browser', 'Device GPU'], ['fast', 'Cloud Fast (up to 10 fps)'], ['detailed', 'Cloud Detailed'], ['original', 'Original file']].map(([value, label]) => `<option value="${value}" ${value === 'browser' && !uploads.state.browserSupported ? 'disabled' : ''} ${uploads.state.mode === value ? 'selected' : ''}>${label}</option>`).join('')}</select>${note ? `<p>${note}</p>` : ''}</div>`;
}
function uploadPreviewNote() {
  if (uploads.state.phase === 'preparing') return 'Preparing an analysis copy on this device. Your original video is ready to play.';
  if (uploads.state.execution === 'browser') return 'Your original video stays on this device. GPU detections appear as analysis progresses.';
  return uploads.state.phase === 'uploading'
    ? 'Play your original video while it uploads. Detection starts after the transfer finishes.'
    : isAnalyzing(uploads.state.phase)
      ? 'Your video is ready to play. Detection is preparing in the background.'
      : 'Detection is incomplete, but playback remains available.';
}
function emptyWorkspace(view) {
  const frames = view === 'frames';
  return `${pageHeading(frames ? 'Frames' : 'Alerts', '')}<section class="panel empty-review"><span class="empty-review-icon" aria-hidden="true">${frames ? '&#9636;' : '&#9671;'}</span><h2>${frames ? 'No frames yet' : 'Nothing to review yet'}</h2><p>${frames ? 'Analyzed moments will appear here.' : 'Findings from your recording will appear here.'}</p><a class="button" href="#overview">Back to overview</a></section>`;
}
function recordedTimeline(p) {
  const stride = Math.max(1, Math.ceil(p.frames.length / 80));
  return p.frames.map((item, index) => index % stride === 0 || index === p.frames.length - 1 ? `<button class="timeline-marker ${index <= state.frameIndex ? 'elapsed' : ''} ${index === state.frameIndex ? 'selected' : ''}" data-action="seek" data-index="${index}" aria-label="Seek to sample ${pad(item.id)} at ${item.time}" aria-pressed="${index === state.frameIndex}"><span class="marker-bar"></span><span class="marker-number">${pad(item.id)}</span></button>` : '').join('');
}
function receiveUploadedResults(manifest, first) {
  if (first && uploads.state.jobId) {
    const url = new URL(location.href);
    url.searchParams.set('job', uploads.state.jobId);
    history.replaceState(null, '', url);
  }
  const recorded = createDetectionPatrol(manifest, { localAssetUrls: uploads.localAssetUrls });
  recorded.video = { ...recorded.video, playbackUrl: uploads.state.previewUrl || recorded.video.url };
  patrols.drone = recorded;
  if (state.patrolId === 'upload' || state.patrolId === 'drone') {
    state.patrolId = 'drone';
    if (first) { resetDetectionChat(); Object.assign(state, { frameIndex: 0, answer: null, questionIndex: null, object: 'Any object', range: 'All times', severity: 'Any severity', type: 'Any type' }); }
    state.frameIndex = Math.min(state.frameIndex, recorded.frames.length - 1);
    if (state.questionIndex !== null) state.answer = answerQuestion(recorded, recorded.questions[state.questionIndex]);
  }
  uploadedResultsChanged = true;
}
function updateUploadView() {
  if (route()[0] === 'home') return;
  const video = document.querySelector('#patrol-video');
  if (state.patrolId === 'upload' && video?.hasAttribute('data-upload-preview') && !state.selector) {
    const workspace = document.querySelector('.upload-workspace');
    const status = workspace?.querySelector('[data-upload-status]');
    if (status && workspace.classList.contains('workspace-busy') === isAnalyzing(uploads.state.phase)) {
      status.innerHTML = uploadStatus();
      const note = workspace.querySelector('[data-upload-preview-note]');
      if (note) note.textContent = uploadPreviewNote();
      return;
    }
  }
  if (state.patrolId === 'drone' && video && !video.hasAttribute('data-upload-preview') && !state.selector) {
    document.querySelector('[data-upload-status]').innerHTML = uploadStatus(false);
    document.querySelector('[data-action="upload-new"]').disabled = isAnalyzing(uploads.state.phase) || uploads.state.phase === 'disconnected';
    if (uploadedResultsChanged) {
      document.querySelector('.repeated-objects').outerHTML = repeatedObjectSummary();
      document.querySelector('.recorded-timeline').innerHTML = recordedTimeline(patrol());
      document.querySelector('.activity').outerHTML = activityLog();
      document.querySelector('.supporting').outerHTML = supportingFrames();
      // Do not replace the chat/input while inference appends new results.
      const coverage = document.querySelector('[data-chat-coverage]');
      if (coverage) coverage.textContent = chatCoverage(patrol());
      else if (document.activeElement?.id !== 'questions') document.querySelector('.assistant').outerHTML = assistant();
    }
    updateRecordedVideo(video, uploadedResultsChanged);
    uploadedResultsChanged = false;
  } else if (!state.selector) { render(); uploadedResultsChanged = false; }
}
function recordedFrameInfo(frame) {
  const p = patrol();
  return `<div class="frame-caption"><span class="eyebrow">FRAME ${pad(frame.id)} / ${pad(p.frames.length)}</span><time>${frame.time}</time></div><span class="frame-interval">${Number(p.sampleInterval.toFixed(2))}s intervals</span>`;
}
function recordedReplay(p, frame) {
  return `<section class="panel replay recorded-replay" aria-label="Patrol replay">${panelTitle(`<span class="recording-name" title="${html(p.video.file)}">${html(p.video.file)}</span>`, `<button data-action="upload-new" ${isAnalyzing(uploads.state.phase) || uploads.state.phase === 'disconnected' ? 'disabled' : ''}>＋ New video</button>`)}<div data-upload-status>${uploadStatus(false)}</div>
    <div class="recorded-scene" style="aspect-ratio:${p.video.width}/${p.video.height}"><video id="patrol-video" data-patrol="${p.id}" src="${html(p.video.playbackUrl || p.video.url)}" poster="${html(frame.image)}" controls playsinline preload="metadata" aria-label="Uploaded drone video"></video><svg data-detection-overlay viewBox="0 0 1000 ${1000 / frame.aspectRatio}" preserveAspectRatio="none" aria-label="Sampled object detections">${detectionOverlay(frame)}</svg></div>
    <p class="video-error" role="status" hidden></p><p id="detection-playback-status" class="playback-preparation" role="status" data-playback-preparation></p><div class="frame-info" data-recorded-frame-info>${recordedFrameInfo(frame)}</div>
    <div class="replay-controls"><div class="playback-row"><div class="playback-buttons"><button class="primary" data-action="play">▶ &nbsp;Play</button><button data-action="pause" disabled>Ⅱ &nbsp;Pause</button><button data-action="next">Next sample ›</button><button data-action="restart">↻ &nbsp;Restart</button></div><span class="eyebrow" data-video-clock>${frame.time}</span></div>
    <div class="timeline recorded-timeline" role="group" aria-label="Replay timeline">${recordedTimeline(p)}</div>
    </div></section>`;
}
function detectionSummary() {
  const p = patrol(), frame = currentFrame();
  return `<section class="panel detection-summary">${panelTitle('Objects', badge(frame.detections.length))}<div class="detected-classes">${Object.entries(frame.counts).map(([label, count]) => `<button class="object-row" data-action="inspect-class" data-value="${html(label)}" aria-label="Show ${html(label)} frames"><span class="object-label">${html(label)}</span><strong>${count}</strong><span class="object-track" aria-hidden="true"><span style="width:${count / frame.detections.length * 100}%"></span></span><span class="object-arrow" aria-hidden="true">↗</span></button>`).join('') || '<p class="muted">No detections at this frame.</p>'}</div><p class="count-note">Per-frame counts, not unique objects.</p><details class="frame-details"><summary>Frame details</summary>${detectionScene(frame)}<a class="text-link" href="${html(frame.image)}" target="_blank" rel="noopener">Open image ↗</a><p class="sample-note">${html(p.model.file)} · ${p.tracking ? 'New tracks' : 'Confidence'} ≥ ${Math.round(p.model.confidenceThreshold * 100)}%${p.tracking ? ' (lower scores can maintain existing tracks)' : ''}</p></details></section>`;
}
function repeatedObjectSummary() {
  const p = patrol();
  if (p.tracking?.method === 'browser-iou') return `<section class="panel repeated-objects" aria-label="Repeated objects">${panelTitle('Repeated appearances')}<p class="repeat-explanation">Device GPU mode uses short-term box-overlap tracks. Choose a cloud mode for BoT-SORT/ReID and repeated-appearance analysis.</p></section>`;
  const repeated = p.repeatedObjects;
  return `<section class="panel repeated-objects" aria-label="Repeated objects">${panelTitle('Repeated appearances', badge(repeated.length))}<p class="repeat-explanation">An object returns after at least 1 second without being seen. Continuous visibility is one appearance.</p>${repeated.length ? `<ul class="repeat-list">${repeated.map(object => `<li><div><strong>${html(object.label)} #${object.objectId}</strong><span>${object.appearanceCount} appearances${object.possibleRepeat ? ' · Possible match' : ''}</span></div><div class="repeat-times">${object.appearances.map((appearance, index) => link(appearance.firstFrameId, `${index + 1}. ${formatVideoTime(appearance.firstSeconds)}`)).join('')}</div></li>`).join('')}</ul><p class="repeat-explanation">Review the timestamps to confirm matches, especially similar-looking objects.</p>` : `<p class="muted">${p.objectHistory.length ? 'No repeated appearances found in the analyzed footage yet.' : 'Analyze this video again to check for repeated appearances.'}</p>`}</section>`;
}
function updateRecordedSidebar(frame) {
  const values = [patrol().frames.length, frame.detections.length, Object.keys(patrol().classCounts).length, `${patrol().video.duration.toFixed(1)}s`];
  document.querySelectorAll('.metrics .metric strong').forEach((element, index) => {
    if (element.textContent !== String(values[index])) element.textContent = values[index];
  });
  let summary = document.querySelector('.detection-summary');
  const rows = [...summary.querySelectorAll('.object-row')];
  const entries = Object.entries(frame.counts);
  const detailsOpen = summary.querySelector('.frame-details').open;
  if (rows.length !== entries.length || rows.some(row => !(row.dataset.value in frame.counts))) {
    summary.outerHTML = detectionSummary();
    summary = document.querySelector('.detection-summary');
    summary.querySelector('.frame-details').open = detailsOpen;
  } else {
    summary.querySelector('.panel-heading .badge').textContent = frame.detections.length;
    for (const row of rows) {
      const count = frame.counts[row.dataset.value];
      row.querySelector('strong').textContent = count;
      row.querySelector('.object-track > span').style.width = `${count / frame.detections.length * 100}%`;
    }
  }
  if (detailsOpen) {
    const image = summary.querySelector('.recorded-scene img');
    image.src = frame.image;
    image.alt = `Drone video sample at ${frame.time}`;
    updateDetectionOverlay(summary.querySelector('.recorded-scene svg'), frame);
    summary.querySelector('.frame-details > a').href = frame.image;
  }
}
function updateRecordedVideo(video, force = false, seconds = video.currentTime) {
  if (!video.isConnected || patrol().kind !== 'detections') return;
  const index = sampleAtTime(patrol().frames, seconds + 0.00001);
  const latest = patrol().frames.at(-1);
  const outsideAnalysis = seconds >= latest.seconds + patrol().sampleInterval;
  const overlay = document.querySelector('[data-detection-overlay]');
  overlay.style.visibility = outsideAnalysis ? 'hidden' : 'visible';
  const ready = videoPlaybackAvailable(patrol());
  video.controls = ready;
  video.setAttribute('aria-describedby', 'detection-playback-status');
  const preparation = document.querySelector('[data-playback-preparation]');
  const complete = detectionPlaybackReady(patrol());
  preparation.hidden = complete;
  preparation.textContent = complete ? '' : `${analyzedVideoSeconds(patrol()).toFixed(1)} of ${patrol().video.duration.toFixed(1)} seconds analyzed. ${outsideAnalysis ? 'Video is playing ahead of analysis; detection boxes will appear here when ready.' : 'You can play the video while detection continues in the background.'}${['failed', 'cancelled', 'disconnected'].includes(uploads.state.phase) ? ' Analysis is incomplete; reconnect or upload again to finish.' : ''}`;
  if (force || index !== state.frameIndex) {
    state.frameIndex = index;
    const frame = currentFrame();
    updateDetectionOverlay(overlay, frame);
    const fallback = document.querySelector('[data-video-fallback]');
    if (fallback) { fallback.src = frame.image; fallback.alt = `Analyzed video image at ${frame.time}`; }
    document.querySelector('[data-recorded-frame-info]').innerHTML = recordedFrameInfo(frame);
    // Keep boxes at video speed without rebuilding the side panels on every frame.
    if (force || video.paused || Math.abs(seconds - Number(video.dataset.panelsAt ?? -Infinity)) >= 0.5) {
      video.dataset.panelsAt = seconds;
      updateRecordedSidebar(frame);
      const markers = [...document.querySelectorAll('.recorded-timeline .timeline-marker')];
      const selected = markers.findLast(button => Number(button.dataset.index) <= index);
      markers.forEach(button => {
        button.classList.toggle('selected', button === selected);
        button.classList.toggle('elapsed', Number(button.dataset.index) <= index);
        button.setAttribute('aria-pressed', String(button === selected));
      });
    }
  }
  document.querySelector('[data-video-clock]').textContent = formatVideoTime(seconds);
  document.querySelector('[data-action="play"]').disabled = !ready || Boolean(video.error) || !video.paused;
  document.querySelector('[data-action="pause"]').disabled = !ready || video.paused;
  document.querySelector('[data-action="next"]').disabled = !ready || index === patrol().frames.length - 1;
  document.querySelector('[data-action="restart"]').disabled = !ready;
}
function bindRecordedVideo(resumeTime) {
  const video = document.querySelector('#patrol-video');
  if (!video) return;
  videoEvents = new AbortController();
  const listen = (event, callback, options = {}) => video.addEventListener(event, callback, { ...options, signal: videoEvents.signal });
  stopVideoFrames = followVideoFrames(video, seconds => updateRecordedVideo(video, false, seconds));
  const initialTime = resumeTime ?? currentFrame().seconds;
  listen('loadedmetadata', () => {
    if (!video.isConnected) return;
    video.currentTime = Math.min(initialTime, Math.max(0, video.duration - 0.001));
    if (state.playing && !state.selector && videoPlaybackAvailable(patrol())) video.play().catch(() => { state.playing = false; });
    updateRecordedVideo(video, true);
  }, { once: true });
  listen('timeupdate', () => { if (video.paused) updateRecordedVideo(video); });
  listen('seeked', () => updateRecordedVideo(video, true));
  listen('play', () => {
    state.playing = true; updateRecordedVideo(video);
  });
  listen('pause', () => { state.playing = false; updateRecordedVideo(video); });
  listen('ended', () => { state.playing = false; updateRecordedVideo(video); });
  listen('error', () => {
    if (!video.isConnected) return;
    state.playing = false;
    const notice = document.querySelector('.video-error');
    notice.hidden = false;
    notice.textContent = 'Preview unavailable for this codec. Analyzed stills are shown instead.';
    if (!document.querySelector('[data-video-fallback]')) {
      const image = document.createElement('img');
      image.dataset.videoFallback = '';
      image.src = currentFrame().image;
      image.alt = `Analyzed video image at ${currentFrame().time}`;
      video.hidden = true;
      video.after(image);
    }
    updateRecordedVideo(video, true);
  });
  updateRecordedVideo(video, true);
  if (video.readyState >= 1 && state.playing && video.paused && !state.selector) video.play().catch(() => { state.playing = false; });
}
function controlRecordedVideo(action, target) {
  const video = document.querySelector('#patrol-video');
  if (!video) return;
  if (action === 'play') {
    if (!videoPlaybackAvailable(patrol())) return;
    if (video.ended || video.currentTime >= patrol().video.duration - 0.01) video.currentTime = 0;
    video.play().catch(() => { state.playing = false; });
  } else {
    stopPlayback();
    if (action === 'restart') video.currentTime = 0;
    if (action === 'next') video.currentTime = patrol().frames[Math.min(state.frameIndex + 1, patrol().frames.length - 1)].seconds;
    if (action === 'seek') video.currentTime = patrol().frames[Number(target.dataset.index)].seconds;
  }
  updateRecordedVideo(video, true);
}
function alertCard(a) {
  const f = patrol().frames.find(f => f.id === a.frameId);
  return `<article class="alert-card ${a.severity.toLowerCase()}">${severityBadge(a, true)}<h3>${a.title}</h3><div class="eyebrow">${f.date} ${f.time} &nbsp;·&nbsp; ${a.zone.toUpperCase()}</div><p>${a.summary}</p><div class="eyebrow">RECOMMENDED ACTION</div><p>${a.action}</p><a class="button amber" href="#alerts/${a.id}">View evidence ↗</a></article>`;
}
function supportingFrames() {
  const a = patrol().alerts[0];
  if (!a) {
    const frames = patrol().frames;
    const evidence = [...new Set([0, Math.floor(frames.length / 2), frames.length - 1])].map(index => frames[index]);
    return `<section class="panel supporting">${panelTitle('Key frames', '<span class="eyebrow">VIDEO TIMESTAMPS</span>', 'h3')}<div class="support-links">${evidence.map(frame => link(frame.id, `<time>${frame.time}</time><span>${frame.detections.length} detections</span>`)).join('')}</div></section>`;
  }
  return `<section class="panel supporting">${panelTitle('Supporting frames', `<span class="eyebrow">${a.evidence.length} LINKED</span>`, 'h3')}<div class="support-links">${a.evidence.map((id, i) => {
    const f = patrol().frames.find(f => f.id === id);
    return link(id, `<time>${f.time}</time><span>${i === 1 && a.id === 'loitering' ? 'Person still present' : a.evidenceLabels[i]}</span>`);
  }).join('')}</div></section>`;
}
function activityLog() {
  const p = patrol();
  return `<section class="panel activity ${p.kind === 'detections' ? 'recorded-activity' : ''}">${panelTitle('Activity log', '<a class="text-link" href="#frames">Browse indexed frames ↗</a>')}<div class="activity-list">${p.activity.map(item => {
    const f = p.frames.find(f => f.id === item.frameId);
    return link(f.id, `<time>${f.time}</time><span class="event ${item.type.toLowerCase()}">${item.type.toUpperCase()}</span><span>${item.text}</span>`);
  }).join('')}</div></section>`;
}
function assistant() {
  const p = patrol();
  if (p.kind === 'detections') return '';
  return `<section class="panel assistant">${panelTitle('Ask about this patrol')}<p>${p.assistantSummary}</p><label class="sr-only" for="questions">Choose a suggested question</label><select id="questions" aria-label="Choose a suggested question"><option value="">Choose a suggested question... &nbsp; ↗</option>${p.questions.map((q, i) => `<option value="${i}">${q}</option>`).join('')}</select><div class="suggestions">${p.questions.map((q, i) => `<button class="text-link" data-action="ask" data-question="${i}">${q}</button>`).join('')}</div>${state.answer ? `<div class="mock-answer" role="status"><span class="eyebrow">NIRIKSHAK AI · PATROL ANSWER</span><p>${state.answer.text}</p><div class="answer-frames">${state.answer.frames.map(id => link(id, `${p.frames.find(f => f.id === id).time} ↗`, 'answer-chip')).join('')}</div></div>` : ''}</section>`;
}
function overview() {
  return `${pageHeading(patrol().kind === 'detections' ? 'Analysis' : 'Patrol overview', '', true)}${metrics()}<div class="overview-grid"><div>${replay()}</div><aside class="overview-aside">${patrol().kind === 'detections' ? detectionSummary() + repeatedObjectSummary() : `<section class="panel patrol-alerts">${panelTitle('Patrol alerts', badge(pad(patrol().alerts.length)))}${patrol().alerts.map(alertCard).join('')}</section>`}${supportingFrames()}</aside>${activityLog()}${patrol().kind === 'detections' ? '' : `<div>${assistant()}</div>`}</div>`;
}
function filters(label, values, selected, key) {
  return `<div class="filter-group" role="group" aria-label="${label} filter"><span class="eyebrow">${label.toUpperCase()}</span>${values.map(value => `<button class="filter ${selected === value ? 'active' : ''}" data-action="filter" data-key="${key}" data-value="${value}" aria-pressed="${selected === value}">${value}</button>`).join('')}</div>`;
}
function emptyState(title, body, action) {
  return `<div class="empty-state"><span class="empty-icon">⌕</span><h3>${title}</h3><p>${body}</p><button data-action="${action}" class="primary">Clear filters</button></div>`;
}
function frameExplorer() {
  const p = patrol(), frames = filterFrames(p.frames, state.object, state.range);
  const objects = ['Any object', ...(p.kind === 'detections' ? [...Object.keys(p.classCounts), ...(p.frames.some(f => !f.objects.length) ? ['No object'] : [])] : ['Blue Ford F150', 'Person', 'Smoke', 'No object'].filter(object => p.frames.some(f => f.object === (object === 'No object' ? 'None' : object))))];
  const filtered = state.object !== 'Any object' || state.range !== 'All times';
  return `${pageHeading('Frames', '')}<section class="panel table-panel">${panelTitle('Indexed frames', badge(`${frames.length} of ${p.frames.length} frames`))}<div class="filters">${filters('Object', objects, state.object, 'object')}${filters('Time range', p.timeRanges, state.range, 'range')}${filtered ? '<button class="clear-filters text-link" data-action="clear-frames">Clear filters ×</button>' : ''}</div>
  ${frames.length ? `<div class="table-scroll"><table class="frames-table"><thead><tr><th>Timestamp</th><th>Zone</th><th>Detected objects</th><th>Caption</th><th>Frame</th></tr></thead><tbody>${frames.map(f => `<tr><td class="mono mint">${f.date} &nbsp;${f.time}</td><td>${f.zone}</td><td class="${f.object === 'None' ? 'muted' : 'object-name'}">${f.object}</td><td class="caption-cell">${f.tableCaption || f.caption}</td><td>${link(f.id, `${pad(f.id)} ↗`)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No matching frames', 'Try another object or time range to find indexed frames.', 'clear-frames')}</section>`;
}
function alertHistory() {
  const p = patrol(), alerts = filterAlerts(p.alerts, state.severity, state.type);
  const filtered = state.severity !== 'Any severity' || state.type !== 'Any type';
  return `${pageHeading('Alerts', '')}<section class="panel table-panel">${panelTitle('Alert history', badge(`${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'}`))}<div class="filters">${filters('Severity', ['Any severity', 'Review', 'Urgent'], state.severity, 'severity')}${filters('Type', ['Any type', ...p.alerts.map(a => a.type)], state.type, 'type')}${filtered ? '<button class="clear-filters text-link" data-action="clear-alerts">Clear filters ×</button>' : ''}</div>
  ${alerts.length ? `<div class="table-scroll"><table class="alerts-table"><thead><tr><th>Severity</th><th>Alert</th><th>Zone</th><th>Triggered at</th><th><span class="sr-only">Action</span></th></tr></thead><tbody>${alerts.map(a => {
    const f = p.frames.find(f => f.id === a.frameId);
    return `<tr><td class="mono ${a.severity.toLowerCase()}-text">${a.severity === 'Urgent' ? '!' : '△'} &nbsp; ${a.severity.toUpperCase()}</td><td><a class="alert-title" href="#alerts/${a.id}">${a.title}</a></td><td>${a.zone}</td><td class="mono mint">${f.date} ${f.time}</td><td><a class="text-link" href="#alerts/${a.id}">Open detail ↗</a></td></tr>`;
  }).join('')}</tbody></table></div>` : p.kind === 'detections' ? '<div class="empty-state"><h3>No alert rules configured</h3><p>Object detections are available in Frames.</p><a class="button" href="#frames">View frames</a></div>' : emptyState('No matching alerts', 'No alerts match these filters for this patrol.', 'clear-alerts')}</section>`;
}
function alertDetail(id) {
  const p = patrol(), a = p.alerts.find(a => a.id === id);
  if (!a) return alertHistory();
  const f = p.frames.find(f => f.id === a.frameId);
  return `${pageHeading(a.title, a.description)}<div class="detail-meta"><a class="button" href="#alerts">‹ &nbsp;Alert history</a>${severityBadge(a)}<span class="mono">${f.date} ${f.time} &nbsp;·&nbsp; ${a.zone.toUpperCase()}</span></div><div class="detail-grid"><section class="panel evidence-panel">${panelTitle('Supporting timeline', badge(`${a.evidence.length} linked frames`))}${yardScene(f, { compact: true })}<div class="evidence-list">${a.evidence.map((id, i) => {
    const item = p.frames.find(f => f.id === id);
    return `<div class="evidence-row"><span class="evidence-diamond ${id === a.frameId ? 'trigger' : ''}">◆</span><time>${item.date} ${item.time}</time><span>${a.evidenceLabels[i]}</span>${link(id, 'Open frame ↗', 'text-link')}</div>`;
  }).join('')}</div></section><aside><section class="recommended ${a.severity.toLowerCase()}"><div class="eyebrow">RECOMMENDED ACTION</div><p>${a.action}</p>${link(a.frameId, 'Open trigger frame ↗', 'button amber')}</section></aside></div>`;
}
function selector() {
  return `<div class="modal-backdrop" data-action="dismiss"><section class="patrol-modal" role="dialog" aria-modal="true" aria-labelledby="selector-title"><div class="modal-heading"><div><span class="eyebrow">WORKSPACE &nbsp;/&nbsp; EXAMPLES</span><h2 id="selector-title">Choose a recording</h2></div><button class="close-modal" data-action="close-selector" aria-label="Close patrol selector">×</button></div><div class="patrol-options">${Object.values(patrols).map(p => `<button class="patrol-option ${state.patrolId === p.id ? 'selected' : ''}" data-action="select-patrol" data-patrol="${p.id}"><strong>${p.name} &nbsp; ${state.patrolId === p.id ? '· &nbsp; Selected' : '↗'}</strong><span>${p.kind === 'upload' ? 'Workspace &middot; ' : p.kind === 'detections' ? 'Recording &middot; ' : 'Example &middot; '}${p.description}</span></button>`).join('')}</div></section></div>`;
}
function render() {
  videoEvents?.abort();
  stopVideoFrames?.();
  stopVideoFrames = null;
  const [view, id] = route();
  document.body.classList.toggle('landing-view', view === 'home');
  document.body.classList.toggle('dashboard-view', view !== 'home');
  if (view === 'home') {
    document.title = 'Nirikshak AI · Drone monitoring';
    app.innerHTML = landingPage(currentTheme());
    document.body.classList.remove('modal-open');
    return;
  }
  const chatInput = document.activeElement?.id === 'detection-chat-input' ? document.activeElement : null;
  const chatSelection = chatInput ? [chatInput.selectionStart, chatInput.selectionEnd] : null;
  const chatScroll = document.querySelector('.chat-transcript')?.scrollTop || 0;
  const oldVideo = document.querySelector('#patrol-video');
  const resumeTime = oldVideo?.dataset.patrol === state.patrolId ? oldVideo.currentTime : null;
  const active = ['frames', 'alerts'].includes(view) ? view : 'overview';
  const title = view === 'frames' ? 'Frame explorer' : view === 'alerts' ? 'Alerts' : 'Patrol overview';
  document.title = `Nirikshak AI · ${title}`;
  app.innerHTML = `${header(active)}<main class="dashboard-main">${patrol().kind === 'upload' ? view === 'frames' || view === 'alerts' ? emptyWorkspace(view) : uploadOverview() : view === 'frames' ? frameExplorer() : view === 'alerts' ? id ? alertDetail(id) : alertHistory() : overview()}</main>${patrol().kind === 'detections' ? detectionChatView(patrol(), { messages: state.chatMessages, draft: state.chatDraft, open: state.chatOpen }) : ''}<input type="file" id="video-upload" accept="video/mp4,.mp4" hidden/>${state.selector ? selector() : ''}`;
  document.body.classList.toggle('modal-open', state.selector);
  document.querySelectorAll('header, main, .chat-widget').forEach(element => { element.inert = state.selector; });
  preserveVideoElement(oldVideo, document.querySelector('#patrol-video'));
  if (patrol().kind === 'upload') {
    const preview = document.querySelector('[data-upload-preview]');
    if (preview) {
      videoEvents = new AbortController();
      preview.addEventListener('play', () => { state.playing = true; }, { signal: videoEvents.signal });
      preview.addEventListener('pause', () => { state.playing = false; }, { signal: videoEvents.signal });
    }
  } else bindRecordedVideo(resumeTime);
  const transcript = document.querySelector('.chat-transcript');
  if (transcript) transcript.scrollTop = chatScroll;
  if (chatSelection && state.chatOpen && !state.selector) {
    const input = document.querySelector('#detection-chat-input');
    input?.focus({ preventScroll: true }); input?.setSelectionRange(...chatSelection);
  }
}
function stopPlayback() { state.playing = false; clearInterval(playback); document.querySelector('#patrol-video')?.pause(); }
function ask(index) { state.questionIndex = index; state.answer = answerQuestion(patrol(), patrol().questions[index]); render(); }
function resetDetectionChat(close = true) { state.chatMessages = []; state.chatDraft = ''; state.chatContext = null; if (close) state.chatOpen = false; }
function setDetectionChatOpen(open) {
  const panel = document.querySelector('#detection-chat-panel');
  const launcher = document.querySelector('[data-action="chat-toggle"]');
  if (!panel || !launcher) return;
  state.chatOpen = open; panel.hidden = !open;
  launcher.setAttribute('aria-expanded', String(open));
  launcher.setAttribute('aria-label', `${open ? 'Close' : 'Open'} detection chat`);
  if (open) {
    panel.querySelector('#detection-chat-input').focus({ preventScroll: true });
    const transcript = panel.querySelector('.chat-transcript');
    transcript.scrollTop = transcript.scrollHeight;
  } else launcher.focus({ preventScroll: true });
}
function clearDetectionChat() {
  resetDetectionChat(false);
  const panel = document.querySelector('.detection-chat');
  if (!panel) return;
  panel.querySelector('.chat-transcript').innerHTML = '<p class="chat-welcome">Ask about objects, counts or timestamps in this video.</p>';
  panel.querySelector('[data-action="chat-clear"]').hidden = true;
  const input = panel.querySelector('#detection-chat-input'); input.value = ''; input.focus({ preventScroll: true });
  panel.querySelector('[type="submit"]').disabled = true;
}
function sendDetectionQuestion() {
  const panel = document.querySelector('.detection-chat'), input = panel?.querySelector('#detection-chat-input');
  const question = input?.value.trim();
  if (!question || question.length > 500 || patrol().kind !== 'detections') return;
  const response = answerDetectionChat(patrol(), question, { currentFrameId: currentFrame()?.id, context: state.chatContext });
  const messages = [{ role: 'user', text: question }, { role: 'assistant', text: response.text, frames: response.frames, coverage: chatCoverage(patrol()) }];
  state.chatMessages.push(...messages);
  if (state.chatMessages.length > 40) state.chatMessages.splice(0, state.chatMessages.length - 40);
  state.chatContext = response.context; state.chatDraft = ''; input.value = '';
  const transcript = panel.querySelector('.chat-transcript');
  transcript.querySelector('.chat-welcome')?.remove();
  transcript.insertAdjacentHTML('beforeend', messages.map(message => chatMessage(message, patrol())).join(''));
  while (transcript.children.length > state.chatMessages.length) transcript.firstElementChild.remove();
  transcript.scrollTop = transcript.scrollHeight;
  panel.querySelector('[data-action="chat-clear"]').hidden = false;
  panel.querySelector('[type="submit"]').disabled = true;
  input.focus({ preventScroll: true });
}
function closeSelector() { state.selector = false; render(); returnFocus?.focus(); document.querySelector('[data-action="selector"]')?.focus(); }
app.addEventListener('click', event => {
  const frameLink = event.target.closest('a.frame-link');
  if (frameLink?.closest('.chat-widget')) setDetectionChatOpen(false);
  if (frameLink && frameLink.hash === location.hash) { event.preventDefault(); onRoute(); return; }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'inspect-class') { state.object = target.dataset.value; state.range = 'All times'; location.hash = '#frames'; return; }
  if (action === 'preview-filter') { filterLandingPreview(target.dataset.previewFilter); return; }
  if (action === 'choose-video') { document.querySelector('#video-upload').click(); return; }
  if (action === 'upload-export') { const url = uploads.exportResults(); if (url) { const download = document.createElement('a'); download.href = url; download.download = 'detections.json'; download.click(); } return; }
  if (action === 'upload-cancel') { uploads.cancel(); return; }
  if (action === 'upload-retry') { uploads.reconnect(); return; }
  if (action === 'chat-toggle') { setDetectionChatOpen(!state.chatOpen); return; }
  if (action === 'chat-close') { setDetectionChatOpen(false); return; }
  if (action === 'chat-clear') { clearDetectionChat(); return; }
  if (action === 'upload-new') { resetDetectionChat(); const url = new URL(location.href); url.searchParams.delete('job'); history.replaceState(null, '', url); stopPlayback(); uploads.reset(); state.patrolId = 'upload'; state.frameIndex = 0; location.hash = '#overview'; render(); return; }
  if (action === 'toggle-theme') { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); return; }
  if (action === 'dismiss') { if (event.target === target) closeSelector(); return; }
  if (action === 'selector') { stopPlayback(); returnFocus = target; state.selector = true; render(); document.querySelector('.close-modal').focus(); return; }
  if (action === 'close-selector') { closeSelector(); return; }
  if (action === 'select-patrol') {
    if (target.dataset.patrol !== state.patrolId) resetDetectionChat();
    stopPlayback(); state.patrolId = target.dataset.patrol; state.frameIndex = ['upload', 'detections'].includes(patrol().kind) ? 0 : patrol().frames.length - 1;
    Object.assign(state, { object: 'Any object', range: 'All times', severity: 'Any severity', type: 'Any type', answer: null, questionIndex: null, selector: false });
    if (route()[1]) location.hash = `#${route()[0]}`;
    render(); document.querySelector('[data-action="selector"]')?.focus(); return;
  }
  if (action === 'filter') state[target.dataset.key] = target.dataset.value;
  if (action === 'clear-frames') Object.assign(state, { object: 'Any object', range: 'All times' });
  if (action === 'clear-alerts') Object.assign(state, { severity: 'Any severity', type: 'Any type' });
  if (patrol().kind === 'detections' && ['seek', 'next', 'restart', 'pause', 'play'].includes(action)) { controlRecordedVideo(action, target); return; }
  if (action === 'seek') { stopPlayback(); state.frameIndex = Number(target.dataset.index); }
  if (action === 'next') { stopPlayback(); state.frameIndex = Math.min(state.frameIndex + 1, patrol().frames.length - 1); }
  if (action === 'restart') { stopPlayback(); state.frameIndex = 0; }
  if (action === 'pause') stopPlayback();
  if (action === 'play') {
    if (state.frameIndex === patrol().frames.length - 1) state.frameIndex = 0;
    state.playing = true;
    clearInterval(playback);
    playback = setInterval(() => {
      state.frameIndex++;
      if (state.frameIndex >= patrol().frames.length - 1) { state.frameIndex = patrol().frames.length - 1; stopPlayback(); }
      render();
    }, 1400);
  }
  if (action === 'ask') { ask(Number(target.dataset.question)); return; }
  render();
  const replacement = [...document.querySelectorAll('[data-action]')].find(element => Object.entries(target.dataset).every(([key, value]) => element.dataset[key] === value));
  if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
});
app.addEventListener('change', event => {
  if (event.target.id === 'analysis-mode') { uploads.setMode(event.target.value); return; }
  if (event.target.id === 'video-upload' && event.target.files[0]) { const file = event.target.files[0]; event.target.value = ''; uploads.upload(file); }
  if (event.target.id === 'questions' && event.target.value !== '') ask(Number(event.target.value));
});
app.addEventListener('input', event => {
  if (event.target.id !== 'detection-chat-input') return;
  state.chatDraft = event.target.value;
  event.target.form.querySelector('[type="submit"]').disabled = !state.chatDraft.trim();
});
app.addEventListener('submit', event => {
  if (event.target.id !== 'detection-chat-form') return;
  event.preventDefault(); sendDetectionQuestion();
});
app.addEventListener('keydown', event => {
  if (event.target.id === 'detection-chat-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault(); event.target.form.requestSubmit();
  }
});
app.addEventListener('dragover', event => { const area = event.target.closest('[data-dropzone]'); if (area) { event.preventDefault(); area.classList.add('dragging'); } });
app.addEventListener('dragleave', event => { const area = event.target.closest('[data-dropzone]'); if (area && !area.contains(event.relatedTarget)) area.classList.remove('dragging'); });
app.addEventListener('drop', event => { const area = event.target.closest('[data-dropzone]'); if (area) { event.preventDefault(); area.classList.remove('dragging'); if (event.dataTransfer.files[0]) uploads.upload(event.dataTransfer.files[0]); } });
document.addEventListener('keydown', event => {
  if (!state.selector && state.chatOpen && event.key === 'Escape') { event.preventDefault(); setDetectionChatOpen(false); return; }
  if (!state.selector) return;
  if (event.key === 'Escape') closeSelector();
  if (event.key === 'Tab') {
    const focusable = [...document.querySelectorAll('.patrol-modal button')];
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
    else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
  }
});
function onRoute() {
  stopPlayback();
  const [view, detail, frameId] = route();
  if (view === 'home') state.selector = false;
  if (view === 'overview' && detail === 'frame') {
    const index = patrol().frames.findIndex(f => f.id === Number(frameId));
    if (index >= 0) { state.frameIndex = index; const video = document.querySelector('#patrol-video'); if (video) video.currentTime = patrol().frames[index].seconds; }
  }
  render();
  if (view === 'home' && detail === 'how-it-works') document.querySelector('#how-it-works').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  else window.scrollTo(0, 0);
  if (view !== 'home' && !healthCheckStarted) { healthCheckStarted = true; uploads.checkHealth(); }
}
window.addEventListener('hashchange', onRoute);
async function start() {
  onRoute();
  applyTheme(currentTheme());
  const jobId = new URL(location.href).searchParams.get('job');
  if (jobId) await uploads.resume(jobId);
}
start();
