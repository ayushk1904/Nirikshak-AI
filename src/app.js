import { patrols, filterFrames, filterAlerts, answerQuestion } from './data.js';
import { yardScene } from './scene.js';

const app = document.querySelector('#app');
const state = { patrolId: 'daily', frameIndex: 9, playing: false, object: 'Any object', range: 'All times', severity: 'Any severity', type: 'Any type', selector: false, answer: null };
let playback;
let returnFocus;
const pad = n => String(n).padStart(2, '0');
const patrol = () => patrols[state.patrolId];
const currentFrame = () => patrol().frames[state.frameIndex];
const route = () => (location.hash.slice(1) || 'overview').split('/');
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
  return `<header class="topbar"><a class="brand" href="#overview" aria-label="Nirikshak AI home"><img data-theme-logo src="./public/logo-lockup-${currentTheme()}.svg" alt=""/></a>
    <nav aria-label="Main navigation">${[['overview', 'Patrol Overview'], ['frames', 'Frame Explorer'], ['alerts', 'Alerts']].map(([id, name]) => `<a href="#${id}" class="${active === id ? 'active' : ''}" ${active === id ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
    <div class="header-actions"><div class="property"><span>◇</span> Northline Yard</div><button class="theme-toggle" data-action="toggle-theme" aria-label="Switch to ${currentTheme() === 'light' ? 'dark' : 'light'} mode" title="Switch to ${currentTheme() === 'light' ? 'dark' : 'light'} mode">${themeControl()}</button></div></header>`;
}
function pageHeading(title, subtitle, overview = false) {
  return `<div class="page-heading"><div><div class="eyebrow">OPERATIONS &nbsp;/&nbsp; ${overview ? 'PATROL REVIEW' : 'EVIDENCE REVIEW'}</div><h1>${title}</h1><p>${subtitle}</p></div><div class="patrol-tools"><span class="simulated"><i></i> Simulated patrol</span><button class="patrol-select" data-action="selector" aria-haspopup="dialog">${patrol().name}<span>⌄</span></button></div></div>`;
}
function metrics() {
  const p = patrol(), f = currentFrame();
  const entries = p.frames.filter(f => f.event === 'entry').length;
  const cards = [['FRAMES PROCESSED', p.frames.length, 'Indexed for review', '▤'], ['VEHICLE ENTRIES', entries, entries ? 'Blue Ford F150' : 'No vehicle entries', '↳'], ['ALERTS', p.alerts.length, 'Needs review', '△'], ['BATTERY', `${f.battery}%`, 'At selected frame', '▰']];
  return `<section class="metrics" aria-label="Mission metrics">${cards.map(([title, value, caption, icon], i) => `<div class="metric panel ${i === 2 ? 'alert-metric' : ''}"><div class="metric-top"><span class="eyebrow">${title}</span><span>${icon}</span></div><strong>${value}</strong><small>${caption}</small></div>`).join('')}</section>`;
}
function replay() {
  const p = patrol(), f = currentFrame();
  return `<section class="panel replay" aria-label="Patrol replay">${panelTitle('Patrol replay <span class="eyebrow drone-id">DRONE 01 &nbsp;/&nbsp; OPTICAL</span>', badge('<i></i> Complete', 'complete'))}
  ${yardScene(f)}
  <div class="frame-info"><div class="frame-caption"><div class="eyebrow">FRAME ${pad(f.id)} / ${pad(p.frames.length)} &nbsp; · &nbsp; ${f.date} ${f.time}</div><p>${f.caption}</p></div><dl class="telemetry"><div><dt>ZONE</dt><dd>${f.zone}</dd></div><div><dt>ALTITUDE</dt><dd>${f.altitude} m</dd></div><div><dt>BATTERY</dt><dd class="${f.battery <= 20 ? 'danger-text' : ''}">${f.battery}%</dd></div></dl></div>
  <div class="replay-controls"><div class="playback-row"><div class="playback-buttons"><button class="primary" data-action="play" ${state.playing ? 'disabled' : ''}>▶ &nbsp;Play</button><button data-action="pause" ${!state.playing ? 'disabled' : ''}>Ⅱ &nbsp;Pause</button><button data-action="next" ${state.frameIndex === p.frames.length - 1 ? 'disabled' : ''}>Next frame ›</button><button data-action="restart">↻ &nbsp;Restart</button></div><span class="eyebrow seek-hint">SELECT A MARKER TO SEEK</span></div>
  <div class="timeline" role="group" aria-label="Replay timeline">${p.frames.map((item, i) => `<button class="timeline-marker ${i <= state.frameIndex ? 'elapsed' : ''} ${i === state.frameIndex ? 'selected' : ''} ${p.alerts.some(a => a.frameId === item.id) ? 'alert-marker' : ''}" data-action="seek" data-index="${i}" aria-label="Seek to frame ${pad(item.id)} at ${item.time}" ${i === state.frameIndex ? 'aria-pressed="true"' : 'aria-pressed="false"'}><span class="marker-bar"></span><span class="marker-number">${i === state.frameIndex ? '◆ ' : ''}${pad(item.id)}</span></button>`).join('')}</div></div></section>`;
}
function alertCard(a) {
  const f = patrol().frames.find(f => f.id === a.frameId);
  return `<article class="alert-card ${a.severity.toLowerCase()}">${severityBadge(a, true)}<h3>${a.title}</h3><div class="eyebrow">${f.date} ${f.time} &nbsp;·&nbsp; ${a.zone.toUpperCase()}</div><p>${a.summary}</p><div class="eyebrow">RECOMMENDED ACTION</div><p>${a.action}</p><a class="button amber" href="#alerts/${a.id}">View evidence ↗</a></article>`;
}
function supportingFrames() {
  const a = patrol().alerts[0];
  return `<section class="panel supporting">${panelTitle('Supporting frames', `<span class="eyebrow">${a.evidence.length} LINKED</span>`, 'h3')}<div class="support-links">${a.evidence.map((id, i) => {
    const f = patrol().frames.find(f => f.id === id);
    return link(id, `<time>${f.time}</time><span>${i === 1 && a.id === 'loitering' ? 'Person still present' : a.evidenceLabels[i]}</span>`);
  }).join('')}</div></section>`;
}
function activityLog() {
  const p = patrol();
  return `<section class="panel activity">${panelTitle('Activity log', '<a class="text-link" href="#frames">Browse indexed frames ↗</a>')}<div class="activity-list">${p.activity.map(item => {
    const f = p.frames.find(f => f.id === item.frameId);
    return link(f.id, `<time>${f.time}</time><span class="event ${item.type.toLowerCase()}">${item.type.toUpperCase()}</span><span>${item.text}</span>`);
  }).join('')}</div></section>`;
}
function assistant() {
  const p = patrol();
  return `<section class="panel assistant">${panelTitle('Ask about this patrol')}<p>${p.assistantSummary}</p><label class="sr-only" for="questions">Choose a suggested question</label><select id="questions" aria-label="Choose a suggested question"><option value="">Choose a suggested question... &nbsp; ↗</option>${p.questions.map((q, i) => `<option value="${i}">${q}</option>`).join('')}</select><div class="suggestions">${p.questions.map((q, i) => `<button class="text-link" data-action="ask" data-question="${i}">${q}</button>`).join('')}</div>${state.answer ? `<div class="mock-answer" role="status"><span class="eyebrow">NIRIKSHAK AI · PATROL ANSWER</span><p>${state.answer.text}</p><div class="answer-frames">${state.answer.frames.map(id => link(id, `${p.frames.find(f => f.id === id).time} ↗`, 'answer-chip')).join('')}</div></div>` : ''}</section>`;
}
function overview() {
  return `${pageHeading('Patrol overview', 'Review the flight, trace detections, and verify what happened.', true)}${metrics()}<div class="overview-grid"><div>${replay()}</div><aside class="overview-aside"><section class="panel patrol-alerts">${panelTitle('Patrol alerts', badge(pad(patrol().alerts.length)))}${patrol().alerts.map(alertCard).join('')}</section>${supportingFrames()}</aside>${activityLog()}<div>${assistant()}</div></div>`;
}
function filters(label, values, selected, key) {
  return `<div class="filter-group" role="group" aria-label="${label} filter"><span class="eyebrow">${label.toUpperCase()}</span>${values.map(value => `<button class="filter ${selected === value ? 'active' : ''}" data-action="filter" data-key="${key}" data-value="${value}" aria-pressed="${selected === value}">${value}</button>`).join('')}</div>`;
}
function emptyState(title, body, action) {
  return `<div class="empty-state"><span class="empty-icon">⌕</span><h3>${title}</h3><p>${body}</p><button data-action="${action}" class="primary">Clear filters</button></div>`;
}
function frameExplorer() {
  const p = patrol(), frames = filterFrames(p.frames, state.object, state.range);
  const objects = ['Any object', ...['Blue Ford F150', 'Person', 'Smoke', 'No object'].filter(object => p.frames.some(f => f.object === (object === 'No object' ? 'None' : object)))];
  const filtered = state.object !== 'Any object' || state.range !== 'All times';
  return `${pageHeading('Frame explorer', 'Filter indexed frames by object and time, then open a result to inspect its telemetry.')}<section class="panel table-panel">${panelTitle('Indexed frames', badge(`${frames.length} of ${p.frames.length} frames`))}<div class="filters">${filters('Object', objects, state.object, 'object')}${filters('Time range', p.timeRanges, state.range, 'range')}${filtered ? '<button class="clear-filters text-link" data-action="clear-frames">Clear filters ×</button>' : ''}</div>
  ${frames.length ? `<div class="table-scroll"><table class="frames-table"><thead><tr><th>Timestamp</th><th>Zone</th><th>Detected objects</th><th>Caption</th><th>Frame</th></tr></thead><tbody>${frames.map(f => `<tr><td class="mono mint">${f.date} &nbsp;${f.time}</td><td>${f.zone}</td><td class="${f.object === 'None' ? 'muted' : 'object-name'}">${f.object}</td><td class="caption-cell">${f.tableCaption || f.caption}</td><td>${link(f.id, `${pad(f.id)} ↗`)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No matching frames', 'Try another object or time range to find indexed frames.', 'clear-frames')}</section>`;
}
function alertHistory() {
  const p = patrol(), alerts = filterAlerts(p.alerts, state.severity, state.type);
  const filtered = state.severity !== 'Any severity' || state.type !== 'Any type';
  return `${pageHeading('Alerts', 'Review patrol findings and open each alert’s evidence and recommended action.')}<section class="panel table-panel">${panelTitle('Alert history', badge(`${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'}`))}<div class="filters">${filters('Severity', ['Any severity', 'Review', 'Urgent'], state.severity, 'severity')}${filters('Type', ['Any type', ...p.alerts.map(a => a.type)], state.type, 'type')}${filtered ? '<button class="clear-filters text-link" data-action="clear-alerts">Clear filters ×</button>' : ''}</div>
  ${alerts.length ? `<div class="table-scroll"><table class="alerts-table"><thead><tr><th>Severity</th><th>Alert</th><th>Zone</th><th>Triggered at</th><th><span class="sr-only">Action</span></th></tr></thead><tbody>${alerts.map(a => {
    const f = p.frames.find(f => f.id === a.frameId);
    return `<tr><td class="mono ${a.severity.toLowerCase()}-text">${a.severity === 'Urgent' ? '!' : '△'} &nbsp; ${a.severity.toUpperCase()}</td><td><a class="alert-title" href="#alerts/${a.id}">${a.title}</a></td><td>${a.zone}</td><td class="mono mint">${f.date} ${f.time}</td><td><a class="text-link" href="#alerts/${a.id}">Open detail ↗</a></td></tr>`;
  }).join('')}</tbody></table></div>` : emptyState('No matching alerts', 'No alerts match these filters for this patrol.', 'clear-alerts')}</section>`;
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
  return `<div class="modal-backdrop" data-action="dismiss"><section class="patrol-modal" role="dialog" aria-modal="true" aria-labelledby="selector-title"><div class="modal-heading"><div><span class="eyebrow">NORTHLINE YARD &nbsp;/&nbsp; SIMULATION</span><h2 id="selector-title">Select a patrol</h2></div><button class="close-modal" data-action="close-selector" aria-label="Close patrol selector">×</button></div><div class="patrol-options">${Object.values(patrols).map(p => `<button class="patrol-option ${state.patrolId === p.id ? 'selected' : ''}" data-action="select-patrol" data-patrol="${p.id}"><strong>${p.name} &nbsp; ${state.patrolId === p.id ? '· &nbsp; Selected' : '↗'}</strong><span>${p.description}</span></button>`).join('')}</div></section></div>`;
}
function render() {
  const [view, id] = route();
  const active = ['frames', 'alerts'].includes(view) ? view : 'overview';
  const title = view === 'frames' ? 'Frame explorer' : view === 'alerts' ? 'Alerts' : 'Patrol overview';
  document.title = `Nirikshak AI · ${title}`;
  app.innerHTML = `${header(active)}<main>${view === 'frames' ? frameExplorer() : view === 'alerts' ? id ? alertDetail(id) : alertHistory() : overview()}</main>${state.selector ? selector() : ''}`;
  document.body.classList.toggle('modal-open', state.selector);
  document.querySelectorAll('header, main').forEach(element => { element.inert = state.selector; });
}
function stopPlayback() { state.playing = false; clearInterval(playback); }
function ask(index) { state.answer = answerQuestion(patrol(), patrol().questions[index]); render(); }
function closeSelector() { state.selector = false; render(); returnFocus?.focus(); document.querySelector('.patrol-select')?.focus(); }
app.addEventListener('click', event => {
  const frameLink = event.target.closest('a.frame-link');
  if (frameLink && frameLink.hash === location.hash) { event.preventDefault(); onRoute(); return; }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'toggle-theme') { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); return; }
  if (action === 'dismiss') { if (event.target === target) closeSelector(); return; }
  if (action === 'selector') { stopPlayback(); returnFocus = target; state.selector = true; render(); document.querySelector('.close-modal').focus(); return; }
  if (action === 'close-selector') { closeSelector(); return; }
  if (action === 'select-patrol') {
    stopPlayback(); state.patrolId = target.dataset.patrol; state.frameIndex = patrol().frames.length - 1;
    Object.assign(state, { object: 'Any object', range: 'All times', severity: 'Any severity', type: 'Any type', answer: null, selector: false });
    if (route()[1]) location.hash = `#${route()[0]}`;
    render(); document.querySelector('.patrol-select')?.focus(); return;
  }
  if (action === 'filter') state[target.dataset.key] = target.dataset.value;
  if (action === 'clear-frames') Object.assign(state, { object: 'Any object', range: 'All times' });
  if (action === 'clear-alerts') Object.assign(state, { severity: 'Any severity', type: 'Any type' });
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
app.addEventListener('change', event => { if (event.target.id === 'questions' && event.target.value !== '') ask(Number(event.target.value)); });
document.addEventListener('keydown', event => {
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
  if (view === 'overview' && detail === 'frame') {
    const index = patrol().frames.findIndex(f => f.id === Number(frameId));
    if (index >= 0) state.frameIndex = index;
  }
  render();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', onRoute);
onRoute();
applyTheme(currentTheme());
