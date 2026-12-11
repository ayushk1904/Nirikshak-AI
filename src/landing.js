// A lightweight illustration explains the workflow without running inference.
const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>';

function monitoringPreview() {
  return `<div class="monitor-preview" data-preview-mode="all">
    <div class="preview-toolbar"><span><i></i> A view from above</span><span class="preview-illustration">Interactive illustration</span></div>
    <div class="preview-map">
      <svg class="preview-map-art" viewBox="0 0 620 450" role="img" aria-label="Illustrated aerial view with three vehicles and two people">
        <defs>
          <pattern id="preview-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#99c5bc" stroke-opacity=".07"/></pattern>
          <pattern id="preview-roof" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 0V9" stroke="#536762" stroke-width="2"/></pattern>
        </defs>
        <rect width="620" height="450" fill="#182c29"/><rect width="620" height="450" fill="url(#preview-grid)"/>
        <path d="M0 282H620M369 0V450" stroke="#0d1d1b" stroke-width="66"/>
        <path d="M0 282H620M369 0V450" stroke="#283d38" stroke-width="54"/>
        <path d="M0 282H620M369 0V450" stroke="#849c8b" stroke-opacity=".4" stroke-width="1.5" stroke-dasharray="14 14"/>
        <g stroke="#416157" fill="#29483b"><path d="M38 50H304V220H38Z"/><path d="M425 44H579V224H425Z"/><path d="M42 343H293V417H42Z"/><path d="M437 339H581V415H437Z"/></g>
        <g fill="#3e5147" stroke="#6a7d6e" stroke-width="2"><path d="M61 72H279V194H61Z"/><path d="M448 65H554V201H448Z"/><path d="M62 359H272V400H62Z"/></g>
        <path d="M64 75H276V191H64Z" fill="url(#preview-roof)"/><path d="M451 68H551V198H451Z" fill="url(#preview-roof)"/>
        <path d="M58 132H282M502 62V203" stroke="#8a9780" stroke-width="4"/>
        <g fill="#334f40" stroke="#52755c"><circle cx="24" cy="28" r="13"/><circle cx="52" cy="25" r="15"/><circle cx="80" cy="28" r="12"/><circle cx="601" cy="354" r="13"/><circle cx="598" cy="385" r="16"/><circle cx="605" cy="416" r="12"/></g>
        <g stroke="#6d897a" stroke-opacity=".4"><path d="M20 235H320M20 245H320M422 238H601M412 330V427"/><path d="M105 213V246m35-33v33m35-33v33m35-33v33m35-33v33m220-33v27m30-27v27m30-27v27"/></g>
        <g class="preview-vehicle"><rect x="201" y="264" width="44" height="22" rx="5" fill="#a7bdb0"/><path d="M211 267H232V283H211Z" fill="#4a6660"/><path d="M203 268V281m40-13v13" stroke="#d8e1c4" stroke-width="3"/></g>
        <g class="preview-vehicle"><rect x="354" y="126" width="25" height="49" rx="5" fill="#829ea2"/><path d="M358 137H375V163H358Z" fill="#395759"/></g>
        <g class="preview-vehicle"><rect x="470" y="264" width="45" height="23" rx="5" fill="#bdc2a9"/><path d="M480 268H503V283H480Z" fill="#56665b"/></g>
        <g class="preview-person" fill="#ddc98f"><circle cx="300" cy="325" r="4"/><path d="M296 330h8l3 12h-14Z"/><circle cx="419" cy="180" r="4"/><path d="M415 185h8l3 12h-14Z"/></g>
        <g class="preview-box preview-vehicle" fill="none" stroke="#7be8cd" stroke-width="1.5"><rect x="194" y="256" width="59" height="38" rx="3"/><rect x="347" y="118" width="39" height="66" rx="3"/><rect x="462" y="256" width="61" height="39" rx="3"/></g>
        <g class="preview-box preview-person" fill="none" stroke="#f1ce82" stroke-width="1.5"><rect x="288" y="316" width="24" height="33" rx="3"/><rect x="407" y="171" width="24" height="33" rx="3"/></g>
        <g class="preview-vehicle" font-family="Arial, sans-serif" font-size="11" fill="#d9fff1"><rect x="194" y="236" width="58" height="19" rx="3" fill="#174b40"/><text x="201" y="249">Vehicle</text><rect x="347" y="98" width="58" height="19" rx="3" fill="#174b40"/><text x="354" y="111">Vehicle</text></g>
        <g class="preview-person" font-family="Arial, sans-serif" font-size="11" fill="#fff2cb"><rect x="288" y="350" width="50" height="19" rx="3" fill="#5d4e2a"/><text x="295" y="363">Person</text><rect x="407" y="151" width="50" height="19" rx="3" fill="#5d4e2a"/><text x="414" y="164">Person</text></g>
        <path d="M20 55V20h35m510 0h35v35M20 395v35h35m510 0h35v-35" fill="none" stroke="#90cfbc" stroke-opacity=".65" stroke-width="2"/>
        <g transform="translate(563 61)" fill="none" stroke="#bdd4c6"><circle r="15" stroke-opacity=".4"/><path d="M0 10V-9m-5 6 5-6 5 6"/></g>
      </svg>
      <div class="preview-scan" aria-hidden="true"></div>
      <div class="preview-crosshair" aria-hidden="true"></div>
    </div>
    <div class="preview-bottom"><div><span class="preview-eyebrow">CHOOSE WHAT TO SEE</span><div class="preview-filters" role="group" aria-label="Preview object filter">${[['all', 'All objects'], ['vehicles', 'Vehicles'], ['people', 'People']].map(([value, label]) => `<button data-action="preview-filter" data-preview-filter="${value}" aria-pressed="${value === 'all'}">${label}</button>`).join('')}</div></div><span class="preview-object-count" data-preview-count aria-live="polite">5 objects</span></div>
  </div>`;
}

export function landingPage(theme) {
  return `<div class="landing-shell">
    <header class="landing-header"><a class="brand" href="#home" aria-label="Nirikshak AI home"><img data-theme-logo src="./public/logo-lockup-${theme}.svg" alt="Nirikshak AI"/></a></header>
    <main class="landing-main">
      <section class="landing-hero" aria-labelledby="landing-title"><div class="landing-intro"><span class="landing-eyebrow"><i></i> AI FOR DRONE MONITORING</span><h1 id="landing-title">Drone footage.<br/><span>Clearer insights.</span></h1><p class="landing-description">Nirikshak AI detects people and vehicles in your drone videos, helping you see what happened and when.</p><div class="landing-hero-actions"><a class="button landing-primary" href="#overview">Start monitoring ${arrow}</a><span>Upload. Detect. Review.</span></div><p class="landing-meaning"><span>Nirikshan</span> means <strong>Monitoring.</strong></p></div><div class="landing-visual">${monitoringPreview()}<div class="landing-visual-caption"><span class="landing-caption-line"></span>From a bird’s-eye view to a closer look.</div></div></section>
      <section class="landing-workflow" id="how-it-works" aria-labelledby="workflow-title"><div class="workflow-heading"><span class="landing-eyebrow">A SIMPLE WORKFLOW</span><h2 id="workflow-title">From video to understanding.</h2></div><ol>${[['01', 'Upload your footage', 'Start with an MP4 from your drone.'], ['02', 'Spot the objects', 'See detections and counts as your video is analyzed.'], ['03', 'Explore the evidence', 'Filter frames, revisit moments, and export the data.']].map(([number, title, description]) => `<li><span class="workflow-number">${number}</span><div><h3>${title}</h3><p>${description}</p></div></li>`).join('')}</ol></section>
    </main><footer class="landing-footer"><span>Nirikshak AI</span><span>Drone video monitoring, made clear.</span><a href="#overview">Go to dashboard ${arrow}</a></footer>
  </div>`;
}

export function filterLandingPreview(value) {
  if (!['all', 'vehicles', 'people'].includes(value)) return;
  const preview = document.querySelector('.monitor-preview');
  if (!preview) return;
  preview.dataset.previewMode = value;
  preview.querySelectorAll('[data-preview-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.previewFilter === value)));
  preview.querySelector('[data-preview-count]').textContent = value === 'vehicles' ? '3 vehicles' : value === 'people' ? '2 people' : '5 objects';
}
