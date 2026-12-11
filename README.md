# Nirikshak AI

An offline-capable frontend prototype for reviewing drone patrols, telemetry, alerts, and evidence. The desktop layout follows the supplied Figma screenshots. All patrol data and assistant responses are simulated locally.

## Run locally

Requires Node.js 20 or newer. No packages, API keys, or external services are needed.

```sh
npm run dev
```

Open **http://localhost:5173**. To choose a different port, run `npm run dev -- --port 5174`. Stop the server with Ctrl+C.

Use the sun/moon button in the header to switch between light and dark mode. The choice is saved in this browser and restored before the page renders. Light mode uses the navy-and-teal logo; dark mode uses the white-and-teal design on a transparent background. Both header logos use the same horizontal layout, dimensions, and alignment, recreated locally as SVGs from the supplied references.

```sh
npm test
npm run build
node scripts/serve.mjs --dist
```

The build copies the app into `dist/` for static hosting. Hash routes work without a server-side route fallback.

## GitHub Pages

Live site: https://ayushk1904.github.io/Nirikshak-AI/

GitHub Pages publishes the static app directly from the root of `main`. Push changes to `main` to update the live site automatically. In the repository's Pages settings, select **Deploy from a branch**, branch **main**, folder **/ (root)**. The `.nojekyll` file lets Pages serve the app without Jekyll processing.

Run `npm test` and `npm run build` before pushing changes. The local `dist/` build remains available for other static hosts.

## Try the workflow

1. Open Patrol Overview. Play, pause, advance, restart, or select a numbered timeline marker. The caption, selected marker, timestamp, zone, altitude, and battery update together. Play at the final frame starts again from frame 01.
2. Open an alert’s evidence. All three loitering frames span midnight and cover 60 seconds. Open any supporting frame to select it in replay.
3. Open Frame Explorer. Combine object and time filters; selecting Person with the daytime range shows the empty state. Clear filters to restore all frames.
4. Under Ask about this patrol, choose either sample question. Answers include links to the supporting frames. The truck answer counts two entries rather than six sightings.
5. Use the patrol selector to switch to Safety incident. Review the smoke and 20% battery alerts; filter them by severity or type.

## Structure

- `src/data.js`: patrol fixtures, frame and alert selectors, and mock answers. This is the integration boundary for a future backend adapter.
- `src/app.js`: shared UI components, hash navigation, playback state, filters, and modal behavior.
- `src/scene.js`: self-contained SVG yard illustration with frame-specific object detections.
- `src/styles.css`: reference desktop styling and responsive layouts.
- `src/themes.css`: light theme colors, theme control, and responsive brand styling.
- `public/logo-light.svg`, `public/logo-dark.svg`: theme-specific Nirikshak AI logo marks.
- `public/logo-lockup-light.svg`, `public/logo-lockup-dark.svg`: full header logos with the wordmark included; no separate header title or subtitle.
- `tests/patrol.test.mjs`: entry counting, midnight timing, filtering, evidence integrity, and answer references.
- `scripts/`: dependency-free local server and static build.

## Assets and prototype limits

The original yard illustration, Figma font files, and icon assets were not provided separately. The app uses a local SVG recreation, locally available system fonts, and simple icon substitutes, so those details differ from the reference. The header uses the requested Nirikshak AI name. Frames are illustrated stills, not video; replay advances every 1.4 seconds between indexed frames. State is kept in memory and resets on reload. Frame links encode the selected frame in the URL for the current patrol; selecting another patrol clears filters and answers.
